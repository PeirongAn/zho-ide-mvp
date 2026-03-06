# Zho IDE 框架设计文档

> 版本：1.67.100 | 基于 Eclipse Theia 1.67.0 | 日期：2026-02-26

---

## 一、项目概览

Zho IDE（启智平台）是一个基于 Eclipse Theia 的分布式人机物协同 IDE，通过 **Zenoh** 实现低延迟分布式通信，集成 UE5 数字孪生视口、AI 任务规划、工作流编排与绩效评估等能力。支持 **Browser** 和 **Electron** 两种运行形态。

### 技术栈

| 层级 | 技术 |
|------|------|
| IDE 框架 | Eclipse Theia 1.67.0 |
| 前端 UI | React 18.2 + React Flow（工作流可视化） |
| 分布式通信 | Eclipse Zenoh（zenoh-ts） |
| 序列化协议 | Protocol Buffers (protobufjs) |
| 前后端桥接 | WebSocket (ws) + Theia RPC |
| AI 引擎 | Ollama（本地）/ Coze（云端） |
| 数字孪生 | UE5 Pixel Streaming (WebRTC) |
| 可视化 | Recharts |
| 构建工具 | Lerna 4 + Yarn Workspaces + Webpack |
| 语言 | TypeScript (ES2017 target) |

---

## 二、整体架构

```
┌─────────────────────────────────────────────────────────────────────┐
│                        Applications                                 │
│   ┌─────────────────────┐     ┌──────────────────────────┐         │
│   │   Browser App       │     │   Electron App (启智平台)  │         │
│   └─────────────────────┘     └──────────────────────────┘         │
├─────────────────────────────────────────────────────────────────────┤
│                     Theia Extensions                                │
│   ┌──────────┐  ┌──────────────┐  ┌──────────────────┐            │
│   │ Product  │  │   Launcher   │  │     Updater      │            │
│   └──────────┘  └──────────────┘  └──────────────────┘            │
├─────────────────────────────────────────────────────────────────────┤
│                      UI 面板层 (Packages)                           │
│  ┌──────────┐ ┌──────────┐ ┌──────────┐ ┌──────────────────────┐  │
│  │left-     │ │zho-ue-   │ │right-    │ │ zho-task-panel       │  │
│  │metadata  │ │panel     │ │workflow  │ │ zho-ai (config)      │  │
│  ├──────────┤ │(主区域)   │ ├──────────┤ │ zho-harmonyos        │  │
│  │zho-node- │ │          │ │          │ └──────────────────────┘  │
│  │panel     │ │          │ │          │                            │
│  └──────────┘ └──────────┘ └──────────┘                            │
│  ┌────────────────────────────────────────────────────────────┐    │
│  │ bottom-norm │ zho-log-panel │ zho-performance-panel        │    │
│  └────────────────────────────────────────────────────────────┘    │
├─────────────────────────────────────────────────────────────────────┤
│                      服务层 (Backend)                               │
│  ┌─────────────────────────────────────────────────────────────┐   │
│  │                      zho-ai (backend)                       │   │
│  │  IntentResolver → PlanSynthesizer → PlanExecutor            │   │
│  │  TaskDecomposer / ConstraintSolver / ShadowProposer         │   │
│  │  ConversationManager / WorkflowEngine / OllamaService       │   │
│  └─────────────────────────────────────────────────────────────┘   │
│  ┌─────────────────────────────────────────────────────────────┐   │
│  │                      zho-core (backend)                     │   │
│  │  ZenohClient │ WebSocketServer │ ProtoHelper                │   │
│  │  NodeRegistry │ CentralRegistry │ ConnectorManager          │   │
│  │  TaskScheduler │ TaskQueue │ ConflictDetector               │   │
│  │  ContextIndexer │ PlanExecutor │ FeedbackMonitor            │   │
│  │  WorkflowRegistry │ WorkflowRouter │ AutomationTracker      │   │
│  │  TaskContextManager │ ApprovalDecisionEngine                │   │
│  │  PathPlanningService │ DashboardConfigGenerator             │   │
│  └─────────────────────────────────────────────────────────────┘   │
├─────────────────────────────────────────────────────────────────────┤
│                     外部系统连接                                     │
│  ┌──────────┐ ┌──────────┐ ┌──────────┐ ┌───────────────────┐    │
│  │  Zenoh   │ │  UE5     │ │  Ollama  │ │  Coze / DevEco    │    │
│  │  Router  │ │  Engine  │ │  LLM     │ │  外部服务           │    │
│  └──────────┘ └──────────┘ └──────────┘ └───────────────────┘    │
└─────────────────────────────────────────────────────────────────────┘
```

