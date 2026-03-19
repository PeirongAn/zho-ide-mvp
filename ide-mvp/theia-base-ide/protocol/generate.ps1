# ============================================================
# ZHO Protocol 代码生成脚本（Windows PowerShell）
# 从 proto/ 目录生成 TypeScript 和 Python 类型定义
#
# 前置要求：
#   - protoc（Protocol Buffers 编译器）已安装
#   - ts-proto 插件：npm install -g ts-proto
#   - betterproto（Python）：pip install betterproto[compiler]
# ============================================================

param(
    [switch]$TsOnly,
    [switch]$PyOnly
)

$PROTO_DIR = "$PSScriptRoot\proto"
$OUT_TS    = "$PSScriptRoot\generated\ts"
$OUT_PY    = "$PSScriptRoot\generated\python"

# 确保输出目录存在
New-Item -ItemType Directory -Force -Path $OUT_TS | Out-Null
New-Item -ItemType Directory -Force -Path $OUT_PY | Out-Null

# 收集所有 proto 文件
$PROTO_FILES = Get-ChildItem -Path $PROTO_DIR -Filter "*.proto" -Recurse | ForEach-Object { $_.FullName }

if (-not $PROTO_FILES) {
    Write-Error "No .proto files found in $PROTO_DIR"
    exit 1
}

Write-Host "Found proto files:"
$PROTO_FILES | ForEach-Object { Write-Host "  - $_" }

# ── TypeScript 代码生成 ──────────────────────
if (-not $PyOnly) {
    Write-Host "`nGenerating TypeScript types..."
    
    # 检查 protoc-gen-ts_proto 是否可用
    if (-not (Get-Command "protoc-gen-ts_proto" -ErrorAction SilentlyContinue)) {
        Write-Warning "protoc-gen-ts_proto not found. Install with: npm install -g ts-proto"
        Write-Warning "Skipping TypeScript generation."
    } else {
        $protoFileArgs = $PROTO_FILES -join " "
        $cmd = "protoc --plugin=protoc-gen-ts_proto=`"$(Get-Command protoc-gen-ts_proto).Source`" " +
               "--ts_proto_out=`"$OUT_TS`" " +
               "--ts_proto_opt=esModuleInterop=true " +
               "--ts_proto_opt=outputEncodeMethods=false " +
               "--ts_proto_opt=outputJsonMethods=true " +
               "--proto_path=`"$PROTO_DIR`" " +
               $protoFileArgs
        
        Write-Host "Running: $cmd"
        Invoke-Expression $cmd
        
        if ($LASTEXITCODE -eq 0) {
            Write-Host "TypeScript types generated in: $OUT_TS" -ForegroundColor Green
        } else {
            Write-Error "TypeScript generation failed with exit code $LASTEXITCODE"
        }
    }
}

# ── Python 代码生成 ──────────────────────────
if (-not $TsOnly) {
    Write-Host "`nGenerating Python types..."
    
    # 检查 betterproto 是否可用
    if (-not (Get-Command "python" -ErrorAction SilentlyContinue)) {
        Write-Warning "python not found. Skipping Python generation."
    } else {
        $pythonCheck = python -c "import betterproto; print('ok')" 2>&1
        if ($pythonCheck -ne "ok") {
            Write-Warning "betterproto not installed. Install with: pip install betterproto[compiler]"
            Write-Warning "Skipping Python generation."
        } else {
            $protoFileArgs = $PROTO_FILES -join " "
            $cmd = "python -m grpc_tools.protoc " +
                   "--python_betterproto_out=`"$OUT_PY`" " +
                   "--proto_path=`"$PROTO_DIR`" " +
                   $protoFileArgs
            
            Write-Host "Running: $cmd"
            Invoke-Expression $cmd
            
            if ($LASTEXITCODE -eq 0) {
                Write-Host "Python types generated in: $OUT_PY" -ForegroundColor Green
            } else {
                Write-Error "Python generation failed with exit code $LASTEXITCODE"
            }
        }
    }
}

Write-Host "`nDone!" -ForegroundColor Green
