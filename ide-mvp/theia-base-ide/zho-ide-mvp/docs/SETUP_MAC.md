# ZHO IDE (Theia) — macOS 环境搭建指南

本文档指导你在 macOS 上从零搭建 ZHO IDE 的开发环境并启动运行。

---

## 1. 前置要求

### 1.1 硬件要求

| 项目 | 最低要求 | 推荐配置 |
|------|----------|----------|
| 内存 | 8 GB | 16 GB+ |
| 磁盘空间 | 15 GB | 30 GB+（含 node_modules + plugins） |
| 处理器 | Apple Silicon / Intel | Apple Silicon M1+ |
| macOS | 12.0 (Monterey) | 14.0+ (Sonoma) |

### 1.2 软件要求

| 软件 | 版本 | 用途 | 安装方式 |
|------|------|------|----------|
| Node.js | >= 20 | 运行时 | brew / nvm |
| Yarn | >= 1.22, < 2 | 包管理器 (Classic) | npm |
| Python | 3.x | node-gyp 编译 | brew / 系统自带 |
| Xcode Command Line Tools | 最新 | C++ 编译 (native modules) | xcode-select |
| Git | >= 2.30 | 版本控制 | brew / 系统自带 |

**可选软件**:

| 软件 | 版本 | 用途 |
|------|------|------|
| Zenoh Router (zenohd) | >= 1.0 | Zenoh 实时通信 |
| Ollama | >= 0.3 | 本地大模型（AI 功能） |
| Docker | >= 24 | Coze Studio 本地部署 |
| UE5 Editor | 5.3+ | UE5 Pixel Streaming |

---

## 2. 环境安装

### 2.1 安装 Homebrew

```bash
/bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"
```

### 2.2 安装 Node.js 20+

**方式一：通过 nvm（推荐）**

```bash
# 安装 nvm
curl -o- https://raw.githubusercontent.com/nvm-sh/nvm/v0.40.1/install.sh | bash

# 重新加载 shell 配置
source ~/.zshrc

# 安装 Node.js 20
nvm install 20
nvm use 20
nvm alias default 20

# 验证
node --version   # 应输出 v20.x.x
```

**方式二：通过 Homebrew**

```bash
brew install node@20
echo 'export PATH="/opt/homebrew/opt/node@20/bin:$PATH"' >> ~/.zshrc
source ~/.zshrc
```

### 2.3 安装 Yarn Classic

```bash
npm install -g yarn

# 验证（确保 < 2.0）
yarn --version   # 应输出 1.22.x
```

### 2.4 安装 Xcode Command Line Tools

```bash
xcode-select --install
```

如果已安装会提示 "already installed"，可忽略。

### 2.5 安装 Python 3（node-gyp 需要）

macOS 通常已自带。验证：

```bash
python3 --version   # 应输出 3.x
```

如未安装：

```bash
brew install python
```

### 2.6 配置 npm/yarn 镜像（国内用户推荐）

```bash
yarn config set registry https://registry.npmmirror.com
npm config set registry https://registry.npmmirror.com

# Electron 镜像（加速下载）
yarn config set electron_mirror https://npmmirror.com/mirrors/electron/
```

---

## 3. 克隆与安装

### 3.1 克隆仓库

```bash
git clone <你的仓库地址> nuix
cd nuix/ide-mvp/theia-base-ide/zho-ide-mvp
```

> **重要**: 后续所有 `yarn` 命令都必须在 `zho-ide-mvp/` 目录下执行，不要在父目录 `theia-base-ide/` 下执行，否则会找不到脚本。

### 3.2 安装依赖

```bash
# 确认你在 zho-ide-mvp 目录下
pwd
# 应输出: .../theia-base-ide/zho-ide-mvp

# 安装依赖
yarn install
```

