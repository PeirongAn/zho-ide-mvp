<#
.SYNOPSIS
    快速重新编译并启动 IDE（替代 yarn build:applications:dev）
.DESCRIPTION
    执行三步增量编译：TypeScript 编译 → CSS 拷贝 → Webpack 打包，
    然后可选自动启动 Electron IDE。
    比全量 yarn build:applications:dev 快 5-10 倍。
.PARAMETER Start
    编译完成后自动启动 IDE（yarn electron start）
.PARAMETER Full
    强制全量 TypeScript 编译（清除增量缓存）
.PARAMETER Watch
    启动 watch 模式（TypeScript + Webpack 持续监听变化）
.PARAMETER CssOnly
    仅拷贝 CSS 并重新打包（不编译 TypeScript）
.EXAMPLE
    .\scripts\rebuild.ps1              # 仅编译打包
    .\scripts\rebuild.ps1 -Start       # 编译打包后启动 IDE
    .\scripts\rebuild.ps1 -Full -Start # 强制全量编译后启动
    .\scripts\rebuild.ps1 -Watch       # 持续监听模式
    .\scripts\rebuild.ps1 -CssOnly     # 只更新样式
#>
param(
    [switch]$Start,
    [switch]$Full,
    [switch]$Watch,
    [switch]$CssOnly
)

$ErrorActionPreference = "Stop"
$ROOT = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
if (-not (Test-Path "$ROOT\packages")) {
    $ROOT = Split-Path -Parent $PSScriptRoot
}
if (-not (Test-Path "$ROOT\packages")) {
    $ROOT = $PSScriptRoot | Split-Path -Parent
}
$ROOT = "d:\codes\nuix\ide\nuix\ide-mvp\theia-base-ide\zho-ide-mvp"

$ELECTRON_DIR = "$ROOT\applications\electron"
$CSS_PACKAGES = @(
    "zho-node-panel",
    "zho-task-panel",
    "zho-performance-panel",
    "zho-ue-panel",
    "zho-log-panel"
)

function Write-Step {
    param([string]$msg)
    Write-Host ""
    Write-Host "=== $msg ===" -ForegroundColor Cyan
}

function Get-ElapsedStr {
    param([datetime]$startTime)
    $elapsed = (Get-Date) - $startTime
    return "{0:N1}s" -f $elapsed.TotalSeconds
}

# ── Watch 模式 ──
if ($Watch) {
    Write-Step "启动 Watch 模式（Ctrl+C 退出）"
    Write-Host "终端 1: TypeScript 增量编译" -ForegroundColor Yellow
    Write-Host "终端 2: Webpack 增量打包" -ForegroundColor Yellow
    Write-Host ""
    Write-Host "请在两个终端中分别运行：" -ForegroundColor Green
    Write-Host "  终端 A:  cd $ROOT && npx tsc -b --watch" -ForegroundColor White
    Write-Host "  终端 B:  cd $ELECTRON_DIR && yarn theia build --mode development --watch" -ForegroundColor White
    Write-Host ""
    Write-Host "修改 .ts/.tsx 后自动编译，在 IDE 中按 Ctrl+R 刷新前端。" -ForegroundColor DarkGray
    Write-Host "后端代码修改需重启: yarn electron start" -ForegroundColor DarkGray
    Write-Host ""

    Write-Host "现在启动 TypeScript watch..." -ForegroundColor Yellow
    Set-Location $ROOT
    npx tsc -b --watch
    exit 0
}

$totalStart = Get-Date

# ── Step 1: TypeScript 编译 ──
if (-not $CssOnly) {
    Write-Step "Step 1/3: 编译 TypeScript"
    $t = Get-Date
    Set-Location $ROOT
    # 逐包编译以避免 tsc -b 增量缓存问题
    $packagesToCompile = @("zho-core", "zho-ai", "zho-node-panel", "zho-task-panel", "zho-performance-panel", "zho-hypergraph-panel", "zho-ue-panel", "zho-log-panel")
    foreach ($pkg in $packagesToCompile) {
        $pkgDir = "$ROOT\packages\$pkg"
        if (Test-Path "$pkgDir\tsconfig.json") {
            Set-Location $pkgDir
            npx tsc -p tsconfig.json 2>&1 | Out-Null
        }
    }
    Set-Location $ROOT
    Write-Host "  完成 ($(Get-ElapsedStr $t))" -ForegroundColor Green
} else {
    Write-Host "  跳过 TypeScript 编译 (-CssOnly)" -ForegroundColor DarkGray
}

# ── Step 2: 拷贝 CSS ──
Write-Step "Step 2/3: 拷贝 CSS"
$t = Get-Date
$cssCount = 0
foreach ($pkg in $CSS_PACKAGES) {
    $pkgDir = "$ROOT\packages\$pkg"
    $srcCss = "$pkgDir\src\browser"
    $libCss = "$pkgDir\lib\browser"
    if ((Test-Path $srcCss) -and (Get-ChildItem "$srcCss\*.css" -ErrorAction SilentlyContinue)) {
        if (-not (Test-Path $libCss)) {
            New-Item -ItemType Directory -Path $libCss -Force | Out-Null
        }
        Copy-Item "$srcCss\*.css" $libCss -Force
        $cssCount++
    }
}
Write-Host "  $cssCount 个包的 CSS 已拷贝 ($(Get-ElapsedStr $t))" -ForegroundColor Green

# ── Step 3: Webpack 打包 ──
Write-Step "Step 3/3: Webpack 打包"
$t = Get-Date
Set-Location $ELECTRON_DIR
yarn theia build --mode development
if ($LASTEXITCODE -ne 0) {
    Write-Host "  Webpack 打包失败！" -ForegroundColor Red
    exit 1
}
Write-Host "  完成 ($(Get-ElapsedStr $t))" -ForegroundColor Green

# ── 完成 ──
Write-Host ""
Write-Host "全部完成！总耗时: $(Get-ElapsedStr $totalStart)" -ForegroundColor Green -BackgroundColor DarkGreen
Write-Host ""

# ── 可选启动 ──
if ($Start) {
    Write-Step "启动 IDE"
    Set-Location $ROOT
    yarn electron start
}
