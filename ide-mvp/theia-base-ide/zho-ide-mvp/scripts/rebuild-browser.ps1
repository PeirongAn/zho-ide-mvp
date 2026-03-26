param(
    [ValidateSet("browser", "electron", "all")]
    [string]$Target = "browser",
    [switch]$Start,
    [string]$Only = "",
    [switch]$SkipBuild,
    [switch]$Fast,
    [switch]$Full,
    [switch]$CssOnly,
    [switch]$Watch
)

$ErrorActionPreference = "Continue"

$ROOT = Split-Path -Parent $PSScriptRoot
if (-not (Test-Path "$ROOT\packages")) {
    $ROOT = "d:\codes\nuix\ide\nuix\ide-mvp\theia-base-ide\zho-ide-mvp"
}
$BROWSER_DIR  = Join-Path $ROOT "applications\browser"
$ELECTRON_DIR = Join-Path $ROOT "applications\electron"

$ALL_PACKAGES = @(
    "zho-core",
    "zho-ai",
    "zho-node-panel",
    "zho-task-panel",
    "zho-performance-panel",
    "zho-hypergraph-panel",
    "zho-ue-panel",
    "zho-log-panel",
    "zho-zenoh-debugger",
    "zho-video-panel",
    "zho-harmonyos",
    "right-workflow",
    "left-metadata",
    "bottom-norm"
)

$CSS_PACKAGES = @(
    "zho-node-panel",
    "zho-task-panel",
    "zho-performance-panel",
    "zho-ue-panel",
    "zho-log-panel",
    "zho-zenoh-debugger",
    "zho-video-panel"
)

function Write-Step($msg) {
    Write-Host ""
    Write-Host "=== $msg ===" -ForegroundColor Cyan
}

function Get-Elapsed($from) {
    $s = ((Get-Date) - $from).TotalSeconds
    return "{0:N1}s" -f $s
}

# ── Banner ──
$totalStart = Get-Date
Write-Host ""
Write-Host "============================================" -ForegroundColor Cyan
Write-Host "  Zho IDE Rebuild  Target: $Target" -ForegroundColor Cyan
Write-Host "============================================" -ForegroundColor Cyan

# ── Watch ──
if ($Watch) {
    Write-Step "Watch mode (Ctrl+C to stop)"
    Write-Host "  Terminal A (tsc):  cd $ROOT; npx tsc -b --watch" -ForegroundColor White
    if ($Target -ne "electron") {
        Write-Host "  Terminal B (browser): cd $BROWSER_DIR; yarn theia build --mode development --watch" -ForegroundColor White
    }
    if ($Target -ne "browser") {
        Write-Host "  Terminal B (electron): cd $ELECTRON_DIR; yarn theia build --mode development --watch" -ForegroundColor White
    }
    Write-Host ""
    Write-Host "  Starting tsc watch now..." -ForegroundColor Yellow
    Set-Location $ROOT
    npx tsc -b --watch
    exit 0
}

# ── Step 0: yarn install ──
if (-not $Fast) {
    Write-Step "Step 0: yarn install"
    $t = Get-Date
    Set-Location $ROOT
    cmd /c "yarn 2>&1" | Out-Null
    Write-Host "  Done ($(Get-Elapsed $t))" -ForegroundColor Green
}
else {
    Write-Host ""
    Write-Host "  Skip yarn install (-Fast)" -ForegroundColor DarkGray
}

# ── Step 1: compile packages ──
$failed = 0