> **耗时预估**: 首次安装约 5-15 分钟（取决于网络）。Yarn workspace 会自动处理所有子包（packages/*、applications/*、theia-extensions/*）的依赖。

> **常见问题**: 如果遇到 `node-gyp` 编译错误，确保 Xcode Command Line Tools 和 Python 3 已正确安装。

### 3.3 下载 Theia 插件

```bash
yarn download:plugins
```

> 此步骤下载 VSCode 兼容插件（builtin-extension-pack、java-pack 等）到 `plugins/` 目录。

---

## 4. 构建

### 4.1 开发模式构建（推荐日常开发）

```bash
# 构建所有扩展 + 应用（开发模式，带 source map）
yarn build:dev
```

或者分步构建：

```bash
# 1. 先构建 ZHO 自定义扩展包
yarn build:extensions

# 2. 再构建应用（browser 或 electron）
yarn build:applications:dev
```

### 4.2 生产模式构建

```bash
# 构建优化版本（无 source map，代码压缩）
yarn build
```

### 4.3 单独构建某个包（开发调试时）

```bash
# 例如只构建 zho-core
cd packages/zho-core
yarn build

# 或者在根目录用 lerna
npx lerna run --scope=zho-core build
```

---

## 5. 启动

### 5.1 浏览器模式启动

```bash
# 终端 1: 启动 IDE (浏览器版)
yarn browser start

# 然后在浏览器访问: http://localhost:3000
```

### 5.2 Electron 桌面模式启动

```bash
# 终端 1: 启动 IDE (桌面版)
yarn electron start
```

带调试日志启动：

```bash
yarn electron start:debug
```

### 5.3 启动 Zenoh Router（可选，通信功能需要）

```bash
# 终端 2: 启动 Zenoh 路由
zenohd -c zenoh-config.json5
```

如果未安装 zenohd：

```bash
# 方式一: Homebrew
brew install eclipse-zenoh/homebrew-zenoh/zenoh

# 方式二: Cargo (需要 Rust)
cargo install zenoh --features transport_tcp,transport_udp
```

### 5.4 启动 Ollama（可选，AI 功能需要）

```bash
# 终端 3: 启动 Ollama
ollama serve

# 拉取推荐模型
ollama pull qwen2.5:7b
```

如果未安装 Ollama：

```bash
brew install ollama
```

---

## 6. 一键启动脚本

将以下脚本保存为 `start-dev.sh` 并赋予执行权限：

```bash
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
        echo -e "  ${GREEN}✓${NC} $1 ($($1 --version 2>&1 | head -1))"
        return 0
    else
        echo -e "  ${RED}✗${NC} $1 未安装"
        return 1
    fi
}

check_command node || { echo "请先安装 Node.js >= 20"; exit 1; }
check_command yarn || { echo "请先安装 Yarn Classic"; exit 1; }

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
    echo -e "  ${YELLOW}执行 yarn build:dev...${NC}"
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
    echo -e "  ${GREEN}✓${NC} plugins/ 已存在"
fi

# ---------- 启动可选服务 ----------
echo -e "\n${YELLOW}[5/6] 启动可选服务...${NC}"

# 函数: 后台启动服务
start_background() {
    local name="$1"
    local cmd="$2"
    local logfile="/tmp/zho-${name}.log"

    # 检查是否已在运行
    if pgrep -f "$3" > /dev/null 2>&1; then
        echo -e "  ${GREEN}✓${NC} $name 已在运行"
        return 0
    fi

    echo -e "  ${BLUE}→${NC} 启动 $name (日志: $logfile)"
    eval "$cmd" > "$logfile" 2>&1 &
    sleep 2

    if pgrep -f "$3" > /dev/null 2>&1; then
        echo -e "  ${GREEN}✓${NC} $name 启动成功 (PID: $!)"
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
        echo -e "  ${GREEN}打开浏览器访问: http://localhost:3000${NC}"
        yarn browser start
        ;;
    electron)
        echo -e "  ${BLUE}→${NC} 启动 Electron 桌面版 IDE..."
        yarn electron start
        ;;
    *)
        echo -e "  ${RED}未知模式: $MODE${NC}"
        echo -e "  用法: $0 [browser|electron]"
        exit 1
        ;;
esac
```

使用方法：

```bash
# 赋予执行权限
chmod +x start-dev.sh

# 启动 Electron 桌面版（默认）
./start-dev.sh

# 启动浏览器版
./start-dev.sh browser
```

---

## 7. 开发工作流

### 7.1 Watch 模式（热编译）

在一个终端启动 watch，修改源码后自动重新编译：

```bash
yarn watch
```

修改 TypeScript 后，浏览器版刷新页面即可；Electron 版需要 `Ctrl+Shift+P` → `Reload Window`。

### 7.2 单独构建某个包

```bash
# 例: 修改了 zho-task-panel 后单独编译
cd packages/zho-task-panel
yarn build

# 然后在 IDE 中 Reload Window
```

### 7.3 清理重建

```bash
# 清理所有构建产物
yarn clean

# 重新安装 + 构建
yarn install
yarn build:dev
```

---

## 8. 验证功能

启动后，在 IDE 中通过 `Ctrl+Shift+P`（或 `Cmd+Shift+P`）打开命令面板：

| 面板 | 命令 | 验证点 |
|------|------|--------|
| 节点监控 | `Node Monitor` | 显示节点列表（需 Zenoh） |
| 日志聚合 | `Log Aggregator` | 显示日志流 |
| 任务中心 | `Task Center` | 输入 "帮助" 有 AI 响应（需 Ollama） |
| UE5 视图 | `Toggle UE5 Viewport` | 显示连接按钮（需 UE5 运行） |
| AI 配置 | `Toggle AI Configuration` | 显示 Ollama/Coze 配置选项 |
| HarmonyOS | `Toggle HarmonyOS` | 显示编译按钮 |

---

## 9. 可选：启动外部节点模拟器

### 9.1 UAV 模拟器（TypeScript）

```bash
cd external-nodes/device-simulator
npm install
npx ts-node src/index.ts uav-001 ws://localhost:10000
```

### 9.2 C# 分析节点（需要 .NET）

```bash
cd external-nodes/csharp-node
dotnet run
```

---

## 10. 打包分发

### 10.1 Electron 打包（macOS .dmg）

```bash
yarn electron package
# 输出在 applications/electron/dist/
```

### 10.2 Docker 浏览器版

```bash
docker build -t zho-ide-browser -f browser.Dockerfile .
docker run -p 3000:3000 zho-ide-browser
```

---

## 11. 常见问题

### Q1: `yarn install` 时 node-gyp 编译失败

```
gyp ERR! ...
```

**解决**:
```bash
# 确保 Xcode CLT 已安装
xcode-select --install

# 如果是 Apple Silicon 且使用 nvm
arch -arm64 yarn install

# 指定 Python 路径
yarn config set python /usr/bin/python3
```

### Q2: Electron 启动白屏

**原因**: 构建产物缺失或未完成。

**解决**:
```bash
yarn build:dev
yarn electron start
```

### Q3: `theia-patch` postinstall 失败

**原因**: 网络问题或 Theia CLI 版本不匹配。

**解决**:
```bash
# 清理后重装
rm -rf node_modules
yarn cache clean
yarn install
```

### Q4: Zenoh 连接失败 ("Could not connect to Zenoh router")

**原因**: zenohd 未启动或端口被占用。

**解决**:
```bash
# 检查 zenohd 是否运行
pgrep zenohd

# 检查端口
lsof -i :7447
lsof -i :10000

# 重新启动
zenohd -c zenoh-config.json5
```

### Q5: Ollama "connection refused"

**解决**:
```bash
# 确保 Ollama 在运行
ollama serve

# 检查模型是否已下载
ollama list

# 如果列表为空
ollama pull qwen2.5:7b
```

### Q6: Apple Silicon 上 native module 兼容问题

```bash
# 强制重新编译 native modules
yarn electron rebuild
```

---

## 12. 项目结构速查

```
zho-ide-mvp/
├── applications/
│   ├── browser/          # 浏览器版入口 (yarn browser start)
│   └── electron/         # 桌面版入口 (yarn electron start)
├── packages/             # ZHO 自定义功能包
│   ├── zho-core/         # 核心通信 (Zenoh + WebSocket + Protobuf)
│   ├── zho-ai/           # AI 服务 (Ollama + Coze + IntentResolver)
│   ├── zho-node-panel/   # 节点监控面板 (前端)
│   ├── zho-log-panel/    # 日志聚合面板 (前端)
│   ├── zho-task-panel/   # 任务中心面板 (前端+后端)
│   ├── zho-ue-panel/     # UE5 视图面板 (前端)
│   ├── zho-harmonyos/    # HarmonyOS 集成
│   └── zho-cli/          # CLI 工具
├── theia-extensions/     # Theia 原生扩展 (product/launcher/updater)
├── external-nodes/       # 外部模拟节点
├── ue5-client/           # UE5 C++ 客户端源码
├── proto/                # Protobuf 定义
├── configs/              # 配置文件
├── scripts/              # 构建/验证脚本
├── zenoh-config.json5    # Zenoh 路由配置
├── lerna.json            # Lerna monorepo 配置
└── package.json          # 根 package.json (workspace 定义)
```

---

*文档版本: 1.0*
*适用系统: macOS 12+ (Intel / Apple Silicon)*
*Theia 版本: 1.67.0*
*最后更新: 2026-02-09*
