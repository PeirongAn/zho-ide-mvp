# Sprint 1 Build Verification Script
# Simplified version without Chinese characters

$ErrorActionPreference = "Continue"

Write-Host "========================================"
Write-Host "Sprint 1 Build Verification"
Write-Host "========================================"
Write-Host ""

# Check Node.js version
Write-Host "1. Checking Node.js version..."
$nodeVersion = node --version
Write-Host "   Node.js: $nodeVersion"

# Check Yarn version
Write-Host "2. Checking Yarn version..."
$yarnVersion = yarn --version
Write-Host "   Yarn: $yarnVersion"

# Check package structure
Write-Host "3. Checking package structure..."
$packages = @("zho-core", "zho-node-panel", "zho-task-panel", "zho-log-panel", "zho-cli")
foreach ($pkg in $packages) {
    $path = "packages\$pkg\package.json"
    if (Test-Path $path) {
        Write-Host "   [OK] $pkg" -ForegroundColor Green
    } else {
        Write-Host "   [FAIL] $pkg not found" -ForegroundColor Red
    }
}

# Check tsconfig files
Write-Host "4. Checking TypeScript configs..."
foreach ($pkg in $packages) {
    $path = "packages\$pkg\tsconfig.json"
    if (Test-Path $path) {
        Write-Host "   [OK] $pkg/tsconfig.json" -ForegroundColor Green
    } else {
        Write-Host "   [FAIL] $pkg/tsconfig.json not found" -ForegroundColor Red
    }
}

# Check core source files
Write-Host "5. Checking core source files..."
$coreFiles = @(
    "packages\zho-core\src\zenoh\client.ts",
    "packages\zho-core\src\proto\proto-helper.ts",
    "packages\zho-core\src\registry\node-registry.ts",
    "packages\zho-core\src\websocket\server.ts",
    "packages\zho-core\src\node\zho-core-backend-service.ts"
)
foreach ($file in $coreFiles) {
    if (Test-Path $file) {
        $filename = Split-Path $file -Leaf
        Write-Host "   [OK] $filename" -ForegroundColor Green
    } else {
        Write-Host "   [FAIL] $file not found" -ForegroundColor Red
    }
}

# Check Protobuf definition
Write-Host "6. Checking Protobuf definition..."
if (Test-Path "proto\schema.proto") {
    Write-Host "   [OK] schema.proto exists" -ForegroundColor Green
} else {
    Write-Host "   [FAIL] schema.proto not found" -ForegroundColor Red
}

# Check dependencies
Write-Host "7. Checking key dependencies..."
if (Test-Path "packages\zho-core\node_modules\protobufjs") {
    Write-Host "   [OK] protobufjs installed" -ForegroundColor Green
} else {
    Write-Host "   [WARN] protobufjs not installed" -ForegroundColor Yellow
}

if (Test-Path "packages\zho-core\node_modules\ws") {
    Write-Host "   [OK] ws installed" -ForegroundColor Green
} else {
    Write-Host "   [WARN] ws not installed" -ForegroundColor Yellow
}

if (Test-Path "packages\zho-core\node_modules\@eclipse-zenoh") {
    Write-Host "   [OK] zenoh-ts installed" -ForegroundColor Green
} else {
    Write-Host "   [WARN] zenoh-ts not installed" -ForegroundColor Yellow
}

# Check Theia application
Write-Host "8. Checking Theia application..."
if (Test-Path "applications\electron\package.json") {
    Write-Host "   [OK] Electron app exists" -ForegroundColor Green
} else {
    Write-Host "   [FAIL] Electron app not found" -ForegroundColor Red
}

Write-Host ""
Write-Host "========================================"
Write-Host "Verification Complete"
Write-Host "========================================"
Write-Host ""
Write-Host "For detailed status report, see: SPRINT1_STATUS.md"
Write-Host ""
