#!/bin/bash
# Protobuf 生成脚本 (Shell 版本)
# 生成 TypeScript 类型定义

set -e

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$SCRIPT_DIR"

PROTO_FILE="schema.proto"
OUTPUT_DIR="../packages/zho-core/src/proto"
OUTPUT_JS_FILE="$OUTPUT_DIR/schema.js"
OUTPUT_DTS_FILE="$OUTPUT_DIR/schema.d.ts"

echo -e "\033[36m生成 Protobuf TypeScript 类型...\033[0m"

# 确保输出目录存在
mkdir -p "$OUTPUT_DIR"

# 生成 JavaScript 文件
echo -e "\033[33m生成 JavaScript...\033[0m"
npx pbjs -p . -t static-module -w es6 -o "$OUTPUT_JS_FILE" "$PROTO_FILE"

# 生成 TypeScript 类型定义
echo -e "\033[33m生成 TypeScript 类型...\033[0m"
npx pbts -o "$OUTPUT_DTS_FILE" "$OUTPUT_JS_FILE"

echo -e "\033[32m✓ Protobuf 类型生成成功!\033[0m"
echo -e "\033[90m  - $OUTPUT_JS_FILE\033[0m"
echo -e "\033[90m  - $OUTPUT_DTS_FILE\033[0m"

# 生成 Zenoh 调试节点清单
echo ""
echo -e "\033[33m生成 Zenoh 调试节点清单...\033[0m"
if node generate-debug-manifest.js; then
    echo -e "\033[32m✓ 调试节点清单生成成功!\033[0m"
else
    echo -e "\033[33m调试节点清单生成失败（非致命，跳过）\033[0m"
fi
