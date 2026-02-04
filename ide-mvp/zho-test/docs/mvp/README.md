# ZHO MVP 开发计划

> MVP 目标：构建 IDE 雏形，验证整体架构可行性  
> **状态：✅ MVP 已完成**

---

## 📋 Sprint 概览

| Sprint | 名称 | 时长 | 状态 | 文档 |
|--------|------|------|------|------|
| Sprint 1-2 | 基础框架 + 核心面板 | 2 周 | ✅ 已完成 | [sprint-1.md](./sprint-1.md) |
| Sprint 3 | 能力节点 | 1 周 | ✅ 已完成 | [sprint-3.md](./sprint-3.md) |
| Sprint 4 | UE5 集成 | 1 周 | ✅ 已完成 | [sprint-4.md](./sprint-4.md) |
| Sprint 5 | AI + 联调 | 1 周 | ✅ 已完成 | [sprint-5.md](./sprint-5.md) |
| Sprint 6 | UE5 深度集成 | 1 周 | ✅ 已完成 | [sprint-6.md](./sprint-6.md) |
| Sprint 7 | Coze AI Agent | 1 周 | ✅ 已完成 | [sprint-7.md](./sprint-7.md) |
| Sprint 8 | HarmonyOS 集成 | 1 周 | ✅ 已完成 | [sprint-8.md](./sprint-8.md) |
| Sprint 9 | 架构升级: Connector | 1 周 | ✅ 已完成 | [sprint-9.md](./sprint-9.md) |
| Sprint 10 | 架构升级: Scheduler | 1 周 | 🔄 进行中 | [sprint-10.md](./sprint-10.md) |

---

## 📚 文档导航

| 文档 | 说明 |
|------|------|
| [**DEMO.md**](./DEMO.md) | 🎯 **演示指南** - 功能验证流程 |
| [architecture-mvp.md](./architecture-mvp.md) | 系统架构图 |
| [protocol.md](./protocol.md) | 通信协议设计 |
| [acceptance.md](./acceptance.md) | 验收标准 |
| [ue-integration.md](./ue-integration.md) | UE5 集成方案 |
| [coze-integration.md](./coze-integration.md) | Coze AI 集成方案 |
| [deveco-integration.md](./deveco-integration.md) | DevEco/HarmonyOS 集成方案 |

---

## 🎯 快速开始

### 1. 启动服务

```powershell
# 终端 1: Zenoh Router
zenohd -c d:\codes\zho-test\zho-ide-mvp\zenoh-config.json5

# 终端 2: IDE
cd d:\codes\zho-test\zho-ide-mvp
yarn electron start

# 终端 3: UAV 模拟器 (可选)
cd external-nodes/device-simulator
node lib/index.js uav-001 ws://localhost:10000
```

### 2. 验证功能

| 面板 | 打开方式 | 验证点 |
|------|----------|--------|
| 节点监控 | `Ctrl+Shift+P` → `Node Monitor` | 显示节点列表 |
| 日志聚合 | `Ctrl+Shift+P` → `Log Aggregator` | 显示日志流 |
| 任务中心 | `Ctrl+Shift+P` → `Task Center` | 输入 `帮助` 有响应 |
| UE5 视图 | `Ctrl+Shift+P` → `Toggle UE5` | 显示连接按钮 |
| AI 配置 | `Ctrl+Shift+P` → `Toggle AI Configuration` | 显示配置选项 |
| HarmonyOS | `Ctrl+Shift+P` → `Toggle HarmonyOS` | 显示编译按钮 |

详细演示流程请参考 **[DEMO.md](./DEMO.md)**

---

## 🏗️ 系统架构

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

## 📁 项目目录结构

```
zho-ide-mvp/
├── applications/
│   ├── browser/                  # 浏览器版本
│   └── electron/                 # 桌面版本
├── packages/
│   ├── zho-core/                 # 核心通信模块
│   ├── zho-node-panel/           # 节点监控面板
│   ├── zho-log-panel/            # 日志聚合面板
│   ├── zho-task-panel/           # 任务中心面板
│   ├── zho-ue-panel/             # UE5 视图面板
│   ├── zho-ai/                   # AI 服务模块
│   ├── zho-harmonyos/            # HarmonyOS 集成
│   └── zho-cli/                  # CLI 执行器
├── external-nodes/
│   ├── device-simulator/         # UAV 模拟器
│   └── csharp-node/              # C# 分析节点
├── ue5-client/                   # UE5 客户端
├── configs/                      # 配置文件
├── scripts/                      # 启动脚本
└── docs/                         # 文档
```

---

## 🔧 技术栈

| 层级 | 技术 | 说明 |
|------|------|------|
| 前端框架 | Theia + React | VS Code 风格 IDE |
| 桌面运行 | Electron | 跨平台桌面应用 |
| 后端运行 | Node.js | 服务端逻辑 |
| 通信协议 | Zenoh + WebSocket | 节点通信 |
| AI 服务 | Ollama / Local Rules | 意图解析 |
| 3D 可视化 | UE5 + Pixel Streaming | 实时 3D 视图 |
| HarmonyOS | hvigorw/ohpm/hdc | CLI 工具链 |

---

## ✅ MVP 功能清单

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

*文档版本: 2.0*  
*最后更新: 2026-02-03*  
*状态: ✅ MVP 已完成*