---

## 三、Monorepo 工作空间结构

```
zho-ide-mvp/
├── applications/
│   ├── browser/          # Browser 版应用
│   └── electron/         # Electron 版应用（启智平台）
├── packages/             # 核心功能包（12 个）
│   ├── zho-core/         # 通信与调度核心
│   ├── zho-node-panel/   # 人机物描述面板
│   ├── zho-ai/           # AI 服务模块
│   ├── zho-task-panel/   # 任务中心面板
│   ├── zho-ue-panel/     # UE5 视口面板
│   ├── zho-log-panel/    # 聚合日志面板
│   ├── zho-performance-panel/  # 绩效评估面板
│   ├── zho-harmonyos/    # HarmonyOS 集成
│   ├── zho-cli/          # CLI 工具
│   ├── right-workflow/   # 工作流编排面板
│   ├── left-metadata/    # 元数据面板
│   └── bottom-norm/      # 绩效指标面板
├── theia-extensions/     # Theia 平台扩展
│   ├── product/          # 产品品牌
│   ├── launcher/         # 桌面启动器
│   └── updater/          # 应用更新器
├── external-nodes/       # 外部节点实现
│   ├── device-simulator/ # 设备模拟器（TypeScript/Zenoh）
│   └── csharp-node/      # C# 节点（WebSocket）
├── ue5-client/           # UE5 Pixel Streaming
├── configs/              # 全局配置
├── scripts/              # 构建/部署脚本
├── proto/                # Protobuf 定义
└── plugins/              # Theia 插件
```

---

## 四、模块详解

### 4.1 zho-core — 通信与调度核心

**角色**：整个系统的基础设施层，所有其他模块直接或间接依赖此模块。

| 子模块 | 职责 |
|--------|------|
| `zenoh/ZenohClient` | Zenoh 客户端封装，提供 pub/sub/query |
| `websocket/ZhoWebSocketServer` | WebSocket 服务器，桥接前端与 Zenoh |
| `proto/ProtoHelper` | Protobuf 编解码辅助 |
| `registry/NodeRegistry` | 节点（人/机/物）注册与心跳管理 |
| `registry/CentralRegistry` | 中央资源注册表（connector/device/service/model/scene） |
| `connector/*` | 外部系统连接器（UE5, DevEco, Ollama），策略模式 |
| `scheduler/TaskScheduler` | 任务调度器，支持 FIFO/优先级/轮询/负载均衡 |
| `scheduler/ConflictDetector` | 资源冲突检测 |
| `context/ContextIndexer` | 实体上下文索引（位置/状态/约束快照） |
| `executor/PlanExecutor` | 计划执行引擎 |
| `executor/FeedbackMonitor` | 执行反馈监控 |
| `executor/DeviationDetector` | 偏差检测（实际 vs 预期） |
| `executor/ReplanTrigger` | 偏差超限时触发重规划 |
| `node/WorkflowRegistry` | 工作流注册表 |
| `node/WorkflowRouter` | 工作流路由 |
| `node/AutomationTracker` | 自动化等级追踪（人工→半自动→全自动毕业机制） |
| `node/TaskContextManager` | 任务上下文全生命周期管理 |
| `node/ApprovalDecisionEngine` | 审批决策引擎 |
| `node/PathPlanningService` | 路径规划服务 |
| `node/DashboardConfigGenerator` | 绩效仪表盘配置生成 |
| `node/TaskHistoryStore` | 任务历史持久化（~/.zho-ide/task-history.json） |
| `node/TaskSimilarityMatcher` | 任务相似度匹配（复用历史决策） |

**Theia 注册**：后端模块（`BackendApplicationContribution`），RPC 路径 `/services/zho-core`

---

### 4.2 zho-ai — AI 服务模块

**角色**：提供自然语言意图理解、任务规划、计划推演与执行的 AI 能力。

