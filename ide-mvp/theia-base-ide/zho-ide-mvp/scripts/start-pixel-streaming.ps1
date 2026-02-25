# Pixel Streaming Service Launcher
# Usage:
#   .\start-pixel-streaming.ps1                        # Game mode (auto-stream, no editor UI)
#   .\start-pixel-streaming.ps1 -Editor                # Editor mode (need one click to start streaming)
#   .\start-pixel-streaming.ps1 -NoUE                  # Signal server only, no UE5
#   .\start-pixel-streaming.ps1 -UEAppPath "X.exe"     # Signal server + packaged app

param(
    [string]$HttpPort = "80",
    [string]$StreamerPort = "8890",
    [string]$UEEditorPath = "D:\Program Files\Epic Games\UE_5.4\Engine\Binaries\Win64\UnrealEditor.exe",
    [string]$UEProjectPath = "D:\UE_Projects\NUIXPhysim\LyraGamenew.uproject",
    [string]$UEAppPath = "",
    [switch]$Editor,
    [switch]$NoUE
)

$ErrorActionPreference = "Stop"

Write-Host "========================================" -ForegroundColor Cyan
Write-Host "   Pixel Streaming Service Launcher" -ForegroundColor Cyan
Write-Host "========================================" -ForegroundColor Cyan
Write-Host ""

# Cleanup: kill lingering signalling server on the same port and old UE5 game-mode processes
$existingListeners = netstat -ano | Select-String ":$HttpPort\s" | Select-String "LISTENING"
if ($existingListeners) {
    foreach ($line in $existingListeners) {
        if ($line -match '\s(\d+)\s*$') {
            $pid = $Matches[1]
            $proc = Get-Process -Id $pid -ErrorAction SilentlyContinue
            if ($proc -and $proc.ProcessName -eq "node") {
                Write-Host "  [cleanup] Killing old signalling server (PID $pid)" -ForegroundColor Yellow
                Stop-Process -Id $pid -Force -ErrorAction SilentlyContinue
                Start-Sleep -Milliseconds 500
            }
        }
    }
}

$existingStreamers = netstat -ano | Select-String ":$StreamerPort\s" | Select-String "LISTENING"
if ($existingStreamers) {
    foreach ($line in $existingStreamers) {
        if ($line -match '\s(\d+)\s*$') {
            $pid = $Matches[1]
            $proc = Get-Process -Id $pid -ErrorAction SilentlyContinue
            if ($proc -and $proc.ProcessName -eq "node") {
                Write-Host "  [cleanup] Killing old signalling server on streamer port (PID $pid)" -ForegroundColor Yellow
                Stop-Process -Id $pid -Force -ErrorAction SilentlyContinue
                Start-Sleep -Milliseconds 500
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

# ============================================================
# Step 1: Start signalling server
# ============================================================
Write-Host "[1/2] Starting signalling server..." -ForegroundColor Green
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

# ============================================================
# Step 2: Launch UE5
# ============================================================
$ueProcess = $null

if ($UEAppPath -and (Test-Path $UEAppPath)) {
    # ---- Packaged app mode ----
    Write-Host ""
    Write-Host "[2/2] Starting UE5 packaged app..." -ForegroundColor Green
    Write-Host "  Path: $UEAppPath"

    $ueProcess = Start-Process -FilePath $UEAppPath `
        -ArgumentList "-AudioMixer -PixelStreamingURL=ws://localhost:$StreamerPort" `
        -PassThru

    Write-Host "  PID: $($ueProcess.Id)" -ForegroundColor Gray

} elseif (-not $NoUE) {

    if (-not (Test-Path $UEEditorPath)) {
        Write-Host "[!] UE5 Editor not found at: $UEEditorPath" -ForegroundColor Yellow
        Write-Host "    Use -UEEditorPath to specify the correct path." -ForegroundColor Yellow
    } elseif (-not (Test-Path $UEProjectPath)) {
        Write-Host "[!] UE project not found at: $UEProjectPath" -ForegroundColor Yellow
        Write-Host "    Use -UEProjectPath to specify the correct .uproject file." -ForegroundColor Yellow
    } elseif ($Editor) {
        # ---- Editor mode: need manual toolbar click ----
        Write-Host ""
        Write-Host "[2/2] Starting UE5 Editor..." -ForegroundColor Green
        Write-Host "  Editor:  $UEEditorPath" -ForegroundColor Gray
        Write-Host "  Project: $UEProjectPath" -ForegroundColor Gray

        $ueArgString = "`"$UEProjectPath`" -AudioMixer"

        $ueProcess = Start-Process -FilePath "`"$UEEditorPath`"" `
            -ArgumentList $ueArgString `
            -PassThru

        Write-Host "  PID: $($ueProcess.Id)" -ForegroundColor Gray
        Write-Host ""
        Write-Host "  [!] Editor mode: streaming does NOT auto-start." -ForegroundColor Yellow
        Write-Host "  After Editor loads, click toolbar:" -ForegroundColor Cyan
        Write-Host "    Pixel Streaming -> Use Remote Signalling Server" -ForegroundColor White
        Write-Host "    Set URL: ws://localhost:$StreamerPort" -ForegroundColor White
        Write-Host "    Pixel Streaming -> Stream Full Editor" -ForegroundColor White
    } else {
        # ---- Game mode (default): auto-starts streaming ----
        Write-Host ""
        Write-Host "[2/2] Starting UE5 Game mode (auto-streaming)..." -ForegroundColor Green
        Write-Host "  Editor:  $UEEditorPath" -ForegroundColor Gray
        Write-Host "  Project: $UEProjectPath" -ForegroundColor Gray

        $ueArgString = "`"$UEProjectPath`" -game -PixelStreamingURL=ws://localhost:$StreamerPort -AudioMixer -RenderOffscreen -ResX=1920 -ResY=1080 -ForceRes -Unattended"

        Write-Host "  Args: $ueArgString" -ForegroundColor Gray

        $ueProcess = Start-Process -FilePath "`"$UEEditorPath`"" `
            -ArgumentList $ueArgString `
            -PassThru

        Write-Host "  PID: $($ueProcess.Id)" -ForegroundColor Gray
        Write-Host ""
        Write-Host "  Game mode: Pixel Streaming will auto-start!" -ForegroundColor Green
        Write-Host "  Streaming to ws://localhost:$StreamerPort" -ForegroundColor Cyan
    }
} else {
    Write-Host ""
    Write-Host "[2/2] Skipping UE5 launch (-NoUE specified)" -ForegroundColor Yellow
}

Write-Host ""
Write-Host "========================================" -ForegroundColor Green
Write-Host "   Service Started!" -ForegroundColor Green
Write-Host "========================================" -ForegroundColor Green
Write-Host ""
Write-Host "Player URL:  http://localhost:$HttpPort" -ForegroundColor Cyan
Write-Host "IDE config:  streamUrl = http://localhost:$HttpPort" -ForegroundColor Cyan
Write-Host ""
Write-Host "Press Ctrl+C to stop all services"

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
    Write-Host "Done." -ForegroundColor Green
}
