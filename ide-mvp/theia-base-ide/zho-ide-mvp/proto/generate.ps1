# Protobuf 生成脚本 (PowerShell 版本)
# 生成 TypeScript 类型定义

$ErrorActionPreference = "Stop"

Write-Host "生成 Protobuf TypeScript 类型..." -ForegroundColor Cyan

$protoFile = "schema.proto"
$outputDir = "../packages/zho-core/src/proto"
$outputJsFile = "$outputDir/schema.js"
$outputDtsFile = "$outputDir/schema.d.ts"

# 确保输出目录存在
if (-not (Test-Path $outputDir)) {
    New-Item -ItemType Directory -Force -Path $outputDir | Out-Null
}

# 生成 JavaScript 文件
Write-Host "生成 JavaScript..." -ForegroundColor Yellow
npx pbjs -p . -t static-module -w es6 -o $outputJsFile $protoFile

if ($LASTEXITCODE -ne 0) {
    Write-Host "生成 JavaScript 失败" -ForegroundColor Red
    exit 1
}

# 生成 TypeScript 类型定义
Write-Host "生成 TypeScript 类型..." -ForegroundColor Yellow
npx pbts -o $outputDtsFile $outputJsFile

if ($LASTEXITCODE -ne 0) {
    Write-Host "生成 TypeScript 类型失败" -ForegroundColor Red
    exit 1
}

Write-Host "✓ Protobuf 类型生成成功!" -ForegroundColor Green
Write-Host "  - $outputJsFile" -ForegroundColor Gray
Write-Host "  - $outputDtsFile" -ForegroundColor Gray

# 生成 Zenoh 调试节点清单
Write-Host ""
Write-Host "生成 Zenoh 调试节点清单..." -ForegroundColor Yellow
node generate-debug-manifest.js

if ($LASTEXITCODE -ne 0) {
    Write-Host "调试节点清单生成失败（非致命，跳过）" -ForegroundColor Yellow
} else {
    Write-Host "✓ 调试节点清单生成成功!" -ForegroundColor Green
}
