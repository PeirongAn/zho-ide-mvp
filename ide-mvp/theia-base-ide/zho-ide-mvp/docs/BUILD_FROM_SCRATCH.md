# Zho IDE - 从零开始构建指南

本文档假设你拿到一台全新的 Windows 机器，从安装 Node.js 开始，一步步把 Zho IDE 跑起来。

---

## 1. 安装基础工具

### 1.1 安装 Node.js (>= 20)

前往 https://nodejs.org 下载 LTS 版本（建议 v20 或 v22），安装时勾选"Add to PATH"。

安装完成后打开 PowerShell 验证：

```powershell
node -v    # 应输出 v20.x.x 或 v22.x.x
npm -v     # 应输出 10.x.x
```

### 1.2 安装 Yarn 1.x

Theia 要求 Yarn 1.x（不支持 2.x+）：

```powershell
npm install -g yarn@1
yarn -v    # 应输出 1.22.x
```

### 1.3 安装 Python (编译原生模块需要)

前往 https://www.python.org/downloads/ 下载 Python 3.x，安装时勾选"Add to PATH"。

```powershell
python --version    # 应输出 Python 3.x.x
```

### 1.4 安装 C++ 编译工具 (Windows)

Theia 部分依赖需要编译原生 C++ 模块。安装 Visual Studio Build Tools：

```powershell
# 方法一：通过 npm 自动安装（管理员权限运行 PowerShell）
npm install -g windows-build-tools

# 方法二：手动安装 Visual Studio Build Tools
# 前往 https://visualstudio.microsoft.com/visual-cpp-build-tools/
# 安装时选择"使用 C++ 的桌面开发"工作负载
```

配置 node-gyp 使用的 Python 和 VS 版本：

```powershell
npm config set python python3
npm config set msvs_version 2022
```

### 1.5 安装 Git

前往 https://git-scm.com/download/win 下载安装。

```powershell
git --version    # 应输出 git version 2.x.x
```

---

## 2. 获取代码

```powershell
git clone <项目仓库地址>
cd zho-ide-mvp
```

---

## 3. 配置网络（国内用户）

npm/yarn 默认源在国内较慢，建议配置镜像：

```powershell
# 配置 npm/yarn 国内镜像
yarn config set registry https://registry.npmmirror.com

# 配置 Electron 镜像（如果构建 Electron 版本）
$env:ELECTRON_MIRROR = "https://npmmirror.com/mirrors/electron/"

# 如果使用代理
git config --global http.proxy http://127.0.0.1:7890
git config --global https.proxy http://127.0.0.1:7890
npm config set proxy http://127.0.0.1:7890
```

---

## 4. 安装依赖

```powershell
# 在项目根目录
yarn
```

首次安装时间较长（5-20 分钟），会下载所有 Theia 核心包和项目依赖。如果中途失败，重新运行 `yarn` 即可，它会跳过已下载的包。

---

## 5. 生成 Protobuf 类型

```powershell
cd proto
.\generate.ps1
cd ..
```

该脚本会做两件事：
1. 从 `.proto` 文件生成 `schema.js` + `schema.d.ts`（给 zho-core 用）
2. 生成 `zenoh-debug-manifest.json`（给 Zenoh 调试面板用）

预期输出：

```
生成 Protobuf TypeScript 类型...
生成 JavaScript...
生成 TypeScript 类型...
✓ Protobuf 类型生成成功!

生成 Zenoh 调试节点清单...
[Manifest] Found 14 Zenoh-annotated messages
[Manifest] Written 14 nodes to ...zenoh-debug-manifest.json
✓ 调试节点清单生成成功!
```

---

## 6. 构建项目

### 6.1 构建自定义包

```powershell
yarn build:packages
```

这会编译所有 `zho-*`、`right-workflow`、`left-metadata`、`bottom-norm` 包。大约 30-60 秒。

### 6.2 构建应用（开发模式）

项目包含两种运行方式：浏览器版和 Electron 桌面版。`build:applications:dev` 会同时构建两者。

```powershell
yarn build:applications:dev
```

首次构建较慢（3-8 分钟），后续增量构建会快很多。此步骤会：
- 编译 Theia 扩展
- 运行 Webpack 打包前端资源
- 生成浏览器版和 Electron 桌面版应用

如需生产模式构建（更慢但体积更小）：

```powershell
yarn build:applications
```

或者用一条命令完成上面两步：

```powershell
yarn build:dev    # = build:packages + build:extensions + build:applications:dev
```

**注意：** 构建 Electron 版时，如果之前的 Electron IDE 进程仍在运行，可能会因为 `.node` 原生模块文件被锁定导致 `EBUSY` 错误。请先关闭所有 Electron IDE 窗口再构建。

---

## 7. 启动 IDE

### 7.1 启动 Zenoh Router（可选，Zenoh 功能需要）

Zenoh 调试面板和消息通信需要 zenohd 路由器。如果你只是想看 IDE 界面，可以跳过此步。

从 https://zenoh.io/docs/getting-started/installation/ 下载 zenohd，然后：

```powershell
zenohd --cfg "listen/endpoints: ['tcp/0.0.0.0:7447', 'ws/0.0.0.0:10000']"
```

