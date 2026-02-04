# ZHO - 零延迟异构编排系统

> **ZHO** - Zero-latency Heterogeneous Orchestration  
> 人机协同开发与指挥平台

---

## 项目简介

ZHO 是一个基于 Theia IDE 构建的**人机协同开发与指挥平台**，旨在统一调度多种开发工具和异构设备，实现智能任务编排与跨平台协同。

### 核心能力

- **统一调度**: 集成 C#、HarmonyOS、UE5 等多种开发工具
- **设备协同**: 接入 VR/AR、无人机、机器人等异构设备
- **智能编排**: 基于 AI 的任务分解与人机分配
- **实时通信**: 基于 Zenoh 的高性能 Pub/Sub 通信

---

## 系统架构

```
┌─────────────────────────────────────────────────────────────────┐
│                      Zho IDE (Theia + Electron)                  │
│  ┌────────────┐ ┌────────────┐ ┌────────────┐ ┌────────────┐   │
│  │ 节点监控    │ │ 日志聚合    │ │ 任务中心    │ │ UE5 视图   │   │
│  └────────────┘ └────────────┘ └────────────┘ └────────────┘   │
│  ┌────────────┐ ┌────────────┐                                  │
│  │ AI 配置    │ │ HarmonyOS  │                                  │
│  └────────────┘ └────────────┘                                  │
└─────────────────────────────────────────────────────────────────┘
              │                    │                    │
              ▼                    ▼                    ▼
        ┌──────────┐        ┌──────────┐        ┌──────────┐
        │  Zenoh   │        │  Pixel   │        │  DevEco  │
        │  :10000  │        │ Streaming│        │   CLI    │
        └────┬─────┘        └────┬─────┘        └────┬─────┘
             │                   │                   │
             ▼                   ▼                   ▼
        ┌──────────┐        ┌──────────┐        ┌──────────┐
        │ UAV/C#   │        │ UE5      │        │ HarmonyOS│
        │ 节点      │        │ Editor   │        │ 设备      │
        └──────────┘        └──────────┘        └──────────┘
```

---

## 技术栈

| 层级 | 技术 | 说明 |
|------|------|------|
| 前端框架 | Theia + React | VS Code 风格 IDE |
| 桌面运行 | Electron | 跨平台桌面应用 |
| 后端运行 | Node.js + TypeScript | 服务端逻辑 |
| 通信协议 | Zenoh + WebSocket | 高性能节点通信 |
| 序列化 | Protocol Buffers | 跨语言消息格式 |
| AI 服务 | Ollama / Coze | 意图解析与任务编排 |
| 3D 可视化 | UE5 + Pixel Streaming | 实时 3D 视图 |
| HarmonyOS | hvigorw/ohpm/hdc | 鸿蒙开发工具链 |

---

## 项目结构

```
zho-test/
├── zho-ide-mvp/                 # IDE 主项目
│   ├── applications/            # 应用入口
│   │   ├── browser/             # 浏览器版本
│   │   └── electron/            # 桌面版本
│   ├── packages/                # 功能模块
│   │   ├── zho-core/            # 核心通信模块
│   │   ├── zho-node-panel/      # 节点监控面板
│   │   ├── zho-log-panel/       # 日志聚合面板
│   │   ├── zho-task-panel/      # 任务中心面板
│   │   ├── zho-ue-panel/        # UE5 视图面板
│   │   ├── zho-ai/              # AI 服务模块
│   │   ├── zho-harmonyos/       # HarmonyOS 集成
│   │   └── zho-cli/             # CLI 执行器
│   ├── external-nodes/          # 外部节点
│   │   ├── device-simulator/    # UAV 模拟器
│   │   └── csharp-node/         # C# 分析节点
│   └── ue5-client/              # UE5 客户端
├── docs/                        # 项目文档
│   ├── architecture.md          # 架构设计
│   └── mvp/                     # MVP 开发文档
├── schema.proto                 # Protobuf 定义
├── master.ts                    # Zenoh 测试脚本
└── WORK_SUMMARY.md              # 开发工作总结
```

---

