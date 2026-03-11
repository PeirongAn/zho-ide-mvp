# 人机协同任务分配 IDE — 新架构开发计划总览

> 基于《设计.md》v1.0-final 评估后制定的分阶段集成计划

---

## 一、系统定位

本 IDE 是一个面向**人机协同任务分配**场景的专用集成开发环境，构建于 Eclipse Theia 框架之上。它的核心能力是：

1. **感知**：实时接收仿真环境（UE5）中人员、机器人、障碍物等实体的状态
2. **规划**：通过 AI 智能体，基于实体能力和环境态势自动生成任务方案（行为树）
3. **执行**：驱动行为树运行，向机器下发精确控制指令，向人员推送态势化决策指示
4. **审批**：人类在关键决策点介入审批、修改、接管
5. **分析**：采集执行绩效，生成甘特图和瓶颈分析，形成优化闭环

---

## 二、IDE 面板布局与职责

```
┌─────────────────────────────────────────────────────────────────────────────┐
│  IDE 主界面                                                                  │
│                                                                              │
│  ┌────────────┐  ┌──────────────────────────┐  ┌────────────────────────┐  │
│  │ left-      │  │     center               │  │ right-workflow          │  │
│  │ metadata   │  │                           │  │                        │  │
│  │            │  │  zho-ue-panel             │  │ • 行为树可视化          │  │
│  │ 实体元数据  │  │  UE5 仿真视口             │  │   (ReactFlow)          │  │
│  │ Schema 浏览│  │                           │  │ • 节点编辑面板          │  │
│  │            │  │  zho-video-panel          │  │ • Directive 卡片       │  │
│  │            │  │  多路视频流               │  │ • 绩效甘特图           │  │
│  │            │  │                           │  │ • 瓶颈分析面板         │  │
│  └────────────┘  └──────────────────────────┘  └────────────────────────┘  │
│                                                                              │
│  ┌──────────────────────────────────────────────────────────────────────┐   │
│  │  bottom                                                              │   │
│  │                                                                      │   │
│  │  zho-task-panel     │  zho-node-panel      │  zho-log-panel          │   │
│  │  任务规划 / Agent    │  实体状态 / Minimap  │  Zenoh / LLM 日志       │   │
│  │  对话面板            │  FSM 状态 / 能力列表  │                         │   │
│  │                     │                      │  zho-performance-panel  │   │
│  │                     │                      │  绩效仪表盘              │   │
│  │                     │  zho-zenoh-debugger   │                         │   │
│  │                     │  Zenoh 协议调试       │                         │   │
│  └──────────────────────────────────────────────────────────────────────┘   │
└─────────────────────────────────────────────────────────────────────────────┘
```

| 面板 | Package | 用户场景 |
|------|---------|---------|
| **Task Panel** | `zho-task-panel` | 输入任务目标 → 触发 AI 规划 → 查看生成进度 → 审批方案 |
| **Node Panel** | `zho-node-panel` | 查看所有实体的实时状态、位置、能力 → Minimap 态势图 |
| **Workflow Panel** | `right-workflow` | 可视化行为树 → 编辑节点 → 观察执行高亮 → 人工决策 |
| **UE Panel** | `zho-ue-panel` | 嵌入 UE5 仿真视口，直观观察任务执行 |
| **Video Panel** | `zho-video-panel` | 机器人摄像头多路视频流实时监控 |
| **Log Panel** | `zho-log-panel` | 查看 Zenoh 消息、LLM 调用、指令流转日志 |
| **Performance Panel** | `zho-performance-panel` | 绩效仪表盘：成功率、耗时分布、人机效率对比 |
| **Metadata Panel** | `left-metadata` | 浏览实体 Schema 定义、能力注册信息 |
| **Zenoh Debugger** | `zho-zenoh-debugger` | Proto 驱动的 Zenoh 消息收发调试 |

---

## 三、系统全局拓扑

