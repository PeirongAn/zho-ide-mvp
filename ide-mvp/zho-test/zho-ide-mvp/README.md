# Zho IDE MVP

基于 Eclipse Theia 的自定义 IDE，集成 Zenoh 通信和节点管理功能。

## 🎯 项目概述

Zho IDE 是一个用于管理分布式节点（如 UE5、Python 节点等）的集成开发环境，通过 Zenoh 进行通信，提供节点管理、任务执行和日志监控功能。

## 📦 项目结构

```
zho-ide-mvp/
├── applications/          # Theia 应用
│   ├── electron/         # Electron 桌面应用
│   └── browser/          # 浏览器版本
├── theia-extensions/     # Theia 原始扩展
│   ├── launcher/
│   ├── product/
│   └── updater/
├── packages/             # 自定义包（新增）
│   ├── zho-core/        # ✅ Zenoh 通信核心
│   ├── zho-node-panel/  # 🔲 节点管理面板
│   ├── zho-task-panel/  # 🔲 任务管理面板
│   ├── zho-log-panel/   # 🔲 日志面板
│   └── zho-cli/         # 🔲 CLI 工具
├── proto/               # ✅ Protobuf 消息定义
├── scripts/             # ✅ 构建和验证脚本
└── docs/                # 📚 文档
    └── mvp/
        ├── README.md
        └── sprint-1.md  # Sprint 1 详细计划
```

## 🚀 快速开始

### 前提条件

- Node.js >= 20
- Yarn 1.x
- Python (用于编译原生模块)
- Git

### 安装依赖

```powershell
# 克隆项目（如果还没有）
# git clone <repository-url>

cd zho-ide-mvp

# 配置网络（如果需要）
# 方案 1: 代理
git config --global http.proxy http://127.0.0.1:7890

# 方案 2: 国内镜像
yarn config set registry https://registry.npmmirror.com

# 安装依赖
yarn
```

### 构建项目

```powershell
# 开发模式构建
yarn build:dev

# 或完整构建
yarn build
```

### 启动 IDE

```powershell
# Electron 版本
yarn electron start

# 或浏览器版本
yarn browser start
```

## 📚 核心功能

### ✅ 已实现（Sprint 1）

#### 1. Zenoh 通信核心 (zho-core)

```typescript
import { ZenohClient } from 'zho-core/zenoh';

const client = new ZenohClient();
await client.connect('ws://localhost:10000');

// 发布消息
await client.publish('zho/topic', data);

// 订阅消息
await client.subscribe('zho/**', (data) => {
  console.log('Received:', data);
});
```

#### 2. 节点注册服务

```typescript
import { NodeRegistry } from 'zho-core/registry';

const registry = new NodeRegistry();
registry.start();

// 注册节点
registry.register({
  nodeId: 'ue5-node-1',
  nodeType: 'UE5',
  capabilities: ['render', 'physics']
});

// 监听事件
registry.onNodeOnline(event => {
  console.log('Node online:', event.node.nodeId);
});
```

#### 3. WebSocket 服务（端口 8081）

```typescript
import { ZhoWebSocketServer } from 'zho-core/websocket';

const server = new ZhoWebSocketServer();
server.start(8081);

// 广播消息
server.broadcast({
  type: 'notification',
  data: { message: 'Hello from IDE!' }
});

// 监听客户端消息
server.onMessage(({ client, message }) => {
  console.log(`From ${client.id}:`, message);
});
```

#### 4. Protobuf 消息定义

支持的消息类型：
- `Heartbeat` - 节点心跳
- `NodeStatus` - 节点状态
- `RegisterRequest/Response` - 节点注册
- `TaskInfo/Execute` - 任务管理
- `LogMessage` - 日志消息

### 🔲 计划中（Sprint 2+）

- 节点管理面板（可视化界面）
- 任务管理面板
- 日志面板
- UE5 集成示例

## 🧪 验证和测试

### 运行验证脚本

```powershell
.\scripts\verify.ps1
```

预期输出：
```
[OK] Node.js v22.20.0
[OK] Yarn 1.22.22
[OK] 所有包结构 (5/5)
[OK] 所有 TypeScript 配置 (5/5)
[OK] 所有核心源文件 (5/5)
[OK] Protobuf 定义
[OK] Theia Electron 应用
```

### WebSocket 客户端测试

```javascript
// test-client.js
const WebSocket = require('ws');
const ws = new WebSocket('ws://localhost:8081');

ws.on('open', () => {
  console.log('Connected');
  ws.send(JSON.stringify({ type: 'get_nodes' }));
});

ws.on('message', (data) => {
  console.log('Received:', JSON.parse(data));
});
```

运行测试：
```powershell
node test-client.js
```

## 📖 文档

- [MVP 计划](docs/mvp/README.md) - 整体规划
- [Sprint 1 详情](docs/mvp/sprint-1.md) - 基础框架实施
- [状态报告](SPRINT1_STATUS.md) - 当前进度
- [下一步](NEXT_STEPS.md) - 待办事项

### API 文档

- [zho-core 包](packages/zho-core/README.md)
- [Protobuf 定义](proto/README.md)

## 🛠️ 开发

### 包管理

```powershell
# 为特定包添加依赖
yarn workspace zho-core add <package>

# 为所有包添加依赖
yarn add -W <package>

# 构建单个包
yarn workspace zho-core build

# 监听模式
yarn workspace zho-core watch
```

### 生成 Protobuf 类型

```powershell
cd proto
.\generate.ps1
```

### 清理构建

```powershell
yarn clean
```

## ⚙️ 配置

### Zenoh 连接

默认连接到 `ws://localhost:10000`，可在代码中修改：

```typescript
await client.connect('ws://your-zenoh-router:10000');
```

### WebSocket 端口

默认使用 8081 端口，可在代码中修改：

```typescript
server.start(8888); // 使用其他端口
```

### 心跳超时

默认 10 秒，可配置：

```typescript
const registry = new NodeRegistry(5000); // 5秒超时
```

## 🐛 故障排查

### 依赖安装失败

```
Error: Failed to connect to github.com
```

**解决方案：**
1. 配置 Git/npm 代理
2. 使用国内镜像
3. 参考 [NEXT_STEPS.md](NEXT_STEPS.md)

### 构建失败

```
Cannot find module '@eclipse-zenoh/zenoh-ts'
```

**解决方案：** 先运行 `yarn` 安装依赖

### 端口占用

```
Error: listen EADDRINUSE :::8081
```

**解决方案：**
```powershell
# 查找并结束占用进程
netstat -ano | findstr :8081
taskkill /PID <PID> /F
```

## 📊 技术栈

- **框架**: Eclipse Theia 1.67.0
- **语言**: TypeScript 4.5+
- **通信**: Zenoh (zenoh-ts)
- **序列化**: Protocol Buffers
- **WebSocket**: ws
- **依赖注入**: Inversify
- **构建**: Lerna + Yarn Workspaces

## 🔗 相关链接

- [Eclipse Theia](https://theia-ide.org/)
- [Zenoh](https://zenoh.io/)
- [Protocol Buffers](https://protobuf.dev/)

## 📝 许可证

MIT

## 👥 贡献

Sprint 1 开发完成时间：2026-01-30

---

**当前状态：** Sprint 1 代码完成 ✅，待依赖安装后进行功能验证 ⚠️

查看详细状态：[SPRINT1_STATUS.md](SPRINT1_STATUS.md)
