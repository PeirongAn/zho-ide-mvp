# Pixel Streaming Signalling Server Launcher
# Usage:
#   .\start-pixel-streaming.ps1
#   .\start-pixel-streaming.ps1 -HttpPort 8080 -StreamerPort 8890

param(
    [string]$HttpPort = "80",
    [string]$StreamerPort = "8890"
)

$ErrorActionPreference = "Stop"

Write-Host "========================================" -ForegroundColor Cyan
Write-Host "   Pixel Streaming Signalling Server" -ForegroundColor Cyan
Write-Host "========================================" -ForegroundColor Cyan
Write-Host ""

# Cleanup: kill lingering signalling server on the same ports
foreach ($port in @($HttpPort, $StreamerPort)) {
    $existingListeners = netstat -ano | Select-String ":$port\s" | Select-String "LISTENING"
    if ($existingListeners) {
        foreach ($line in $existingListeners) {
            if ($line -match '\s(\d+)\s*$') {
                $pid = $Matches[1]
                $proc = Get-Process -Id $pid -ErrorAction SilentlyContinue
                if ($proc -and $proc.ProcessName -eq "node") {
                    Write-Host "  [cleanup] Killing old node process on port $port (PID $pid)" -ForegroundColor Yellow
                    Stop-Process -Id $pid -Force -ErrorAction SilentlyContinue
                    Start-Sleep -Milliseconds 500
                }
            }
        }
    }
}

# Path configuration
$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$ProjectRoot = Split-Path -Parent $ScriptDir
$PSInfraPath = Join-Path $ProjectRoot "ue5-client\PixelStreaming"
$SignallingPath = Join-Path $PSInfraPath "SignallingWebServer"
$BundledNode = Join-Path $SignallingPath "platform_scripts\cmd\node\node.exe"

# Check if PixelStreamingInfrastructure exists
if (-not (Test-Path $SignallingPath)) {
    Write-Host "[!] PixelStreamingInfrastructure not found at:" -ForegroundColor Yellow
    Write-Host "    $PSInfraPath" -ForegroundColor Yellow
    Write-Host ""
    Write-Host "Download URL:" -ForegroundColor Cyan
    Write-Host "  https://github.com/EpicGames/PixelStreamingInfrastructure/releases"
    Write-Host ""

    $download = Read-Host "Auto clone (UE5.4 branch)? (y/n)"
    if ($download -eq "y") {
        Write-Host "Cloning UE5.4 branch..." -ForegroundColor Green
        git clone --branch UE5.4 --single-branch https://github.com/EpicGames/PixelStreamingInfrastructure.git $PSInfraPath

        Write-Host "Running setup..." -ForegroundColor Green
        Push-Location (Join-Path $SignallingPath "platform_scripts\cmd")
        & .\setup.bat
        Pop-Location
    } else {
        exit 1
    }
}

# Resolve Node.js
if (Test-Path $BundledNode) {
    $NodeExe = $BundledNode
    Write-Host "  Node: bundled" -ForegroundColor Gray
} else {
    $NodeExe = "node"
    Write-Host "  Node: system ($(node --version 2>$null))" -ForegroundColor Gray
    Write-Host "  [!] Bundled node not found. Run platform_scripts\cmd\setup.bat first." -ForegroundColor Yellow
}

# Check if frontend is built
$PlayerJs = Join-Path $SignallingPath "Public\player.js"
if (-not (Test-Path $PlayerJs)) {
    Write-Host ""
    Write-Host "[!] Frontend not built - building now..." -ForegroundColor Yellow
    $FrontendTs = Join-Path $PSInfraPath "Frontend\implementations\typescript"
    Push-Location $FrontendTs
    npm run build-all
    Pop-Location

    if (-not (Test-Path $PlayerJs)) {
        Write-Host "[ERROR] Frontend build failed. Public\player.js not found." -ForegroundColor Red
        exit 1
    }
    Write-Host "  Frontend built successfully." -ForegroundColor Green
}

Write-Host ""

# Start signalling server
Write-Host "Starting signalling server..." -ForegroundColor Green
Write-Host "  HTTP Port:     $HttpPort"
Write-Host "  Streamer Port: $StreamerPort"
Write-Host ""

$signallingProcess = Start-Process -FilePath $NodeExe `
    -ArgumentList "cirrus", "--HttpPort", $HttpPort, "--StreamerPort", $StreamerPort `
    -WorkingDirectory $SignallingPath `
    -PassThru `
    -NoNewWindow

Write-Host "  PID: $($signallingProcess.Id)" -ForegroundColor Gray
Start-Sleep -Seconds 3

$listening = netstat -ano | Select-String ":$HttpPort\s" | Select-String "LISTENING"
if ($listening) {
    Write-Host "  Signalling server is UP" -ForegroundColor Green
} else {
    Write-Host "  [!] Server may not have started. Check for port conflicts." -ForegroundColor Yellow
}

Write-Host ""
Write-Host "========================================" -ForegroundColor Green
Write-Host "   Signalling Server Started!" -ForegroundColor Green
Write-Host "========================================" -ForegroundColor Green
Write-Host ""
Write-Host "Player URL:  http://localhost:$HttpPort" -ForegroundColor Cyan
Write-Host "IDE config:  streamUrl = http://localhost:$HttpPort" -ForegroundColor Cyan
Write-Host ""
Write-Host "Press Ctrl+C to stop"

# Wait for user interrupt
try {
    Wait-Process -Id $signallingProcess.Id
} catch {
    Write-Host ""
    Write-Host "Stopping signalling server..." -ForegroundColor Yellow

    if ($signallingProcess -and !$signallingProcess.HasExited) {
        Stop-Process -Id $signallingProcess.Id -Force
    }
    Write-Host "Done." -ForegroundColor Green
}
