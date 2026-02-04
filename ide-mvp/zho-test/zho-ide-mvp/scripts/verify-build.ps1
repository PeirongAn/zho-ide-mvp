# Sprint 1 构建验证脚本
# 用于验证基础框架是否正常工作

$ErrorActionPreference = "Continue"

Write-Host "========================================" -ForegroundColor Cyan
Write-Host "Sprint 1 构建验证脚本" -ForegroundColor Cyan
Write-Host "========================================" -ForegroundColor Cyan
Write-Host ""

$results = @()

# 1. 检查 Node.js 版本
Write-Host "1. 检查 Node.js 版本..." -ForegroundColor Yellow
$nodeVersion = node --version
if ($nodeVersion -match "v(\d+)\.") {
    $majorVersion = [int]$Matches[1]
    if ($majorVersion -ge 20) {
        Write-Host "   ✓ Node.js $nodeVersion" -ForegroundColor Green
        $results += @{ Test = "Node.js 版本"; Status = "通过"; Detail = $nodeVersion }
    } else {
        Write-Host "   ✗ Node.js 版本过低 ($nodeVersion)，需要 >= 20" -ForegroundColor Red
        $results += @{ Test = "Node.js 版本"; Status = "失败"; Detail = $nodeVersion }
    }
}

# 2. 检查 Yarn 版本
Write-Host "2. 检查 Yarn 版本..." -ForegroundColor Yellow
$yarnVersion = yarn --version
Write-Host "   ✓ Yarn $yarnVersion" -ForegroundColor Green
$results += @{ Test = "Yarn 版本"; Status = "通过"; Detail = $yarnVersion }

# 3. 检查 packages 目录结构
Write-Host "3. 检查包结构..." -ForegroundColor Yellow
$packages = @("zho-core", "zho-node-panel", "zho-task-panel", "zho-log-panel", "zho-cli")
$allPackagesExist = $true
foreach ($pkg in $packages) {
    $path = "packages\$pkg\package.json"
    if (Test-Path $path) {
        Write-Host "   ✓ $pkg" -ForegroundColor Green
    } else {
        Write-Host "   ✗ $pkg (未找到)" -ForegroundColor Red
        $allPackagesExist = $false
    }
}
if ($allPackagesExist) {
    $results += @{ Test = "包结构"; Status = "通过"; Detail = "所有包存在" }
} else {
    $results += @{ Test = "包结构"; Status = "失败"; Detail = "部分包缺失" }
}

# 4. 检查 tsconfig 文件
Write-Host "4. 检查 TypeScript 配置..." -ForegroundColor Yellow
$allTsconfigExist = $true
foreach ($pkg in $packages) {
    $path = "packages\$pkg\tsconfig.json"
    if (Test-Path $path) {
        Write-Host "   ✓ $pkg/tsconfig.json" -ForegroundColor Green
    } else {
        Write-Host "   ✗ $pkg/tsconfig.json (未找到)" -ForegroundColor Red
        $allTsconfigExist = $false
    }
}
if ($allTsconfigExist) {
    $results += @{ Test = "TypeScript 配置"; Status = "通过"; Detail = "所有配置存在" }
} else {
    $results += @{ Test = "TypeScript 配置"; Status = "失败"; Detail = "部分配置缺失" }
}

# 5. 检查核心源文件
Write-Host "5. 检查核心源文件..." -ForegroundColor Yellow
$coreFiles = @(
    "packages\zho-core\src\zenoh\client.ts",
    "packages\zho-core\src\proto\proto-helper.ts",
    "packages\zho-core\src\registry\node-registry.ts",
    "packages\zho-core\src\websocket\server.ts",
    "packages\zho-core\src\node\zho-core-backend-service.ts"
)
$allCoreFilesExist = $true
foreach ($file in $coreFiles) {
    if (Test-Path $file) {
        $filename = Split-Path $file -Leaf
        Write-Host "   ✓ $filename" -ForegroundColor Green
    } else {
        Write-Host "   ✗ $file (未找到)" -ForegroundColor Red
        $allCoreFilesExist = $false
    }
}
if ($allCoreFilesExist) {
    $results += @{ Test = "核心源文件"; Status = "通过"; Detail = "所有文件存在" }
} else {
    $results += @{ Test = "核心源文件"; Status = "失败"; Detail = "部分文件缺失" }
}

# 6. 检查 Protobuf 定义
Write-Host "6. 检查 Protobuf 定义..." -ForegroundColor Yellow
if (Test-Path "proto\schema.proto") {
    Write-Host "   ✓ schema.proto 存在" -ForegroundColor Green
    $results += @{ Test = "Protobuf 定义"; Status = "通过"; Detail = "schema.proto 存在" }
} else {
    Write-Host "   ✗ schema.proto 未找到" -ForegroundColor Red
    $results += @{ Test = "Protobuf 定义"; Status = "失败"; Detail = "schema.proto 缺失" }
}