| 子模块 | 职责 |
|--------|------|
| `IntentResolver` | 自然语言意图解析 |
| `PlanModeOrchestrator` | Plan 模式编排器（意图→规划→审批→执行→反馈闭环） |
| `PlanSynthesizer` | 计划合成器 |
| `TaskDecomposer` | 任务分解（复杂任务→原子动作） |
| `ConstraintSolver` | 约束求解 |
| `ShadowProposer` | 影子推演（模拟执行验证计划可行性） |
| `ConversationManager` | 对话管理器 |
| `WorkflowEngine` | Coze 工作流引擎 |
| `OllamaService` | 本地 LLM 服务（Ollama） |
| `CozeWorkflowClient` | Coze 云端工作流调用 |
| `LocalIntentParser` | 本地意图解析器（正则匹配） |

**前端**：AI 配置界面（右侧面板）
**后端**：通过 `PlanService` RPC 向 `zho-task-panel` 提供服务

**AI Pipeline**：
```
用户输入 → IntentResolver → TaskDecomposer → ConstraintSolver
    → PlanSynthesizer → ShadowProposer(推演)
    → 审批决策 → PlanExecutor → FeedbackMonitor → DeviationDetector
    → (偏差过大) → ReplanTrigger → 重新规划
```

---

### 4.3 zho-node-panel — 人机物描述面板

**角色**：核心 UI 服务提供者，管理实体展示和事件分发。

| 组件 | 职责 |
|------|------|
| `NodePanelWidget` | 主面板（左侧） |
| `NodePanelService` | 核心事件服务（WebSocket 连接 → 事件分发） |
| `SwimLaneView` | 泳道时间线视图（实体活动时间线） |
| `TaskInputBar` | 任务输入栏（路径规划 / 自然语言输入） |
| `MinimapWidget` | 小地图辅助视图 |
| `EntityCard` | 实体卡片组件 |
| `HistoryStore` | 前端历史记录 |

**关键地位**：`NodePanelService` 是前端事件中枢，`right-workflow` 和 `zho-performance-panel` 均通过它获取实时事件流。

---

### 4.4 right-workflow — 工作流编排面板

**角色**：可视化工作流设计与运行监控。

| 模式 | 功能 |
|------|------|
| 设计模式 | 基于 React Flow 的可视化工作流编辑器，支持拖拽节点（Start/End/LLM/Code/Condition/Question）、连线、属性编辑、发布到 Coze |
| 运行模式 | 实时展示工作流执行状态、节点高亮、审批决策界面 |

**节点类型**：StartNode, EndNode, LLMNode, CodeNode, ConditionNode, QuestionNode

---

### 4.5 zho-task-panel — 任务中心面板

**角色**：AI 助手交互界面 + 计划审批。

| 组件 | 职责 |
|------|------|
| `TaskPanelWidget` | AI 聊天界面 + 任务队列 |
| `PlanReviewPanel` | 计划审批面板（展示计划步骤，支持 approve/reject/modify） |
| `AIController` (后端) | AI 控制器 |
| `TaskDispatcher` (后端) | 任务分派 |
| `DecisionGate` (后端) | 决策门控 |
| `CozeService` (后端) | Coze 服务调用 |

---

### 4.6 zho-ue-panel — UE5 视口面板

**角色**：嵌入 UE5 Pixel Streaming 数字孪生视口。

| 组件 | 职责 |
|------|------|
| `UEViewportWidget` | iframe 嵌入 UE5 Pixel Streaming（WebRTC） |
| `UERemoteControl` | UE5 远程控制服务 |
| `SpatialInputService` | 空间打点事件监听（用户在 3D 场景中的交互） |

**位置**：主区域（main），启动时自动打开

---

### 4.7 zho-log-panel — 聚合日志面板

**角色**：聚合所有节点的日志信息。

| 组件 | 职责 |
|------|------|
| `LogPanelWidget` | 日志显示（底部面板） |
| `LogAggregator` | 日志聚合器（单例），支持按节点 ID / 级别过滤 |

---

### 4.8 zho-performance-panel — 绩效评估面板

**角色**：任务执行绩效可视化仪表盘。

**可视化组件**（9 种）：
- `ProgressRing` — 进度环
- `Countdown` — 倒计时
- `StepTracker` — 步骤追踪
- `BarChartCard` — 柱状图
- `LineChartCard` — 折线图
- `PieChartCard` — 饼图
- `GaugeChart` — 仪表盘
- `HeatMap` — 热力图
- `StatCard` — 统计卡片

仪表盘配置由 AI（`DashboardConfigGenerator`）根据任务类型动态生成。

