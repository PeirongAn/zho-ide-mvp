<#
.SYNOPSIS
    Start / Stop / Check Coze Studio (local Docker deployment)
.DESCRIPTION
    Uses the local coze-studio source at d:\codes\nuix\ide\nuix\coze-studio\docker.
    After startup, Coze Studio Web UI is available at http://localhost:8888
.PARAMETER Stop
    Stop all Coze Studio services
.PARAMETER Status
    Show status of Coze Studio services
#>
param(
    [switch]$Stop,
    [switch]$Status
)

$ErrorActionPreference = "Stop"
$COZE_DOCKER_DIR = "d:\codes\nuix\ide\nuix\coze-studio\docker"

function Ensure-Docker {
    try {
        docker info 2>$null | Out-Null
    } catch {
        Write-Error "Docker is not running. Please start Docker Desktop first."
        exit 1
    }
    Write-Host "[OK] Docker is running" -ForegroundColor Green
}

function Start-CozeStudio {
    if (-not (Test-Path $COZE_DOCKER_DIR)) {
        Write-Error "Coze Studio not found at $COZE_DOCKER_DIR"
        exit 1
    }

    Write-Host "[INFO] Starting Coze Studio services..." -ForegroundColor Cyan
    Push-Location $COZE_DOCKER_DIR
    try {
        docker compose --profile '*' up -d
        if ($LASTEXITCODE -ne 0) {
            Write-Error "Failed to start Coze Studio"
            exit 1
        }
    } finally {
        Pop-Location
    }

    Write-Host ""
    Write-Host "========================================" -ForegroundColor Green
    Write-Host " Coze Studio is starting up..." -ForegroundColor Green
    Write-Host " Web UI:  http://localhost:8888" -ForegroundColor Yellow
    Write-Host " (wait ~30s for all services to be ready)" -ForegroundColor DarkGray
    Write-Host "========================================" -ForegroundColor Green
}

function Stop-CozeStudio {
    if (-not (Test-Path $COZE_DOCKER_DIR)) {
        Write-Host "[WARN] Coze Studio docker dir not found at $COZE_DOCKER_DIR" -ForegroundColor Yellow
        return
    }
    Write-Host "[INFO] Stopping Coze Studio services..." -ForegroundColor Cyan
    Push-Location $COZE_DOCKER_DIR
    try {
        docker compose --profile '*' down
    } finally {
        Pop-Location
    }
    Write-Host "[OK] Coze Studio stopped" -ForegroundColor Green
}

function Show-Status {
    if (-not (Test-Path $COZE_DOCKER_DIR)) {
        Write-Host "[WARN] Coze Studio docker dir not found at $COZE_DOCKER_DIR" -ForegroundColor Yellow
        return
    }
    Push-Location $COZE_DOCKER_DIR
    try {
        docker compose --profile '*' ps
    } finally {
        Pop-Location
    }

    Write-Host ""
    try {
        $response = Invoke-WebRequest -Uri "http://localhost:8888" -TimeoutSec 3 -UseBasicParsing -ErrorAction SilentlyContinue
        if ($response.StatusCode -eq 200) {
            Write-Host "[OK] Coze Studio Web UI is reachable at http://localhost:8888" -ForegroundColor Green
        }
    } catch {
        Write-Host "[WARN] Coze Studio Web UI is not reachable yet" -ForegroundColor Yellow
    }
}

# Main
if ($Stop) {
    Stop-CozeStudio
} elseif ($Status) {
    Show-Status
} else {
    Ensure-Docker
    Start-CozeStudio
}