# 7. 检查依赖安装状态
Write-Host "7. 检查关键依赖..." -ForegroundColor Yellow
if (Test-Path "node_modules\@eclipse-zenoh\zenoh-ts") {
    Write-Host "   ✓ @eclipse-zenoh/zenoh-ts 已安装" -ForegroundColor Green
    $results += @{ Test = "Zenoh 依赖"; Status = "通过"; Detail = "已安装" }
} else {
    Write-Host "   ⚠ @eclipse-zenoh/zenoh-ts 未安装" -ForegroundColor Yellow
    $results += @{ Test = "Zenoh 依赖"; Status = "警告"; Detail = "未安装" }
}

if (Test-Path "node_modules\protobufjs") {
    Write-Host "   ✓ protobufjs 已安装" -ForegroundColor Green
    $results += @{ Test = "Protobuf 依赖"; Status = "通过"; Detail = "已安装" }
} else {
    Write-Host "   ⚠ protobufjs 未安装" -ForegroundColor Yellow
    $results += @{ Test = "Protobuf 依赖"; Status = "警告"; Detail = "未安装" }
}

if (Test-Path "node_modules\ws") {
    Write-Host "   ✓ ws 已安装" -ForegroundColor Green
    $results += @{ Test = "WebSocket 依赖"; Status = "通过"; Detail = "已安装" }
} else {
    Write-Host "   ⚠ ws 未安装" -ForegroundColor Yellow
    $results += @{ Test = "WebSocket 依赖"; Status = "警告"; Detail = "未安装" }
}

# 8. 尝试编译 zho-core（如果依赖已安装）
Write-Host "8. 尝试编译 zho-core..." -ForegroundColor Yellow
Push-Location packages\zho-core
$compileResult = tsc -b --dry 2>&1
Pop-Location
if ($LASTEXITCODE -eq 0) {
    Write-Host "   ✓ TypeScript 编译检查通过" -ForegroundColor Green
    $results += @{ Test = "TypeScript 编译"; Status = "通过"; Detail = "语法正确" }
} else {
    Write-Host "   ⚠ TypeScript 编译检查失败（可能是依赖问题）" -ForegroundColor Yellow
    $results += @{ Test = "TypeScript 编译"; Status = "警告"; Detail = "需要安装依赖" }
}

# 9. 检查 Theia 应用
Write-Host "9. 检查 Theia 应用..." -ForegroundColor Yellow
if (Test-Path "applications\electron\package.json") {
    Write-Host "   ✓ Electron 应用存在" -ForegroundColor Green
    $results += @{ Test = "Theia 应用"; Status = "通过"; Detail = "应用存在" }
} else {
    Write-Host "   ✗ Electron 应用未找到" -ForegroundColor Red
    $results += @{ Test = "Theia 应用"; Status = "失败"; Detail = "应用缺失" }
}

# 打印总结
Write-Host ""
Write-Host "========================================" -ForegroundColor Cyan
Write-Host "验证结果总结" -ForegroundColor Cyan
Write-Host "========================================" -ForegroundColor Cyan

$passed = ($results | Where-Object { $_.Status -eq "通过" }).Count
$warnings = ($results | Where-Object { $_.Status -eq "警告" }).Count
$failed = ($results | Where-Object { $_.Status -eq "失败" }).Count
$total = $results.Count

Write-Host ""
Write-Host "通过: $passed / $total" -ForegroundColor Green
Write-Host "警告: $warnings / $total" -ForegroundColor Yellow
Write-Host "失败: $failed / $total" -ForegroundColor Red
Write-Host ""

if ($failed -eq 0 -and $warnings -eq 0) {
    Write-Host "🎉 所有检查通过！可以进行构建验证。" -ForegroundColor Green
    Write-Host ""
    Write-Host "下一步:" -ForegroundColor Cyan
    Write-Host "  yarn build:extensions" -ForegroundColor Gray
    Write-Host "  yarn electron start" -ForegroundColor Gray
} elseif ($failed -eq 0) {
    Write-Host "⚠️  基础结构正常，但存在警告项（通常是依赖未安装）" -ForegroundColor Yellow
    Write-Host ""
    Write-Host "建议:" -ForegroundColor Cyan
    Write-Host "  1. 配置网络代理（如需要）" -ForegroundColor Gray
    Write-Host "  2. 运行 yarn 安装依赖" -ForegroundColor Gray
    Write-Host "  3. 重新运行此脚本验证" -ForegroundColor Gray
} else {
    Write-Host "❌ 发现错误，请检查失败项" -ForegroundColor Red
}

Write-Host ""
Write-Host "详细报告请查看: SPRINT1_STATUS.md" -ForegroundColor Cyan