---

### 4.9 其他模块

| 模块 | 职责 |
|------|------|
| `left-metadata` | 左侧元数据面板，iframe 嵌入外部服务（localhost:81） |
| `bottom-norm` | 底部绩效指标面板，iframe 嵌入外部服务（localhost:81） |
| `zho-harmonyos` | HarmonyOS 集成：hvigor 构建、ohpm 包管理、hdc 设备连接 |
| `zho-cli` | CLI 工具包：命令解析、执行器、.NET 集成 |

---

## 五、模块依赖关系

```
                          ┌─────────────┐
                          │   zho-core  │  ← 基础层
                          └──────┬──────┘
                 ┌───────────────┼───────────────┐
                 │               │               │
          ┌──────▼──────┐ ┌─────▼──────┐ ┌──────▼──────┐
          │ zho-node-   │ │  zho-ai    │ │ zho-log-    │
          │ panel       │ │            │ │ panel       │  ← 中间层
          └──────┬──────┘ └─────┬──────┘ └─────────────┘
      ┌──────────┼──────────┐   │
      │          │          │   │
┌─────▼────┐┌───▼────┐┌────▼───▼──┐
│right-    ││zho-    ││zho-task- │
│workflow  ││perf-   ││panel     │                       ← 应用层
│          ││panel   ││          │
└──────────┘└────────┘└──────────┘

独立模块（仅依赖 zho-core 或无依赖）：
  zho-ue-panel, zho-harmonyos, left-metadata, bottom-norm, zho-cli
```

### 依赖矩阵

| 模块 | 依赖 |
|------|------|
| `zho-core` | — (基础层) |
| `zho-node-panel` | zho-core |
| `zho-ai` | zho-core |
| `zho-log-panel` | zho-core |
| `zho-ue-panel` | zho-core |
| `zho-task-panel` | zho-core, zho-ai |
| `right-workflow` | zho-core, zho-node-panel |
| `zho-performance-panel` | zho-core, zho-node-panel |
| `left-metadata` | zho-core |
| `bottom-norm` | zho-core |
| `zho-harmonyos` | — (独立) |
| `zho-cli` | — (独立工具) |

---

## 六、通信协议

### 6.1 Zenoh 主题体系

系统使用 Zenoh 作为分布式消息总线，主题命名遵循层级结构：

```
zho/
├── heartbeat/{nodeId}              # 节点心跳（每 3s）
├── register/{nodeId}               # 节点注册
├── node/{nodeId}/register          # 节点注册（UAV 格式）
├── log/{nodeId}                    # 节点日志
├── entity/
│   ├── registry                    # 实体注册（ZEP 协议）
│   ├── {entityId}/state            # 实体状态
│   ├── {entityId}/event            # 实体事件
│   ├── {entityId}/control/path     # 路径控制命令
│   └── {entityId}/control/teleport # 传送控制命令
├── device/
│   ├── {deviceId}/cmd              # 设备命令（向后兼容）
│   ├── {deviceId}/state            # 设备状态
│   ├── {deviceId}/telemetry        # 遥测数据
│   └── {deviceId}/feedback         # 设备反馈
├── plan/
│   ├── {planId}/shadow             # 影子推演请求
│   ├── {planId}/shadow/result      # 推演结果
│   ├── {planId}/execution          # 计划执行状态
│   ├── {planId}/feedback           # 执行反馈
│   └── {planId}/replan             # 重规划请求
├── camera/focus                    # 相机聚焦命令
├── input/spatial/point             # 空间打点事件
├── scene/navmesh                   # 导航网格数据
└── actor/registry/sync             # Actor 同步（向后兼容）
```

### 6.2 WebSocket 协议

WebSocket 服务运行在 `ws://localhost:8081`，作为前端与 Zenoh 之间的桥接层。

#### 客户端 → 服务器

| 消息类型 | 用途 | 数据字段 |
|----------|------|----------|
| `ping` | 心跳 | — |
| `register` | UE5 客户端注册 | clientType |
| `get_nodes` | 获取节点列表 | — |
| `get_entities` | 获取实体列表 | — |
| `get_navmesh` | 获取导航网格 | — |
| `focus_entity` | 聚焦实体 | entityId |
| `spatial_point` | 空间打点 | source, x, y, z, targetEntity, targetEntityType |
| `plan_path` | 路径规划请求 | entityId, startPos, endPos |
| `execute_path` | 执行路径 | entityId, waypoints, speed, mode |
| `execute_teleport` | 传送实体 | entityId, position |
| `get_workflows` | 获取工作流列表 | — |
| `run_workflow` | 运行工作流 | workflowId, input |
| `workflow_decision` | 工作流审批决策 | executionId, decision(approve/reject) |

