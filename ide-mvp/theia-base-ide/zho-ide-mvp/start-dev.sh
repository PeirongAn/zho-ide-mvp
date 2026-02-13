#!/bin/bash
# ===================================================
# ZHO IDE macOS 一键启动脚本
# 用法: ./start-dev.sh [browser|electron]
# ===================================================

set -e

# 颜色定义
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m'

# 进入项目目录
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$SCRIPT_DIR"

echo -e "${BLUE}========================================${NC}"
echo -e "${BLUE}  ZHO IDE — macOS 开发启动脚本${NC}"
echo -e "${BLUE}========================================${NC}"

# ---------- 环境检查 ----------
echo -e "\n${YELLOW}[1/6] 检查环境...${NC}"

check_command() {
    if command -v "$1" &> /dev/null; then
        local ver
        ver=$($1 --version 2>&1 | head -1)
        echo -e "  ${GREEN}✓${NC} $1 ($ver)"
        return 0
    else
        echo -e "  ${RED}✗${NC} $1 未安装"
        return 1
    fi
}

check_command node || { echo "请先安装 Node.js >= 20: brew install node@20"; exit 1; }
check_command yarn || { echo "请先安装 Yarn Classic: npm install -g yarn"; exit 1; }

# Node 版本检查
NODE_MAJOR=$(node -v | sed 's/v//' | cut -d. -f1)
if [ "$NODE_MAJOR" -lt 20 ]; then
    echo -e "  ${RED}✗${NC} Node.js 版本过低 (需要 >= 20, 当前 $(node -v))"
    exit 1
fi

# 可选服务检查
ZENOH_AVAILABLE=false
OLLAMA_AVAILABLE=false

if command -v zenohd &> /dev/null; then
    echo -e "  ${GREEN}✓${NC} zenohd (Zenoh Router 可用)"
    ZENOH_AVAILABLE=true
else
    echo -e "  ${YELLOW}○${NC} zenohd 未安装 (通信功能将不可用)"
fi

if command -v ollama &> /dev/null; then
    echo -e "  ${GREEN}✓${NC} ollama (本地 LLM 可用)"
    OLLAMA_AVAILABLE=true
else
    echo -e "  ${YELLOW}○${NC} ollama 未安装 (AI 功能将不可用)"
fi

# ---------- 检查依赖 ----------
echo -e "\n${YELLOW}[2/6] 检查依赖...${NC}"
if [ ! -d "node_modules" ]; then
    echo -e "  ${YELLOW}未检测到 node_modules，执行 yarn install...${NC}"
    yarn install
else
    echo -e "  ${GREEN}✓${NC} node_modules 已存在"
fi

# ---------- 检查构建 ----------
echo -e "\n${YELLOW}[3/6] 检查构建产物...${NC}"
NEED_BUILD=false
for pkg in packages/zho-core packages/zho-ai packages/zho-node-panel packages/zho-log-panel packages/zho-task-panel packages/zho-ue-panel packages/zho-harmonyos; do
    if [ ! -d "$pkg/lib" ]; then
        NEED_BUILD=true
        echo -e "  ${YELLOW}!${NC} $pkg/lib 不存在"
        break
    fi
done

if [ "$NEED_BUILD" = true ]; then
    echo -e "  ${YELLOW}执行 yarn build:dev（首次约 3-5 分钟）...${NC}"
    yarn build:dev
else
    echo -e "  ${GREEN}✓${NC} 构建产物已存在"
fi

# ---------- 检查插件 ----------
echo -e "\n${YELLOW}[4/6] 检查 Theia 插件...${NC}"
if [ ! -d "plugins" ] || [ -z "$(ls -A plugins 2>/dev/null)" ]; then
    echo -e "  ${YELLOW}下载 Theia 插件...${NC}"
    yarn download:plugins
else
    echo -e "  ${GREEN}✓${NC} plugins/ 已存在 ($(ls plugins | wc -l | tr -d ' ') 个插件)"
fi

# ---------- 启动可选服务 ----------
echo -e "\n${YELLOW}[5/6] 启动可选服务...${NC}"

start_background() {
    local name="$1"
    local cmd="$2"
    local process_pattern="$3"
    local logfile="/tmp/zho-${name}.log"

    # 检查是否已在运行
    if pgrep -f "$process_pattern" > /dev/null 2>&1; then
        echo -e "  ${GREEN}✓${NC} $name 已在运行"
        return 0
    fi

    echo -e "  ${BLUE}→${NC} 启动 $name (日志: $logfile)"
    eval "$cmd" > "$logfile" 2>&1 &
    local pid=$!
    sleep 2

    if kill -0 "$pid" 2>/dev/null; then
        echo -e "  ${GREEN}✓${NC} $name 启动成功 (PID: $pid)"
    else
        echo -e "  ${RED}✗${NC} $name 启动失败，查看 $logfile"
    fi
}

if [ "$ZENOH_AVAILABLE" = true ]; then
    start_background "zenohd" "zenohd -c zenoh-config.json5" "zenohd"
fi

if [ "$OLLAMA_AVAILABLE" = true ]; then
    start_background "ollama" "ollama serve" "ollama serve"
fi

# ---------- 启动 IDE ----------
echo -e "\n${YELLOW}[6/6] 启动 IDE...${NC}"

MODE="${1:-electron}"

case "$MODE" in
    browser)
        echo -e "  ${BLUE}→${NC} 启动浏览器版 IDE..."
        echo -e ""
        echo -e "  ${GREEN}============================================${NC}"
        echo -e "  ${GREEN}  IDE 启动后请访问: http://localhost:3000${NC}"
        echo -e "  ${GREEN}  按 Ctrl+C 停止${NC}"
        echo -e "  ${GREEN}============================================${NC}"
        echo -e ""
        yarn browser start
        ;;
    electron)
        echo -e "  ${BLUE}→${NC} 启动 Electron 桌面版 IDE..."
        echo -e ""
        echo -e "  ${GREEN}============================================${NC}"
        echo -e "  ${GREEN}  IDE 窗口即将打开...${NC}"
        echo -e "  ${GREEN}  关闭窗口或按 Ctrl+C 停止${NC}"
        echo -e "  ${GREEN}============================================${NC}"
        echo -e ""
        yarn electron start
        ;;
    *)
        echo -e "  ${RED}未知模式: $MODE${NC}"
        echo -e "  用法: $0 [browser|electron]"
        exit 1
        ;;
esac