```
┌──────────────────────────────────────────────────────────────────────────┐
│                                                                           │
│                          Zenoh Network (统一通信总线)                       │
│                                                                           │
│    zho/entity/*/state    zho/bt/generate/*    zho/bt/execution/*         │
│    zho/device/*/callback zho/command/*         zho/directive/*            │
│    zho/device/*/telemetry zho/response/*       zho/bt/profiler/*         │
│                                                                           │
│  ┌─────────┐         ┌─────────────────┐         ┌────────────────────┐  │
│  │         │         │                 │         │                    │  │
│  │  UE5    │ publish │  HMTA Service   │subscribe│  Theia IDE         │  │
│  │  仿真   │────────→│  (Python)       │────────→│  Backend           │  │
│  │  环境   │←────────│                 │←────────│  (TypeScript)      │  │
│  │         │subscribe│  • LangGraph    │ publish │                    │  │
│  │  实体   │         │    (生成)       │         │  ┌──────────────┐  │  │
│  │  状态   │         │  • py_trees     │ WebSocket│ │ 前端面板      │  │  │
│  │  上报   │         │    (执行)       │─────────→│ │ (React)      │  │  │
│  │         │         │  • 指令体系     │←─────────│ │              │  │  │
│  │  控制   │         │  • FSM Manager  │ 人员回复 │ └──────────────┘  │  │
│  │  指令   │         │  • Task Profiler│         │                    │  │
│  │  接收   │         │                 │         │  • ContextIndexer  │  │
│  │         │         └─────────────────┘         │  • Schema Registry │  │
│  └─────────┘                                     │  • 本地持久化       │  │
│                                                   └────────────────────┘  │
│                                                                           │
└──────────────────────────────────────────────────────────────────────────┘
```

**三个角色的分工**：

| 角色 | 技术栈 | 职责 |
|------|--------|------|
| **UE5 仿真环境** | Unreal Engine + Zenoh Plugin | 实体状态上报、控制指令接收、物理仿真 |
| **HMTA Service** | Python (LangGraph + py_trees + python-statemachine) | 核心业务：方案生成 → 行为树执行 → 指令翻译 → 绩效分析 |
| **Theia IDE** | TypeScript (Theia + React + ReactFlow) | 人机界面：状态展示 → 方案可视化 → 人工决策 → 绩效查看 |

Zenoh 是贯穿三者的**统一通信骨干**，所有数据流通过 Zenoh topic 路由。

---

## 四、核心业务流程

```
用户在 Task Panel 输入任务目标
       │
       ▼
  ① 规划上下文组装 (Schema Registry + ContextIndexer → 实体/环境/任务元数据)
       │
       ▼
  ② 方案生成 (HMTA Service / LangGraph)
       Task Planner → BT Builder → Validator → Initializer
       │                    ↑         │
       │                    └── 修复 ──┘ (最多 3 轮)
       │
       ▼
  ③ 人工审批 (Workflow Panel / Directive 卡片)
       人类查看行为树 → 编辑节点 → 批准/修改/拒绝
       │
       ▼
  ④ 行为树执行 (HMTA Service / py_trees)
       10Hz tick → CommandAction → 指令体系 → Zenoh → UE5
       HumanGate → Directive → 前端 → 人员回复 → Zenoh → py_trees
       │
       ▼
  ⑤ 实时监控 (Workflow Panel 节点高亮 + Node Panel 状态 + Video Panel)
       │
       ▼
  ⑥ 绩效分析 (HMTA Service / Task Profiler)
       甘特图 + 瓶颈分析 + 绩效摘要 → Performance Panel
       │
       ▼
  ⑦ 闭环优化
       绩效摘要 → 贝叶斯可靠性更新 → 效用分数更新
       → 下一轮规划时 LLM 可看到历史绩效 → 方案持续改进
```

---

## 五、当前系统 vs 新设计