#### 服务器 → 客户端

| 消息类型 | 用途 |
|----------|------|
| `welcome` | 连接确认 |
| `pong` | 心跳响应 |
| `node_list` / `node_registered` / `node_online` / `node_offline` | 节点生命周期 |
| `entity_list` / `entity_register` / `entity_unregister` / `entity_update` / `entity_event` | 实体生命周期 |
| `navmesh` | 导航网格数据 |
| `log` | 日志推送 |
| `path_plan_result` / `execute_path_result` | 路径规划结果 |
| `workflow_list` / `workflow_status` / `workflow_node` | 工作流状态 |
| `workflow_interrupt` | 工作流中断（需审批） |
| `workflow_complete` | 工作流完成 |
| `workflow_automation_event` | 自动化等级事件 |
| `task_context_event` | 任务上下文事件 |

### 6.3 Protobuf 消息定义

定义于 `proto/schema.proto`，包含以下消息族：

#### 基础消息
```protobuf
message Heartbeat { string node_id; int64 timestamp; }
message NodeStatus { string node_id; string node_type; bool online; repeated string capabilities; }
message LogMessage { string node_id; string level; string message; int64 timestamp; string source; }
```

#### Plan Mode 消息（核心协议）
```protobuf
message MissionGoal      // 意图解析输出：动作类型、目标实体、位置、参数、置信度
message EntityContext     // 实体上下文快照：位姿、电量、状态、速度、能力、约束
message AtomicAction      // 原子动作：序号、类型、目标实体、参数、预期时长
message ProposedPlan      // 提议计划：步骤列表、约束、推演结果、状态
message PlanDecision      // 审批决策：approve/reject/modify + 修改参数
message ActionSignal      // 执行信号：计划ID、步骤序号、动作类型、参数
message FeedbackReport    // 执行反馈：实际/预期位姿、偏差值、状态
message ReplanRequest     // 重规划请求：原因、失败步骤、触发反馈
```

#### 任务状态机
```
PENDING → RUNNING → SUCCESS
                  → FAILED
         → CANCELLED
```

### 6.4 Theia RPC 协议

| 服务路径 | 提供者 | 消费者 | 接口 |
|----------|--------|--------|------|
| `/services/zho-core` | zho-core | 所有前端模块 | `getNodes()`, `getStatus()` |
| `/services/plan` | zho-ai | zho-task-panel | `processInput()`, `submitDecision()` |
| `/services/harmonyos` | zho-harmonyos | harmonyos 前端 | `build()`, `listDevices()` |

---

## 七、核心数据流

### 7.1 实体注册与状态同步

```
外部设备/模拟器
    │
    ▼ (Zenoh: zho/node/{id}/register, zho/heartbeat/{id})
┌────────────────┐
│  ZenohClient   │
│  (zho-core)    │
└───────┬────────┘
        │ 注册到 NodeRegistry
        ▼
┌────────────────┐
│  WebSocket     │  ──────► 前端 NodePanelService
│  Server        │          (node_registered / entity_update)
└────────────────┘
        │
        ▼
   实体状态同步到各面板（SwimLane / Minimap / PerformancePanel）
```

### 7.2 AI 任务规划闭环

```
用户自然语言输入 (TaskInputBar / TaskPanel)
    │
    ▼ (RPC: processInput)
┌─────────────────────────────────────────────────┐
│  zho-ai Backend                                 │
│                                                 │
│  IntentResolver → TaskDecomposer                │
│       → ConstraintSolver → PlanSynthesizer      │
│       → ShadowProposer ──(Zenoh)──► UE5推演     │
│              ▲                                  │
│              │ 推演结果                          │
│              └──────────────────────             │
│       → ProposedPlan                            │
└───────────────────┬─────────────────────────────┘
                    │
                    ▼ (RPC callback)
        ┌───────────────────┐
        │  PlanReviewPanel  │  用户审批 approve/reject/modify
        └────────┬──────────┘
                 │
                 ▼ (RPC: submitDecision)
        ┌────────────────────┐
        │  PlanExecutor      │  执行原子动作
        │  (发送 Zenoh 命令)  │──► 设备/实体
        └────────┬───────────┘
                 │
                 ▼
        ┌────────────────────┐
        │  FeedbackMonitor   │  ◄── 执行反馈 (Zenoh)
        │  DeviationDetector │
        └────────┬───────────┘
                 │ 偏差超限
                 ▼
        ┌────────────────────┐
        │  ReplanTrigger     │  → 回到 PlanSynthesizer
        └────────────────────┘
```