if (-not $SkipBuild) {

    if ($Full) {
        Write-Step "Step 1a: Clean build cache"
        $t = Get-Date
        foreach ($pkg in $ALL_PACKAGES) {
            $libDir = Join-Path $ROOT "packages\$pkg\lib"
            $bi = Join-Path $ROOT "packages\$pkg\tsconfig.tsbuildinfo"
            if (Test-Path $libDir) { Remove-Item $libDir -Recurse -Force }
            if (Test-Path $bi) { Remove-Item $bi -Force }
        }
        Write-Host "  Done ($(Get-Elapsed $t))" -ForegroundColor Green
    }

    if (-not $CssOnly) {
        Write-Step "Step 1: Compile TypeScript"
        $t = Get-Date

        if ($Only -ne "") {
            $pkgList = $Only.Split(",") | ForEach-Object { $_.Trim() }
            Write-Host "  Only: $($pkgList -join ', ')" -ForegroundColor Yellow
        }
        else {
            $pkgList = $ALL_PACKAGES
        }

        $compiled = 0
        $skipped = 0
        foreach ($pkg in $pkgList) {
            $pkgDir = Join-Path $ROOT "packages\$pkg"
            $tscfg = Join-Path $pkgDir "tsconfig.json"
            if (-not (Test-Path $tscfg)) {
                $skipped++
                continue
            }
            $idx = $compiled + $failed + $skipped + 1
            Write-Host "  [$idx/$($pkgList.Count)] $pkg ..." -NoNewline
            $pt = Get-Date
            Set-Location $pkgDir
            $output = cmd /c "npx tsc -b 2>&1"
            if ($LASTEXITCODE -ne 0) {
                Write-Host " FAIL" -ForegroundColor Red
                $output | ForEach-Object { Write-Host "    $_" -ForegroundColor Red }
                $failed++
            }
            else {
                Write-Host " OK ($(Get-Elapsed $pt))" -ForegroundColor Green
                $compiled++
            }
        }
        Set-Location $ROOT
        Write-Host ""
        if ($failed -gt 0) {
            Write-Host "  Result: $compiled OK, $failed FAIL, $skipped skip ($(Get-Elapsed $t))" -ForegroundColor Yellow
        }
        else {
            Write-Host "  Result: $compiled OK, $skipped skip ($(Get-Elapsed $t))" -ForegroundColor Green
        }
    }
    else {
        Write-Host ""
        Write-Host "  Skip TypeScript compile (-CssOnly)" -ForegroundColor DarkGray
    }

    # Copy CSS
    Write-Step "Step 1b: Copy CSS"
    $t = Get-Date
    $cssCount = 0
    foreach ($pkg in $CSS_PACKAGES) {
        $srcCss = Join-Path $ROOT "packages\$pkg\src\browser"
        $libCss = Join-Path $ROOT "packages\$pkg\lib\browser"
        $hasCSS = (Test-Path $srcCss) -and (Get-ChildItem (Join-Path $srcCss "*.css") -ErrorAction SilentlyContinue)
        if ($hasCSS) {
            if (-not (Test-Path $libCss)) {
                New-Item -ItemType Directory -Path $libCss -Force | Out-Null
            }
            Copy-Item (Join-Path $srcCss "*.css") $libCss -Force
            $cssCount++
        }
    }
    Write-Host "  $cssCount packages ($(Get-Elapsed $t))" -ForegroundColor Green

    if ($failed -gt 0) {
        Write-Host ""
        Write-Host "  Compile errors found. Continue? (y/N) " -NoNewline -ForegroundColor Yellow
        $ans = Read-Host
        if ($ans -ne "y" -and $ans -ne "Y") {
            Write-Host "  Aborted." -ForegroundColor Red
            exit 1
        }
    }
}
else {
    Write-Host ""
    Write-Host "  Skip packages compile (-SkipBuild)" -ForegroundColor DarkGray
}

# ── Step 2: webpack bundle ──
function Do-Bundle($bName, $bDir, $bTarget) {
    Write-Step "Step 2: Webpack ($bName)"
    $t = Get-Date
    Set-Location $bDir
    if ($bTarget -eq "browser") {
        cmd /c "yarn theia build --app-target=browser --mode development"
    }
    else {
        cmd /c "yarn theia build --mode development"
    }
    if ($LASTEXITCODE -ne 0) {
        Write-Host "  $bName bundle FAILED!" -ForegroundColor Red
        exit 1
    }
    Write-Host "  Done ($(Get-Elapsed $t))" -ForegroundColor Green
}

if ($Target -eq "browser" -or $Target -eq "all") {
    Do-Bundle "Browser" $BROWSER_DIR "browser"
}
if ($Target -eq "electron" -or $Target -eq "all") {
    Do-Bundle "Electron" $ELECTRON_DIR "electron"
}

# ── Done ──
Set-Location $ROOT
Write-Host ""
Write-Host "============================================" -ForegroundColor Green
Write-Host "  Build complete! Target: $Target  Time: $(Get-Elapsed $totalStart)" -ForegroundColor Green
Write-Host "============================================" -ForegroundColor Green
Write-Host ""

# ── Launch ──
if ($Start) {
    if ($Target -eq "electron") {
        Write-Step "Launch Electron IDE"
        Set-Location $ROOT
        yarn electron start
    }
    else {
        Write-Step "Launch Browser IDE"
        Write-Host "  http://localhost:3000" -ForegroundColor Yellow
        Write-Host "  Ctrl+C to stop" -ForegroundColor DarkGray
        Write-Host ""
        Set-Location $BROWSER_DIR
        yarn start --plugins=local-dir:../../plugins
    }
}
else {
    Write-Host "To launch:" -ForegroundColor Cyan
    if ($Target -eq "browser" -or $Target -eq "all") {
        Write-Host "  Browser:  .\scripts\rebuild-browser.ps1 -Start" -ForegroundColor White
        Write-Host "            yarn browser start" -ForegroundColor DarkGray
    }
    if ($Target -eq "electron" -or $Target -eq "all") {
        Write-Host "  Electron: .\scripts\rebuild-browser.ps1 -Target electron -Start" -ForegroundColor White
        Write-Host "            yarn electron start" -ForegroundColor DarkGray
    }
    Write-Host ""
}
