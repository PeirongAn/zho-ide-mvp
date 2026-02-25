# Windows 11 启动指南 - ZHO 启智平台 (Theia IDE)

> 本文档详细介绍在 **Windows 11** 系统上从零搭建并启动 ZHO 启智平台的完整步骤。

---

## 目录

- [1. 环境要求](#1-环境要求)
- [2. 安装前置依赖](#2-安装前置依赖)
- [3. 安装项目依赖](#3-安装项目依赖)
- [4. 构建项目](#4-构建项目)
- [5. 启动项目](#5-启动项目)
- [6. 可选服务](#6-可选服务)
- [7. 功能验证](#7-功能验证)
- [8. 常见问题](#8-常见问题)

---

## 1. 环境要求

| 工具 | 版本要求 | 说明 |
|------|----------|------|
| **Node.js** | >= 20 | 推荐使用 LTS 版本 (v20.x 或 v22.x) |
| **Yarn** | >= 1.7.0 且 < 2 | 仅支持 Yarn Classic (v1.x) |
| **Python** | >= 3.6 (推荐 3.12) | node-gyp 编译原生模块所需 |
| **Visual Studio Build Tools** | 2022 或更高版本 | C/C++ 原生模块编译所需 |
| **Git** | 最新版 | 版本管理 |
| **Zenoh Router** | 可选 | 实时通信功能所需 |

---

## 2. 安装前置依赖

### 2.1 安装 Node.js

从 [Node.js 官网](https://nodejs.org/) 下载并安装 **LTS 版本** (>= 20)。

安装完成后验证：

```powershell
node --version
# 输出示例: v20.x.x

npm --version
# 输出示例: 10.x.x
```

### 2.2 安装 Yarn Classic

```powershell
npm install -g yarn@1
```

验证版本（必须为 1.x）：

```powershell
yarn --version
# 输出示例: 1.22.x
```

### 2.3 安装 Python 3

`node-gyp` 编译原生模块时需要 Python 3 (>= 3.6)。

```powershell
winget install Python.Python.3.12
```

安装完成后 **重新打开 PowerShell**，验证：

```powershell
python --version
# 输出示例: Python 3.12.x
```

> 如果 `python` 命令找不到，可手动将 Python 安装路径添加到系统 PATH，或通过以下命令指定：
> ```powershell
> npm config set python "C:\Users\<你的用户名>\AppData\Local\Programs\Python\Python312\python.exe"
> ```

### 2.4 安装 Windows 构建工具

Theia 项目包含原生 Node.js 模块（通过 `node-gyp` 编译），需要 C/C++ 编译环境。

> **注意**：`windows-build-tools` 已废弃，请勿使用 `npm install -g windows-build-tools`，该包会尝试下载过时的 Python 2.7 并导致失败。

**方法一：使用 winget 安装 Build Tools（推荐未安装 VS 的用户）**

以 **管理员身份** 打开 PowerShell，执行：

```powershell
winget install Microsoft.VisualStudio.2022.BuildTools --override "--wait --passive --add Microsoft.VisualStudio.Workload.VCTools --includeRecommended"
```

此命令会自动安装 MSVC 编译器、Windows SDK 等所有必要组件。

**方法二：使用已安装的 Visual Studio（2022/2026 等均可）**

如果已安装 Visual Studio，只需确保包含 C++ 组件：

1. 打开 **Visual Studio Installer**
2. 点击已安装版本旁的 **"修改"**
3. 勾选 **"使用 C++ 的桌面开发"** 工作负载
4. 点击安装/修改

**方法三：手动下载 Build Tools**

1. 下载 [Visual Studio Build Tools](https://visualstudio.microsoft.com/zh-hans/visual-cpp-build-tools/)
2. 运行安装程序，勾选 **"使用 C++ 的桌面开发"** 工作负载

安装完成后，如果 `node-gyp` 未能自动检测到 VS 版本，可通过环境变量手动指定：

```powershell
# 设置 VS 版本（node-gyp 目前支持 2015/2017/2019/2022）
$env:GYP_MSVS_VERSION = "2022"
yarn install
```

> **备选方案**：如果仍然检测不到编译器，可以在 **"x64 Native Tools Command Prompt"** 中运行 `yarn install`。  
> 该终端可在开始菜单搜索 "Native Tools" 找到，它会自动配置好 C++ 编译器的环境变量。

> **VS 2026 / Insiders 版本兼容性说明**：  
> `node-gyp` 目前仅支持 VS 2019 和 VS 2022。如果你安装的是 VS 2026 或 Insiders 版本，`node-gyp` 可能无法识别。  
> 解决方法：额外安装 **VS 2022 Build Tools**（可与现有 VS 共存），`node-gyp` 会自动选择它能识别的版本。  
> 部分原生模块（如 `@vscode/windows-ca-certs`）是 **可选依赖**，编译失败不影响项目运行，可安全忽略。

### 2.5 安装 Git

从 [Git 官网](https://git-scm.com/download/win) 下载安装。

```powershell
git --version
# 输出示例: git version 2.x.x
```

---

## 3. 安装项目依赖

> **重要**：以下第 3~5 节的所有命令都需要在 `zho-ide-mvp` 子目录下执行，而不是根目录 `theia-base-ide`。

### 3.1 进入项目目录

```powershell
cd d:\codes\nuix\ide\nuix\ide-mvp\theia-base-ide\zho-ide-mvp
```

### 3.2 （可选）设置国内镜像加速

如果网络访问 npm 仓库较慢，可配置镜像：

```powershell
yarn config set registry https://registry.npmmirror.com
```

### 3.3 安装依赖

```powershell
yarn install
```

> **注意**：首次安装可能耗时较长（10-30 分钟），因为需要下载大量 Theia 依赖并编译原生模块。如遇 `node-gyp` 报错，请确认第 2.3 步中的构建工具已正确安装。

### 3.4 下载 IDE 插件

```powershell
yarn download:plugins
```

该命令会下载 `package.json` 中 `theiaPlugins` 配置的 VS Code 插件：
- `eclipse-theia.builtin-extension-pack`
- `vscjava.vscode-java-pack`
- `vscjava.vscode-java-dependency`

---

## 4. 构建项目

### 4.1 完整构建（推荐首次使用）

```powershell
yarn build
```

该命令按顺序执行：
1. `build:packages` — 编译所有 `zho-*` 功能模块（zho-core, zho-node-panel, zho-log-panel 等）
2. `build:extensions` — 编译 Theia 扩展
3. `build:applications` — 以生产模式构建 Electron 和 Browser 应用

### 4.2 开发模式构建（日常开发）

```powershell
yarn build:dev
```

与完整构建类似，但应用以 **development** 模式构建，速度更快。

### 4.3 仅构建功能模块

如果只修改了 `packages/` 下的模块：

```powershell
yarn build:packages
```

---

## 5. 启动项目

### 5.1 Electron 桌面版（推荐）

```powershell
yarn electron start
```

启动后会打开一个名为 **"启智平台"** 的桌面窗口，界面类似 VS Code。

**Debug 模式启动**（输出更详细日志）：

```powershell
yarn electron start:debug
```

### 5.2 Browser 浏览器版

```powershell
yarn browser start
```

启动后在浏览器访问 `http://localhost:3000`。

### 5.3 开发模式（实时监听变更）

在开发过程中，可使用 watch 模式自动重新编译：

```powershell
yarn watch
```

---

## 6. 可选服务

### 6.1 启动 Zenoh Router

Zenoh 是项目的核心通信组件。如需使用节点监控、日志聚合等功能，需先启动 Zenoh Router。

**安装 Zenoh**：从 [Zenoh 官网](https://zenoh.io/docs/getting-started/installation/) 下载适用于 Windows 的 `zenohd`。

**启动 Router**：

```powershell
# 在项目根目录下
cd d:\codes\nuix\ide\nuix\ide-mvp\theia-base-ide\zho-ide-mvp
zenohd -c zenoh-config.json5
```

Zenoh 配置说明：
- **TCP 监听端口**: `7447`
- **WebSocket 端口**: `10000`（zenoh-ts 客户端通过此端口连接）

### 6.2 启动 UAV 设备模拟器

```powershell
cd d:\codes\nuix\ide\nuix\ide-mvp\theia-base-ide\zho-ide-mvp\external-nodes\device-simulator
node lib/index.js uav-001 ws://localhost:10000
```

---

## 7. 功能验证

IDE 启动后，使用 `Ctrl+Shift+P` 打开命令面板，输入对应命令验证各功能面板：

| 面板 | 命令面板搜索 | 预期结果 |
|------|-------------|----------|
| 节点监控 | `Node Monitor` | 显示节点列表和状态 |
| 日志聚合 | `Log Aggregator` | 显示多节点日志流 |
| 任务中心 | `Task Center` | 输入 `帮助` 有 AI 响应 |
| UE5 视图 | `Toggle UE5` | 显示 Pixel Streaming 连接按钮 |
| AI 配置 | `Toggle AI Configuration` | 显示 Ollama/Coze 配置选项 |
| HarmonyOS | `Toggle HarmonyOS` | 显示鸿蒙编译按钮 |

---

## 8. 常见问题

### Q1: `yarn install` 时 `node-gyp` 编译失败

**现象**：报错包含 `gyp ERR!`、`MSBuild` 或 `cl.exe` 相关错误。

**解决方案**：
1. 确认已安装 Visual Studio Build Tools 且勾选了 C++ 工作负载
2. 以管理员身份运行 PowerShell 后重试
3. 清理缓存后重装：

```powershell
# 清理 node-gyp 缓存
rd /s /q "$env:LOCALAPPDATA\node-gyp"

# 删除 node_modules 重新安装
rd /s /q node_modules
yarn install
```

### Q2: `yarn install` 网络超时

**解决方案**：

```powershell
# 设置国内镜像
yarn config set registry https://registry.npmmirror.com

# 设置 Electron 下载镜像
$env:ELECTRON_MIRROR = "https://npmmirror.com/mirrors/electron/"

# 重新安装
yarn install
```

### Q3: Electron 启动后白屏或闪退

**解决方案**：
1. 确认构建步骤已完成且无报错
2. 尝试清理后重新构建：

```powershell
yarn clean
yarn install
yarn build
yarn electron start
```

### Q4: 端口冲突

- Browser 版默认端口 `3000`，如被占用可指定端口：

```powershell
yarn browser start --port=3001
```

- Zenoh WebSocket 端口 `10000`，可在 `zenoh-config.json5` 中修改。

### Q5: PowerShell 脚本执行策略限制

**现象**：运行命令时提示 "无法加载文件，因为在此系统上禁止运行脚本"。

**解决方案**：以管理员身份打开 PowerShell，执行：

```powershell
Set-ExecutionPolicy -ExecutionPolicy RemoteSigned -Scope CurrentUser
```

### Q6: 内存不足导致构建失败

Theia 项目构建时内存消耗较大，如遇 `JavaScript heap out of memory`：

```powershell
$env:NODE_OPTIONS = "--max-old-space-size=8192"
yarn build
```

---

## 快速启动速查

完整流程一览（假设所有前置工具已安装）：

```powershell
# 1. 进入项目目录
cd d:\codes\nuix\ide\nuix\ide-mvp\theia-base-ide\zho-ide-mvp

# 2. 安装依赖
yarn install

# 3. 下载插件
yarn download:plugins

# 4. 构建项目
yarn build

# 5. 启动 Electron 桌面版
yarn electron start
```

---

*文档版本: 1.0*  
*适用系统: Windows 11*  
*最后更新: 2026-02-12*