### 7.3 工作流编排与执行

```
WorkflowDesigner (React Flow)
    │ 用户设计工作流
    ▼
WorkflowSchema → CozePublisher → Coze Studio
    │
    ▼ (run_workflow via WebSocket)
WorkflowRouter → 选择工作流
    │
    ▼
WorkflowEngine 执行
    │
    ├── workflow_node 事件 → RightWorkflowWidget（运行模式高亮）
    ├── workflow_interrupt → 审批决策界面
    └── workflow_complete → PerformancePanel 更新指标
```

### 7.4 UE5 数字孪生集成

```
┌──────────────┐     WebRTC (Pixel Streaming)     ┌──────────────┐
│  UE5 Engine  │ ◄──────────────────────────────► │ UEViewport   │
│              │                                   │ (iframe)     │
└──────┬───────┘                                   └──────────────┘
       │
       │ Zenoh
       ▼
┌──────────────┐
│ ZenohClient  │  空间打点 / 相机控制 / 路径可视化
│ (zho-core)   │
└──────────────┘
```

---

## 八、面板布局

```
┌────────────────────────────────────────────────────────────────────┐
│                          IDE 窗口                                  │
├──────────┬─────────────────────────────────┬──────────────────────┤
│          │                                 │                      │
│  LEFT    │           MAIN                  │       RIGHT          │
│          │                                 │                      │
│ ┌──────┐ │  ┌───────────────────────────┐  │ ┌────────────────┐  │
│ │人机物 │ │  │                           │  │ │  任务编排       │  │
│ │描述   │ │  │     UE5 数字孪生视口       │  │ │  (right-       │  │
│ │(node- │ │  │     (zho-ue-panel)        │  │ │   workflow)    │  │
│ │panel) │ │  │                           │  │ ├────────────────┤  │
│ ├──────┤ │  │                           │  │ │  任务中心       │  │
│ │人机物 │ │  │                           │  │ │  (task-panel)  │  │
│ │元数据 │ │  └───────────────────────────┘  │ ├────────────────┤  │
│ │(left- │ │                                 │ │  AI 配置       │  │
│ │meta)  │ │                                 │ │  HarmonyOS     │  │
│ └──────┘ │                                 │ └────────────────┘  │
├──────────┴─────────────────────────────────┴──────────────────────┤
│                          BOTTOM                                    │
│ ┌──────────────┐ ┌──────────────┐ ┌────────────────────────────┐ │
│ │ 绩效评估      │ │ 聚合日志      │ │ 绩效指标                    │ │
│ │ (performance) │ │ (log-panel)  │ │ (bottom-norm)              │ │
│ └──────────────┘ └──────────────┘ └────────────────────────────┘ │
└──────────────────────────────────────────────────────────────────┘
```

---

## 九、Connector 扩展体系

系统通过 **Connector 模式** 抽象外部系统连接：

```typescript
abstract class BaseConnector {
    abstract type: ConnectorType;
    abstract capabilities: Capability[];
    abstract connect(): Promise<void>;
    abstract disconnect(): Promise<void>;
    abstract execute(task: Task): Promise<TaskResult>;
    abstract healthCheck(): Promise<boolean>;
}
```

| Connector | 类型 | 能力 |
|-----------|------|------|
| `UE5Connector` | ue5 | 场景控制、实体管理、Pixel Streaming |
| `DevEcoConnector` | deveco | HarmonyOS 构建、设备部署 |
| `OllamaConnector` | ollama | 本地 LLM 推理 |

`ConnectorManager` 根据任务所需能力自动路由到合适的 Connector。

---

## 十、任务生命周期与状态机

### 任务阶段（TaskPhase）

```
created → planning → awaiting_approval → approved → executing → completed
                                       → rejected          → failed
```

### 自动化毕业机制（AutomationTracker）

