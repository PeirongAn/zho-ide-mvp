# Pixel Streaming Service Launcher
# Usage: .\start-pixel-streaming.ps1

param(
    [string]$HttpPort = "8080",
    [string]$StreamerPort = "8888",
    [string]$UEAppPath = ""
)

$ErrorActionPreference = "Stop"

Write-Host "========================================" -ForegroundColor Cyan
Write-Host "   Pixel Streaming Service Launcher" -ForegroundColor Cyan
Write-Host "========================================" -ForegroundColor Cyan
Write-Host ""

# Path configuration
$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$ProjectRoot = Split-Path -Parent $ScriptDir
$PSInfraPath = Join-Path $ProjectRoot "ue5-client\PixelStreaming"
$SignallingPath = Join-Path $PSInfraPath "SignallingWebServer"

# Check if PixelStreamingInfrastructure exists
if (-not (Test-Path $SignallingPath)) {
    Write-Host "[!] PixelStreamingInfrastructure not installed" -ForegroundColor Yellow
    Write-Host ""
    Write-Host "Please download and extract to: $PSInfraPath" -ForegroundColor Yellow
    Write-Host ""
    Write-Host "Download URL:" -ForegroundColor Cyan
    Write-Host "https://github.com/EpicGames/PixelStreamingInfrastructure/releases"
    Write-Host ""
    
    $download = Read-Host "Auto download? (y/n)"
    if ($download -eq "y") {
        Write-Host "Cloning repository..." -ForegroundColor Green
        git clone https://github.com/EpicGames/PixelStreamingInfrastructure.git $PSInfraPath
        
        Write-Host "Installing dependencies..." -ForegroundColor Green
        Push-Location $SignallingPath
        npm install
        Pop-Location
    } else {
        exit 1
    }
}

# Start signalling server
Write-Host "[1/2] Starting signalling server..." -ForegroundColor Green
Write-Host "  HTTP Port: $HttpPort"
Write-Host "  Streamer Port: $StreamerPort"
Write-Host ""

$signallingProcess = Start-Process -FilePath "node" `
    -ArgumentList "cirrus.js", "--HttpPort", $HttpPort, "--StreamerPort", $StreamerPort `
    -WorkingDirectory $SignallingPath `
    -PassThru `
    -NoNewWindow

Write-Host "  PID: $($signallingProcess.Id)" -ForegroundColor Gray
Start-Sleep -Seconds 2

# Start UE5 app (if path specified)
if ($UEAppPath -and (Test-Path $UEAppPath)) {
    Write-Host "[2/2] Starting UE5 app..." -ForegroundColor Green
    Write-Host "  Path: $UEAppPath"
    Write-Host ""
    
    $ueProcess = Start-Process -FilePath $UEAppPath `
        -ArgumentList "-AudioMixer", "-PixelStreamingIP=localhost", "-PixelStreamingPort=$StreamerPort" `
        -PassThru
    
    Write-Host "  PID: $($ueProcess.Id)" -ForegroundColor Gray
} else {
    Write-Host "[2/2] Skipping UE5 app launch (no path specified)" -ForegroundColor Yellow
    Write-Host ""
    Write-Host "To manually start UE5 app, add these arguments:" -ForegroundColor Cyan
    Write-Host "  -AudioMixer -PixelStreamingIP=localhost -PixelStreamingPort=$StreamerPort"
}

Write-Host ""
Write-Host "========================================" -ForegroundColor Green
Write-Host "   Service Started!" -ForegroundColor Green
Write-Host "========================================" -ForegroundColor Green
Write-Host ""
Write-Host "Access URL: http://localhost:$HttpPort" -ForegroundColor Cyan
Write-Host ""
Write-Host "Press Ctrl+C to stop"

# Wait for user interrupt
try {
    Wait-Process -Id $signallingProcess.Id
} catch {
    Write-Host ""
    Write-Host "Stopping services..." -ForegroundColor Yellow
    
    if ($signallingProcess -and !$signallingProcess.HasExited) {
        Stop-Process -Id $signallingProcess.Id -Force
    }
    if ($ueProcess -and !$ueProcess.HasExited) {
        Stop-Process -Id $ueProcess.Id -Force
    }
}
