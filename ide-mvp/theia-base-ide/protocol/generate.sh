#!/usr/bin/env bash
# ============================================================
# ZHO Protocol 代码生成脚本（Linux/macOS）
# 从 proto/ 目录生成 TypeScript 和 Python 类型定义
#
# 前置要求：
#   - protoc（Protocol Buffers 编译器）已安装
#   - ts-proto 插件：npm install -g ts-proto
#   - betterproto（Python）：pip install betterproto[compiler]
# ============================================================

set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROTO_DIR="$SCRIPT_DIR/proto"
OUT_TS="$SCRIPT_DIR/generated/ts"
OUT_PY="$SCRIPT_DIR/generated/python"

TS_ONLY=false
PY_ONLY=false

while [[ "$#" -gt 0 ]]; do
    case $1 in
        --ts-only) TS_ONLY=true ;;
        --py-only) PY_ONLY=true ;;
        *) echo "Unknown parameter: $1"; exit 1 ;;
    esac
    shift
done

mkdir -p "$OUT_TS" "$OUT_PY"

# 收集所有 proto 文件
PROTO_FILES=$(find "$PROTO_DIR" -name "*.proto" | tr '\n' ' ')

if [ -z "$PROTO_FILES" ]; then
    echo "ERROR: No .proto files found in $PROTO_DIR"
    exit 1
fi

echo "Found proto files:"
find "$PROTO_DIR" -name "*.proto" | while read f; do echo "  - $f"; done

# ── TypeScript 代码生成 ──────────────────────
if [ "$PY_ONLY" = false ]; then
    echo ""
    echo "Generating TypeScript types..."
    
    if ! command -v protoc-gen-ts_proto &> /dev/null; then
        echo "WARNING: protoc-gen-ts_proto not found. Install with: npm install -g ts-proto"
        echo "Skipping TypeScript generation."
    else
        protoc \
            --plugin=protoc-gen-ts_proto="$(which protoc-gen-ts_proto)" \
            --ts_proto_out="$OUT_TS" \
            --ts_proto_opt=esModuleInterop=true \
            --ts_proto_opt=outputEncodeMethods=false \
            --ts_proto_opt=outputJsonMethods=true \
            --proto_path="$PROTO_DIR" \
            $PROTO_FILES
        echo "TypeScript types generated in: $OUT_TS"
    fi
fi

# ── Python 代码生成 ──────────────────────────
if [ "$TS_ONLY" = false ]; then
    echo ""
    echo "Generating Python types..."
    
    if ! python3 -c "import betterproto" &> /dev/null; then
        echo "WARNING: betterproto not installed. Install with: pip install betterproto[compiler]"
        echo "Skipping Python generation."
    else
        python3 -m grpc_tools.protoc \
            --python_betterproto_out="$OUT_PY" \
            --proto_path="$PROTO_DIR" \
            $PROTO_FILES
        echo "Python types generated in: $OUT_PY"
    fi
fi

echo ""
echo "Done!"