```
Level 0: 全人工    ── 每次都需审批
Level 1: 人工确认  ── AI 建议 + 人工确认
Level 2: 半自动    ── 高置信度自动执行，低置信度审批
Level 3: 全自动    ── 自动执行，异常时通知

毕业条件：连续 N 次成功执行（阈值由 workflow-registry.json 配置）
```

---

## 十一、外部节点接入协议

### TypeScript 节点（通过 Zenoh）

```typescript
// 1. 连接 Zenoh Router
const session = await zenoh.open({ connect: { endpoints: ['ws/localhost:10000'] } });

// 2. 注册节点
session.put(`zho/node/${deviceId}/register`, JSON.stringify({
    nodeId: deviceId,
    nodeType: 'uav',
    capabilities: ['takeoff', 'land', 'move_to'],
    timestamp: Date.now()
}));

// 3. 发送心跳（每 3 秒）
setInterval(() => {
    session.put(`zho/heartbeat/${deviceId}`, JSON.stringify({
        nodeId: deviceId, timestamp: Date.now()
    }));
}, 3000);

// 4. 订阅命令
session.subscribe(`zho/device/${deviceId}/cmd`, (sample) => {
    const cmd = JSON.parse(sample.payload);
    // 处理命令...
});
```

### C# 节点（通过 WebSocket）

```csharp
// 1. 连接 WebSocket
var ws = new ClientWebSocket();
await ws.ConnectAsync(new Uri("ws://localhost:8081"), CancellationToken.None);

// 2. 注册
await SendAsync(ws, new { type = "register", data = new {
    nodeId = "csharp-node-01",
    nodeType = "code-analyzer",
    capabilities = new[] { "analyze", "compile" }
}});

// 3. 心跳（每 3 秒）
await SendAsync(ws, new { type = "ping" });

// 4. 接收消息
var result = await ws.ReceiveAsync(buffer, CancellationToken.None);
```

---

## 十二、配置体系

| 配置文件 | 用途 |
|----------|------|
| `configs/workflow-registry.json` | 工作流注册表：定义可用工作流、自动化等级、毕业阈值 |
| `configs/coze-config.json` | Coze 服务配置：API 地址、Token、工作流 ID |
| `configs/workflow-templates/perf-dashboard-config.json` | 绩效仪表盘 LLM 模板 |
| `configs/workflow-templates/approval-decision.json` | 审批决策 LLM 模板 |
| `configs/base.tsconfig.json` | TypeScript 基础配置 |
| `configs/base.eslintrc.json` | ESLint 基础配置 |
| `~/.zho-ide/task-history.json` | 任务历史持久化（运行时生成，最多 500 条） |

---

## 十三、构建与部署

### 构建流程

```
1. yarn install              # 安装依赖（Workspace hoisting）
2. yarn build:packages       # 编译所有 packages（zho-* / right-workflow / left-metadata / bottom-norm）
3. yarn build:extensions     # 编译 theia-extensions
4. yarn build:applications   # Webpack 打包应用（browser / electron）
```

### 增量编译（开发模式）

```powershell
# 快速重编译
./scripts/rebuild.ps1

# 编译后启动
./scripts/rebuild.ps1 -Start

# 仅更新样式
./scripts/rebuild.ps1 -CssOnly

# 监听模式
./scripts/rebuild.ps1 -Watch
```

### 外部服务启动

```powershell
# Coze Studio（Docker）
./scripts/start-coze.ps1

# UE5 Pixel Streaming
./scripts/start-pixel-streaming.ps1 -Mode Game
```

---

## 十四、设计原则总结

1. **分层解耦**：通信核心（zho-core）→ 服务层（zho-ai）→ UI 面板层，层间通过 RPC/事件解耦
2. **事件驱动**：基于 Theia `Emitter/Event` + Zenoh pub/sub 的响应式架构
3. **策略模式**：调度策略、审批策略、Connector 路由均可配置切换
4. **闭环控制**：规划 → 推演 → 审批 → 执行 → 反馈 → 偏差检测 → 重规划
5. **渐进自动化**：从人工到全自动的毕业机制，基于历史执行成功率
6. **多语言节点**：通过 Zenoh（TypeScript/Python/Rust）和 WebSocket（C#/任意语言）接入
7. **数字孪生**：UE5 Pixel Streaming 提供 3D 可视化，Zenoh 实现双向控制