zenohd 需要监听 WebSocket 端口 10000，IDE 后端会连接 `ws://localhost:10000`。

### 7.2 启动 IDE（二选一）

#### 方式 A：Electron 桌面版（推荐日常使用）

```powershell
yarn electron start
```

启动后会打开独立的桌面窗口（应用名"启智平台"）。桌面版功能完整，支持本地文件系统访问、原生菜单等。

#### 方式 B：浏览器版

```powershell
yarn browser start
```

启动后在浏览器打开 http://localhost:3000 即可看到 IDE。适合远程访问或不需要 Electron 的场景。

### 7.3 使用 Zenoh 调试面板

在 IDE 中（桌面版或浏览器版均可）按 `Ctrl+Shift+P` 打开命令面板，输入：

```
Toggle Zenoh Debugger
```

即可打开 Zenoh 调试面板。面板功能：
- 左侧列出所有 proto 定义的节点（按 proto 文件分组）
- 选中节点后可切换"订阅"/"发布"标签
- 订阅：实时查看 Zenoh 消息（JSON 格式展示解码后的 protobuf 数据）
- 发布：根据 proto schema 自动生成表单，支持一键填充示例数据
- 底部状态栏显示 Zenoh 连接状态、活跃订阅数和消息计数

---

## 8. 日常开发流程

### 修改自定义包后重新构建

```powershell
# 只编译自定义包（快，约 30 秒）
yarn build:packages

# 如果修改了包的前端/后端模块入口，需要重新构建应用
yarn build:applications:dev
```

### 修改了 .proto 文件后

```powershell
cd proto
.\generate.ps1
cd ..
yarn build:packages
```

### 单独构建某个包

```powershell
yarn workspace zho-zenoh-debugger build
yarn workspace zho-core build
```

### 清理后重新构建

```powershell
yarn clean
yarn
yarn build:dev
```

---

## 9. 项目结构速览

```
zho-ide-mvp/
├── applications/
│   ├── browser/           # 浏览器版 Theia 应用（入口）
│   └── electron/          # Electron 桌面版（可选）
├── packages/              # 自定义功能包
│   ├── zho-core/          # 核心：Zenoh 客户端、WebSocket、Protobuf
│   ├── zho-node-panel/    # 节点管理面板
│   ├── zho-zenoh-debugger/# Zenoh 调试面板（Proto 驱动）
│   ├── zho-task-panel/    # 任务面板
│   ├── zho-log-panel/     # 日志面板
│   ├── zho-performance-panel/ # 性能面板
│   └── ...                # 其他面板
├── proto/                 # Protobuf 消息定义
│   ├── schema.proto       # 入口 proto（import 所有 sub/）
│   ├── sub/               # 分模块 proto 文件
│   ├── generate.ps1       # 代码生成脚本
│   └── generate-debug-manifest.js # 调试清单生成
├── configs/               # 共享 tsconfig
├── scripts/               # 辅助脚本
└── package.json           # Monorepo 根配置（Yarn Workspaces + Lerna）
```

---

## 10. 常见问题

### Q: `yarn` 安装时报 node-gyp 编译错误

确认已安装 Visual Studio Build Tools 并配置了 `npm config set msvs_version 2022`。如果是 Python 找不到，运行 `npm config set python python3`。

### Q: 构建时报 `Cannot find module '@eclipse-zenoh/zenoh-ts'`

运行 `yarn` 重新安装依赖。该模块是 Zenoh 的 TypeScript SDK。

### Q: 浏览器打开 localhost:3000 白屏

检查 `yarn browser start` 的控制台输出是否有错误。如果是首次构建，确保已运行 `yarn build:applications:dev`。

### Q: Electron 构建报 `EBUSY: resource busy or locked`

Electron IDE 正在运行时，原生 `.node` 模块文件会被锁定。先关闭所有 Electron IDE 窗口，确认任务管理器中没有残留的 `electron.exe` 进程：

```powershell
taskkill /IM electron.exe /F 2>$null
yarn build:applications:dev
```

### Q: Zenoh 调试面板显示"Zenoh: 未连接"

需要先启动 zenohd 路由器（见 7.1）。IDE 本身的基础功能不依赖 Zenoh，仅调试面板和消息通信相关功能需要。

### Q: `generate.ps1` 执行报错 "无法加载文件"

PowerShell 可能限制了脚本执行策略：

```powershell
Set-ExecutionPolicy -Scope CurrentUser -ExecutionPolicy RemoteSigned
```

### Q: 端口 3000 或 8081 被占用

```powershell
# 查找占用端口的进程
netstat -ano | findstr :3000
# 杀掉对应 PID
taskkill /PID <PID> /F
```

---

## 11. 技术栈参考

| 组件 | 技术 | 版本 |
|------|------|------|
| IDE 框架 | Eclipse Theia | 1.67.0 |
| 语言 | TypeScript | 4.5+ |
| 通信中间件 | Zenoh (zenoh-ts) | - |
| 消息序列化 | Protocol Buffers (protobufjs) | - |
| 依赖注入 | Inversify | - |
| 包管理 | Yarn Workspaces + Lerna | Yarn 1.x |
| 前端 | React 18 | 18.2+ |
| 原生模块编译 | node-gyp | - |