## 快速开始

### 环境要求

- Node.js >= 18
- Yarn >= 1.22
- Zenoh Router (可选)

### 安装依赖

```powershell
# 设置国内镜像（可选）
yarn config set registry https://registry.npmmirror.com

# 安装依赖
yarn install
```

### 启动服务

```powershell
# 终端 1: 启动 Zenoh Router (可选)
zenohd -c zenoh-config.json5

# 终端 2: 启动 IDE
cd zho-ide-mvp
yarn electron start

# 终端 3: 启动 UAV 模拟器 (可选)
cd external-nodes/device-simulator
node lib/index.js uav-001 ws://localhost:10000
```

### 验证功能

| 面板 | 打开方式 | 验证点 |
|------|----------|--------|
| 节点监控 | `Ctrl+Shift+P` → `Node Monitor` | 显示节点列表 |
| 日志聚合 | `Ctrl+Shift+P` → `Log Aggregator` | 显示日志流 |
| 任务中心 | `Ctrl+Shift+P` → `Task Center` | 输入 `帮助` 有响应 |
| UE5 视图 | `Ctrl+Shift+P` → `Toggle UE5` | 显示连接按钮 |
| AI 配置 | `Ctrl+Shift+P` → `Toggle AI Configuration` | 显示配置选项 |
| HarmonyOS | `Ctrl+Shift+P` → `Toggle HarmonyOS` | 显示编译按钮 |

---

## 功能清单

| 功能 | 描述 | 状态 |
|------|------|------|
| 节点注册 | 节点自动注册和发现 | ✅ |
| 心跳监控 | 节点健康状态监控 | ✅ |
| 日志聚合 | 多节点日志统一查看 | ✅ |
| AI 对话 | 自然语言任务控制 | ✅ |
| 意图识别 | 本地规则 + Ollama | ✅ |
| 工作流 | 多步骤任务编排 | ✅ |
| UE5 视图 | Pixel Streaming 集成 | ✅ |
| 场景控制 | 天气/时间/聚焦控制 | ✅ |
| HarmonyOS | CLI 工具链集成 | ✅ |
| UAV 模拟 | TypeScript 模拟器 | ✅ |
| C# 节点 | .NET 分析节点 | ✅ |

---

## 文档导航

| 文档 | 说明 |
|------|------|
| [docs/architecture.md](docs/architecture.md) | 系统架构设计 |
| [docs/mvp/README.md](docs/mvp/README.md) | MVP 开发计划 |
| [docs/mvp/DEMO.md](docs/mvp/DEMO.md) | 演示指南 |
| [docs/mvp/protocol.md](docs/mvp/protocol.md) | 通信协议设计 |
| [docs/mvp/ue-integration.md](docs/mvp/ue-integration.md) | UE5 集成方案 |
| [docs/mvp/coze-integration.md](docs/mvp/coze-integration.md) | Coze AI 集成方案 |
| [docs/mvp/deveco-integration.md](docs/mvp/deveco-integration.md) | HarmonyOS 集成方案 |

---

## 开发进度

```
Sprint 1-2 (基础框架)   ████████████████████ 100%
Sprint 3   (能力节点)   ████████████████████ 100%
Sprint 4   (UE5 集成)   ████████████████████ 100%
Sprint 5   (AI + 联调)  ████████████████████ 100%
Sprint 6   (UE5 深度)   ████████████████████ 100%
Sprint 7   (Coze Agent) ████████████████████ 100%
Sprint 8   (HarmonyOS)  ████████████████████ 100%
Sprint 9   (Connector)  ████████████████████ 100%
Sprint 10  (Scheduler)  ██████████░░░░░░░░░░  50%
```

---

## 依赖说明

### 核心依赖

- `@eclipse-zenoh/zenoh-ts` - Zenoh TypeScript 客户端
- `protobufjs` - Protocol Buffers 运行时

### 开发依赖

详见 `package.json` 和 `zho-ide-mvp/package.json`

---

## 许可证

本项目为内部开发项目。

---

*文档版本: 1.0*  
*最后更新: 2026-02-04*