| 模块 | 当前系统 | 新设计 | 改动幅度 |
|------|---------|--------|---------|
| 实体 Schema | Protobuf (human/machine.proto) | Base + Extensions 多态 JSON Schema | **大改** |
| BT 生成 | 单次 Coze LLM 调用 | LangGraph 多 Agent 协作 (Python) | **大改** |
| BT 执行引擎 | bt-ticker.ts (手写 ~650 行) | py_trees 成熟框架 (Python) | **替换** |
| 通信 | WebSocket 直连 | Zenoh 统一通信层 | **中改** |
| Blackboard | bt-blackboard.ts | py_trees Blackboard (内置) | **替换** |
| FSM | 无 | python-statemachine (Robot/Human FSM) | **新建** |
| 指令体系 | WebSocket entity_control | 三层模型 L1→L2→L3 (Python) | **大改** |
| 分析侧 | bt-feedback-collector (简化) | TaskProfiler 甘特图/瓶颈/绩效 (Python) | **大改** |
| 基础设施 | 无 Registry | Schema + Capability Registry | **新建** |
| Theia 后端 | 核心业务逻辑 | 精简为 Zenoh↔WebSocket 桥接层 | **精简** |

---

## 六、开发计划文件索引

| 文件 | 内容 | 技术栈 | 优先级 |
|------|------|--------|--------|
| [01-infrastructure.md](./01-infrastructure.md) | Schema Registry + Capability Registry + Event Bus | TypeScript | P0 |
| [02-entity-schema.md](./02-entity-schema.md) | 实体 Schema 重构 + Proto 适配层 | TypeScript | P0 |
| [03-multi-agent-generation.md](./03-multi-agent-generation.md) | LangGraph 多 Agent 生成管线 + Zenoh 通信 | Python | P0 |
| [04-bt-engine-upgrade.md](./04-bt-engine-upgrade.md) | py_trees BT 执行引擎 + 自定义 Behaviour | Python | P0 |
| [05-command-system.md](./05-command-system.md) | 三层指令体系 (Abstract→Typed→Protocol) | Python | P0 |
| [06-fsm-manager.md](./06-fsm-manager.md) | python-statemachine FSM 管理器 | Python | P1 |
| [07-task-profiler.md](./07-task-profiler.md) | Task Profiler (甘特图/瓶颈/绩效/贝叶斯闭环) | Python | P1 |
| [08-frontend-integration.md](./08-frontend-integration.md) | 前端 UI 适配 + Zenoh→WebSocket 桥接 | TypeScript | P1 |

---

## 七、开发顺序

```
Phase 1 (Week 1-2): 基础设施 + Schema 重构
  ┌─────────────────────────────────────────────────────┐
  │ TypeScript 侧                                       │
  │ 01-infrastructure → 02-entity-schema                │
  │ 目标: 统一数据模型，Proto 实体注册自动填充 Registry   │
  └─────────────────────────────────────────────────────┘

Phase 2 (Week 2-5): HMTA Python 服务
  ┌─────────────────────────────────────────────────────┐
  │ Python 侧 (可并行)                                  │
  │ 03-generation ─┐                                    │
  │ 04-bt-engine  ─┼→ 合并为一个 Python 服务             │
  │ 05-command    ─┤                                    │
  │ 06-fsm        ─┘                                    │
  │ 目标: LangGraph 生成 + py_trees 执行 + 指令体系      │
  └─────────────────────────────────────────────────────┘

Phase 3 (Week 4-6): 分析 + 前端 + 联调
  ┌─────────────────────────────────────────────────────┐
  │ 07-task-profiler (Python)                           │
  │ 08-frontend-integration (TypeScript)                │
  │ 目标: 绩效可视化 + 前端全面适配 + 端到端联调          │
  └─────────────────────────────────────────────────────┘
```

---

## 八、集成策略

**渐进式替换**：
- 新 Python 服务与现有 Theia 模块并行运行，通过 Zenoh 松耦合
- 每个 Phase 完成后可独立测试
- 旧 TypeScript 模块（bt-ticker / bt-blackboard / capability-serializer 等）在新模块稳定后逐步废弃
- ContextIndexer / Zenoh 客户端 / WebSocket 通道等基础通信层保持不变

**不受影响的 IDE 组件**：
- `zho-ue-panel` — UE5 视口嵌入
- `zho-video-panel` — 视频流订阅
- `zho-zenoh-debugger` — Zenoh 调试工具
- `zho-cli` — 命令行工具
- `zho-harmonyos` — HarmonyOS 集成
- `left-metadata` — 元数据浏览

这些组件与 HMTA 核心业务解耦，新架构不会影响它们的正常工作。
