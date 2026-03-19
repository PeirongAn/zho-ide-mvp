# Zenoh 消息流全链路文档

> 最后更新: 2026-03-16
> 涵盖: UE5 ↔ IDE Backend ↔ HMTA Python ↔ Frontend 全链路
> 变更: 新增 3.8 生成管线逐步进度（HMTA → IDE → 前端 TaskPanel）

---

## 目录

1. [架构概览](#1-架构概览)
2. [Zenoh Topic 总表](#2-zenoh-topic-总表)
3. [核心数据流详解](#3-核心数据流详解)
   - 3.1 实体状态更新 (UE → 泳道/小地图)
   - 3.2 实体注册 (UE → 节点列表/泳道)
   - 3.3 行为树生成 (前端 → HMTA → 前端)
   - 3.4 人类指令流转 (HMTA → 操作员 → HMTA)
   - 3.5 机器人指令下发 (BT执行 → UE)
   - 3.6 BT 方案审批 (前端 → 后端 → HMTA)
   - 3.7 BT Tick 可视化 + 甘特图
   - 3.8 生成管线逐步进度 (HMTA → TaskPanel)
4. [IDE Backend 内部流转](#4-ide-backend-内部流转)
5. [Frontend 内部流转](#5-frontend-内部流转)
6. [WebSocket 消息类型总表](#6-websocket-消息类型总表)
7. [已知问题与待办](#7-已知问题与待办)

---

## 1. 架构概览

```
┌─────────┐     Zenoh Topics      ┌──────────────┐    WebSocket     ┌──────────────┐
│  UE5    │◄──────────────────────►│  IDE Backend │◄────────────────►│   Frontend   │
│(Unreal) │  entity/*/state       │ (Node.js)    │  entity_update   │  (Browser)   │
│         │  entity/registry      │              │  human_directive │              │
│         │  entity/*/event       │  ZhoCore     │  bt_tick_snapshot│ NodePanel    │
│         │  entity/*/action      │  ContextIdx  │  bt_plan_result  │ Minimap      │
│         │  entity/*/action_rslt │  NodeRegistry│  profiler_gantt  │ RightWorkflow│
│         │  scene/navmesh        │  PathPlanning│  ...             │ PerfPanel    │
└─────────┘                       └──────┬───────┘                  └──────────────┘
                                         │ Zenoh Topics
                                         ▼
                                  ┌──────────────┐
                                  │ HMTA Service │
                                  │  (Python)    │
                                  │              │
                                  │ py_trees     │
                                  │ LangGraph    │
                                  │ ZenohBridge  │
                                  └──────────────┘
```

---

## 2. Zenoh Topic 总表

### 2.1 UE5 → IDE / HMTA

| Topic | 数据格式 | 订阅者 | 说明 |
|-------|---------|--------|------|
| `zho/entity/registry` | JSON | ZhoCoreBackendService (L407), HMTA ZenohBridge (L99) | 实体注册/注销 |
| `zho/entity/*/state` | Protobuf/JSON | ContextIndexer (L136), HMTA BlackboardSync (L52) | 实体状态 (pose, state, battery) |
| `zho/entity/*/event` | JSON | ZhoCoreBackendService (L501) | 实体事件 (path_complete, waypoint_reached) |
| `zho/entity/*/control/action_result` | JSON | HMTA BlackboardSync (L53) | 动作完成 (nodeId, result) |
| `zho/scene/navmesh` | JSON | ZhoCoreBackendService (L352) | 导航网格 |
| `zho/device/*/callback` | JSON | HMTA DeviceAdapter (L23) | 设备回调 |
| `actor/registry/sync` | JSON | ZhoCoreBackendService (L532) | Actor ID 映射 |

### 2.2 IDE Backend → HMTA

| Topic | 发布位置 | 说明 |
|-------|---------|------|
| `zho/bt/generate/request` | ZhoCoreBackendService (L3356) | BT 生成请求 |
| `zho/bt/execute/start` | ZhoCoreBackendService (L3775) | 启动 BT 执行 |
| `zho/bt/execute/stop` | ZhoCoreBackendService (L3984) | 停止 BT 执行 |
| `zho/response/{directiveId}` | ZhoCoreBackendService (L1112) | 人类响应 |
| `zho/human/intervention` | ZhoCoreBackendService (L1153) | 操作员干预 |
| `zho/bt/edit` | ZhoCoreBackendService (L1165) | BT 编辑请求 |

### 2.3 HMTA → IDE Backend

| Topic | 发布位置 | 说明 |
|-------|---------|------|
| `zho/bt/generate/{task_id}/progress` | ZenohBridge (L50), 各管线节点 via `progress.publish_step()` | 逐步生成进度 (step/status/message/duration_ms/iteration), 详见 §3.8 |
| `zho/bt/generate/{task_id}/result` | ZenohBridge (L54) | 生成结果 (behavior_tree) |
| `zho/bt/generate/{task_id}/error` | ZenohBridge (L58) | 生成失败 |
| `zho/bt/execution/tick` | SnapshotPublisher (L59) | BT 节点状态快照 |
| `zho/bt/execution/status` | engine.py (L110+) | 执行总状态 |
| `zho/directive/{entity_id}` | CommandResolver (L70), HumanGate (L141) | 人类指令 |
| `zho/bt/profiler/gantt` | ProfilerPublisher (L171) | 甘特图数据 |
| `zho/bt/edit/ack` | EditHandler (L139) | 编辑确认 |
| `zho/human/intervention/ack` | InterventionHandler (L128) | 干预确认 |

### 2.4 IDE Backend / HMTA → UE5

| Topic | 发布者 | 说明 |
|-------|--------|------|
| `zho/entity/{id}/control/action` | HMTA CommandResolver (L67), ZhoCoreBackendService (L3939) | 机器人动作 |
| `zho/entity/{id}/control/path` | PathPlanningService (L231) | 路径指令 |
| `zho/entity/{id}/control/teleport` | ZhoCoreBackendService (L1542) | 传送 |
| `zho/camera/focus` | ZhoCoreBackendService (L983) | 相机聚焦 |
| `zho/input/spatial/point` | ZhoCoreBackendService (L1304) | 空间输入 |

### 2.5 其他订阅

| Topic | 订阅者 | 说明 |
|-------|--------|------|
| `zho/heartbeat/**` | ZhoCoreBackendService (L299) | 节点心跳 |
| `zho/register/**` | ZhoCoreBackendService (L324) | 旧式注册 |
| `zho/log/**` | ZhoCoreBackendService (L336) | 日志转发 |
| `zho/build/progress` | ZhoCoreBackendService (L725) | 构建进度 |
| `zho/build/result` | ZhoCoreBackendService (L735) | 构建结果 |
| `zho/runtime/status` | ZhoCoreBackendService (L745) | 运行时状态 |
| `zho/runtime/alert` | ZhoCoreBackendService (L755) | 运行时告警 |
| `zho/capability/snapshot` | ZhoCoreBackendService (L715) | 能力图快照 |
| `zho/workflow/register` | WorkflowCatalogService (L683) | 工作流注册 |
| `zho/workflow/unregister` | WorkflowCatalogService (L694) | 工作流注销 |
| `zho/agent/execution/*/event` | WorkflowCatalogService (L723) | Agent 执行事件 |
| `zho/agent/execution/*/complete` | WorkflowCatalogService (L730) | Agent 执行完成 |

---

## 3. 核心数据流详解

### 3.1 实体状态更新 (UE → 泳道/小地图)

```
UE5 publishes Protobuf to zho/entity/{id}/state
        │
        ▼
[ContextIndexer.handleZepEntityState] (context-indexer.ts L332)
        │ adaptor.parseEntityState(data, keyexpr)
        ▼
[ProtoEntityAdaptor.parseEntityState] (proto-entity-adaptor.ts L93)
        │ normalizeCategory("ENTITY_MACHINE") → "machine"
        │ mapLifecycleState("ELS_IDLE") → "IDLE"
        │ returns { entityId, partial: { entityType: "machine", state: "IDLE", pose, ... } }
        ▼
[ContextIndexer.updateSnapshot] (context-indexer.ts L209)
        │ merge partial into snapshot
        │ dataChanged = !existing || state/pose/name changed
        │ heartbeatDue = (now - lastBroadcast) >= 5000ms
        │ if (dataChanged || heartbeatDue):
        ▼
[onContextUpdateEmitter.fire] (context-indexer.ts L263)
        │ { entityId, snapshot, changeType: 'full'|'pose' }
        ▼
[ZhoCoreBackendService.onContextUpdate handler] (zho-core-backend-service.ts L567)
        │ resolveEntityId(event.entityId) — UAID→稳定ID映射
        │ if TERMINAL_STATE → set offline, broadcast node_offline, return
        │ if !nodeRegistry.getNode() → nodeRegistry.register(...)
        │ else → nodeRegistry.updateHeartbeat(...)
        ▼
[wsServer.broadcast] (zho-core-backend-service.ts L598)
        │ { type: 'entity_update', data: { ...snapshot, entityId, category, displayName } }
        ▼
[NodePanelService.handleBackendMessage] (node-panel-service.ts L437)
        │ case 'entity_update' → mergeEntityUpdate(message.data)
        ▼
[NodePanelService.mergeEntityUpdate] (node-panel-service.ts L918)
        │ rawType = entity.category || entity.entityType → "machine"
        │ resolvedCategory = toEntityCategory(rawType) → "machine"
        │ update/create node in this.nodes Map
        │ fireNodesChanged()
        ▼
[onNodesChangedEmitter.fire] → 多个 Widget 订阅:
        │
        ├─► [NodePanelWidget] (node-panel-widget.tsx L60)
        │     detectStateChanges(nodes) → 生成 SwimLaneEntry
        │     update() → SwimLaneView 渲染
        │
        └─► [MinimapWidget] (minimap-widget.tsx L52)
              update() → 更新实体位置显示
```

### 3.2 实体注册 (UE → 节点列表/泳道)

```
UE5 publishes JSON to zho/entity/registry
{ entity_id: "dog1", category: "ENTITY_MACHINE", display_name: "机器狗1", action: "REG_REGISTER", ... }
        │
        ▼
[ZhoCoreBackendService] (L407) subscribe 'zho/entity/registry'
        │ normalizeEntityCategory("ENTITY_MACHINE") → "machine"
        │ evictStaleByDisplayName(entityId, displayName) — 防重复
        ▼
[NodeRegistry.register] (node-registry.ts L84)
        │ { nodeId: "dog1", nodeType: "machine", displayName: "机器狗1", capabilities, owner, deviceType }
        │ fires onNodeRegisteredEmitter (新节点) 或 onNodeOnlineEmitter (重新上线)
        ▼
[ContextIndexer.updateSnapshot] (context-indexer.ts L209)
        │ 同步注册信息到 ContextIndexer snapshot
        ▼
[wsServer.broadcast] (L471)
        │ { type: 'entity_register', data: { entityId, category, displayName, capabilities, owner, deviceType } }
        ▼
[NodePanelService] case 'entity_register' (L467)
        │ mergeEntityUpdate({ entityId, entityType: category, category, displayName, state: 'IDLE', ... })
        │ → fireNodesChanged()
        ▼
[NodePanelWidget.detectStateChanges]
        │ prevState === undefined → 生成 "dog1 上线 (待命)" SwimLaneEntry
        ▼
[SwimLaneView] renders entry in "机" column
```

### 3.3 行为树生成 (前端 → HMTA → 前端)

```
用户点击"生成行为树"
        │
        ▼
[Frontend] sendMessage({ type: 'request_bt_plan', data: { objective } })
        │
        ▼
[ZhoCoreBackendService.handleRequestBTPlan] (L3391)
        │ serializeForLLM(objective, 10) — 获取实体、环境上下文
        │ btBackend = 'hmta'
        ▼
[generateBTViaHMTA] (L3329)
        │ broadcast generation_progress { step: 'pipeline', status: 'started' }
        ▼
[zenohClient.publish] 'zho/bt/generate/request' (L3356)
        │ { task_id, task_description, entities, environment, task_context }
        ▼
[HMTA ZenohBridge] subscribe 'zho/bt/generate/request' (L45)
        │ → LangGraph 多 Agent 管线:
        │   task_planner → allocator → bt_builder → validator
        │
        │ 过程中发布:
        │   zho/bt/generate/{task_id}/progress (多次)
        │   zho/bt/generate/{task_id}/result (最终)
        │   zho/bt/generate/{task_id}/error (若失败)
        ▼
[ZhoCoreBackendService] subscribe 'zho/bt/generate/**' (L611)
        │ /progress → broadcast generation_progress
        │ /result  → persistLastBT, activeBehaviorTree = tree
        │            broadcast bt_plan_result { success: true, tree }
        │            broadcast allocation_trace, capability_graph_snapshot
        │ /error   → broadcast bt_plan_result { success: false, error }
        ▼
[NodePanelService] case 'bt_plan_result' (L629)
        │ if success && tree:
        │   _pendingReviewTree = tree
        │   _emitBTPlanReviewDirective(tree) → 创建 bt_plan_review 指令
        │ fires onBTPlanResultEmitter
        ▼
[RightWorkflowWidget] onBTPlanResult → 显示 BT 可视化
[MinimapWidget/RightWorkflow] onHumanDirective → 显示 BTPlanReviewSection
```

### 3.4 人类指令流转 (HMTA → 操作员 → HMTA)

```
[HMTA] BT 执行遇到 HumanGate 节点
        │
        ▼
[HumanGate._dispatch_directive] (human_gate.py L61)
        │ CommandResolver.resolve(AbstractCommand{ entity_type='human', ... })
        ▼
[CommandResolver.resolve] (command_resolver.py L67)
        │ HumanTranslator.translate() → HumanDirective
        ▼
[ZenohBridge.publish_human_directive] (zenoh_bridge.py L90)
        │ zho/directive/{entity_id}
        │ { directive_id, entity_id, intent, directive_type: 'plan_path', options, ... }
        ▼
[ZhoCoreBackendService] subscribe 'zho/directive/**' (L680)
        │ directiveEntityCache.set(directive_id, entity_id)
        │ wsServer.broadcast({ type: 'human_directive', data: msg })
        ▼
[NodePanelService] case 'human_directive' (L610)
        │ onHumanDirectiveEmitter.fire(message.data)
        ▼
[MinimapWidget] onHumanDirective → pendingDirectives.push(directive)
        │ if isSpatialDirective → startPatrolPointPicking()
        │ 渲染 OperatorDirectiveCard
        │
[RightWorkflowWidget] onHumanDirective → pendingDirectives.push(directive)
        │ 渲染 OperatorDirectiveCard in BT panel

=== 操作员交互 ===
操作员在小地图规划路径点，点击"提交路径"
        │
        ▼
[OperatorDirectiveCard.handleSubmit / handlePatrolSubmit]
        │ onResponse({ directive_id, decision: 'submit_waypoints', waypoints: [...] })
        ▼
[MinimapWidget.handleDirectiveResponse] (L262)
        │ nodePanelService.sendMessage({ type: 'human_response', data: response })
        ▼
[ZhoCoreBackendService] case 'human_response' (L1097)
        │ hmtaPayload = { response_id, entity_id, selected_option, waypoints, ... }
        │ zenohClient.publish('zho/response/{directiveId}', hmtaPayload)
        ▼
[HMTA ZenohBridge] subscribe 'zho/response/*' (L96)
        │ HumanAdapter._handle_response → ResponseResolver.handle_response
        ▼
[ResponseResolver.handle_response] (response_resolver.py L37)
        │ Blackboard: planned_waypoints = waypoints
        │ CommandResolver.update_status(response_id, "completed")
        ▼
[HumanGate.update] polls CommandResolver → status == "completed" → SUCCESS
        │ BT 继续执行下一个节点
```

### 3.5 机器人指令下发 (BT执行 → UE)

存在**两条并行路径**：

#### 路径 A: HMTA 直接下发 (py_trees 执行)
```
[HMTA py_trees tick] → CommandAction node initialise
        │ CommandResolver.resolve(AbstractCommand{ entity_type='robot', ... })
        ▼
[RobotTranslator.translate] → RobotCommand
        │ to_ue_payload() via ue_adapter
        ▼
[ZenohBridge.publish_robot_command] (zenoh_bridge.py L81)
        │ zho/entity/{entity_id}/control/action
        │ { entity_id, actionType, nodeId, waypoints, params }
```

#### 路径 B: IDE Backend 下发 (BT Ticker)
```
[ZhoCoreBackendService] btTicker.onActionStarted (L3737)
        │ handleBTActionStarted(event)
        ▼
if NAVIGATION_ACTIONS + waypoints:
        │ PathPlanningService.executePath → zho/entity/{id}/control/path
else:
        │ zenohClient.publish('zho/entity/{id}/control/action', { treeId, nodeId, actionType, params })
```

> ⚠️ 两条路径可能向同一 topic 发送冲突消息，需注意去重

### 3.6 BT 方案审批 (前端 → 后端 → HMTA)

```
[NodePanelService._emitBTPlanReviewDirective] (L1029)
        │ 从 tree.nodes 提取 assignments (entity_id, task, action)
        │ 创建 HumanDirective { directive_type: 'bt_plan_review', ... }
        │ onHumanDirectiveEmitter.fire(directive)
        ▼
[MinimapWidget / RightWorkflowWidget]
        │ 显示 BTPlanReviewSection: 实体分配列表 + 重分配 + 审批按钮
        │
操作员点击"批准执行"
        │
        ▼
[_routeBTReviewResponse] (minimap-widget.tsx L289 / right-workflow-widget.tsx L354)
        │ 树ID归一化: root_id → rootId, tree_id → id
        │ 应用 edits (实体重分配)
        │ sendMessage({ type: 'bt_approve', data: { treeId, tree } })
        ▼
[ZhoCoreBackendService.handleBTApprove] (L3700)
        │ tree 字段归一化 (root_id → rootId)
        │ btTicker.activate(tree, btBlackboard)
        │ zenohClient.publish('zho/bt/execute/start', { tree_id, tick_period_ms })
        │ wsServer.broadcast({ type: 'bt_approved', data: { treeId } })
        ▼
[HMTA] subscribe 'zho/bt/execute/start' → 加载并执行行为树
```

### 3.7 BT Tick 可视化 + 甘特图

```
[HMTA SnapshotPublisher] 每 tick 发布节点状态
        │ zho/bt/execution/tick → { tick, nodes: { name: { status, feedback, is_active } }, fsm_states }
        ▼
[ZhoCoreBackendService] subscribe (L652)
        │ wsServer.broadcast({ type: 'bt_tick_snapshot', data: msg })
        ▼
[RightWorkflowWidget] onBTTickSnapshot → btTickSnapshot → BTView 更新节点颜色/动画
[NodePanelWidget] onBTTickSnapshot → fsmStates Map 更新 → 实体卡片显示当前 FSM 状态

[HMTA ProfilerPublisher] 每 tick 发布甘特数据
        │ zho/bt/profiler/gantt → { task_id, start_time, total_duration_ms, lanes: [...] }
        ▼
[ZhoCoreBackendService] subscribe (L694)
        │ wsServer.broadcast({ type: 'profiler_gantt', data: parsed })
        ▼
[RightWorkflowWidget] onProfilerGantt → GanttChart (profiler tab)
[PerformancePanelWidget] onProfilerGantt → GanttChart (性能面板)
```

### 3.8 生成管线逐步进度 (HMTA → TaskPanel)

HMTA Service 的 LangGraph 生成管线在每个关键节点（task_planner、allocator、bt_builder、
validator、fsm_bb_init）的启动和完成时发布进度消息，前端 TaskPanelWidget 实时展示。

#### Zenoh Topic

`zho/bt/generate/{task_id}/progress`

#### 消息格式

```json
{
  "task_id": "bt_1773662561809",
  "step": "task_planner",
  "status": "started | completed | error",
  "message": "LLM 分解任务中 (model=deepseek-v3)…",
  "duration_ms": 17891,
  "iteration": 1,
  "max_iterations": 3
}
```

| 字段 | 类型 | 说明 |
|------|------|------|
| `task_id` | string | 生成任务 ID |
| `step` | string | 管线节点名: `pipeline`, `task_planner`, `allocator`, `bt_builder`, `validator`, `fsm_bb_init`, `bt_loaded` |
| `status` | string | `started` / `completed` / `error` |
| `message` | string? | 可选，人类可读的描述信息 |
| `duration_ms` | int? | 可选，该步骤耗时（仅 completed 时） |
| `iteration` | int? | 可选，当前迭代次数（bt_builder/validator 循环修复时） |
| `max_iterations` | int? | 可选，最大迭代次数 |

#### 管线节点与进度事件

| Step | 发布位置 | started message | completed message |
|------|---------|-----------------|-------------------|
| `pipeline` | main.py `_run_generation` | "已发送请求到 HMTA Service，开始生成管线…" | — |
| `task_planner` | task_planner.py `task_planner_node` | "LLM 分解任务中 (model=X)…" | "分解为 N 个子任务, M 个阶段" |
| `allocator` | allocator.py `allocator_node` | "量化分配 N 个实体…" | "已分配 X/Y 个子任务, 注意力预算: {…}" |
| `bt_builder` | bt_builder.py `bt_builder_node` | "LLM 构建行为树 (model=X)…" / "LLM 修复行为树 (repair, model=X)…" | "行为树已构建/修复, N 个节点" |
| `validator` | constraint_validator.py `validator_node` | "校验行为树约束…" | "校验通过" / "发现 N 个违规, 需修复" |
| `fsm_bb_init` | fsm_bb_init.py `fsm_bb_init_node` | "初始化 FSM 与黑板…" | "N 个 FSM, M 个黑板键" |
| `bt_loaded` | main.py `_run_generation` | — | "行为树已加载, N 个节点, 等待审批执行" |

#### 数据流

```
[HMTA pipeline node] 每个节点 start/complete 时调用 publish_step()
        │  (via app.generation.graph.progress — contextvars 保证并发安全)
        ▼
[ZenohBridge.publish_progress]
        │  zho/bt/generate/{task_id}/progress
        ▼
[ZhoCoreBackendService] subscribe 'zho/bt/generate/**' (L619)
        │  topic.endsWith('/progress') → wsServer.broadcast({ type: 'generation_progress', data: msg })
        ▼
[NodePanelService] case 'generation_progress' (L598)
        │  onGenerationProgressEmitter.fire(message.data)
        ▼
[TaskPanelWidget] onGenerationProgress handler (L1031)
        │  匹配 generationSteps[].id === step
        │  更新 status (idle→active→done), durationMs, message
        │  如果 validator completed 带 iteration → 更新 generationIteration
        ▼
[renderPlanningContextPreview] (L1741)
        │  ganttPlanningState === 'generating' → 渲染进度面板:
        │    每步: icon (○/●/✓/✗) + name + suffix (进行中.../Xs)
        │    若有 message → 缩进灰色文字显示详情
        │    迭代次数: "迭代 1/3"
```

#### 实现细节

- **并发安全**: 使用 Python `contextvars` 模块，每个 `_run_generation` 协程设置独立的
  `(bridge, task_id)` 上下文，管线节点通过 `publish_step()` 读取当前协程的上下文发布。
- **进度模块**: `app/generation/graph/progress.py` 提供 `set_context()` 和 `publish_step()` 函数。
- **前端步骤 ID**: TaskPanelWidget 的 `generationSteps` 数组 ID 与 HMTA 节点名严格对齐:
  `task_planner`, `allocator`, `bt_builder`, `validator`, `fsm_bb_init`, `bt_loaded`。

---

## 4. IDE Backend 内部流转

### 4.1 模块职责

| 模块 | 文件 | 职责 |
|------|------|------|
| **ZhoCoreBackendService** | `zho-core/src/node/zho-core-backend-service.ts` | 核心服务：Zenoh 订阅、WebSocket 广播、BT 管理 |
| **ContextIndexer** | `zho-core/src/context/context-indexer.ts` | 实体快照管理：解析 Protobuf、维护 snapshots、触发 onContextUpdate |
| **ProtoEntityAdaptor** | `zho-core/src/adaptor/proto-entity-adaptor.ts` | Protobuf 消息解析：类型归一化、状态映射、坐标提取 |
| **NodeRegistry** | `zho-core/src/registry/node-registry.ts` | 节点注册表：在线/离线管理、心跳检测、事件发射 |
| **PathPlanningService** | `zho-core/src/node/path-planning-service.ts` | 路径规划：waypoint 验证、Actor ID 解析、路径指令发送 |
| **WorkflowCatalogService** | `zho-core/src/node/workflow-catalog-service.ts` | 工作流目录：Coze 同步、Agent 执行事件 |

### 4.2 事件总线

```
ContextIndexer
  └─ onContextUpdate ──► ZhoCoreBackendService (注册/更新节点, 广播 entity_update)
                     ──► BtBlackboard (更新行为树黑板)

NodeRegistry
  ├─ onNodeRegistered ──► ZhoCoreBackendService (广播 node_registered)
  ├─ onNodeOnline ─────► ZhoCoreBackendService (广播 node_online)
  └─ onNodeOffline ────► ZhoCoreBackendService (广播 node_offline)

WorkflowCatalogService
  ├─ onCatalogChanged ───► ZhoCoreBackendService (广播 workflow_catalog)
  ├─ onWorkflowSelected ─► ZhoCoreBackendService (广播 agent_workflow_selected)
  ├─ onExecutionEvent ───► ZhoCoreBackendService (广播 agent_execution_event)
  └─ onExecutionComplete ► ZhoCoreBackendService (广播 agent_execution_complete)
```

### 4.3 关键数据变换

| 输入 | 变换 | 输出 |
|------|------|------|
| UE `category: "ENTITY_MACHINE"` | `normalizeEntityCategory()` / `normalizeCategory()` | `"machine"` |
| UE `state: "ELS_IDLE"` | `mapLifecycleState()` | `"IDLE"` |
| UE `entity_id` (UAID格式) | `resolveEntityId()` + `uaidMap` | 稳定 entityId |
| `EntitySnapshot` | `wsServer.broadcast` | `{ type: 'entity_update', ...snapshot, category: snapshot.entityType }` |

---

## 5. Frontend 内部流转

### 5.1 模块职责

| 模块 | 文件 | 职责 |
|------|------|------|
| **NodePanelService** | `zho-node-panel/src/browser/node-panel-service.ts` | 核心前端服务：WebSocket 管理、节点状态、事件分发 |
| **NodePanelWidget** | `zho-node-panel/src/browser/node-panel-widget.tsx` | 节点面板：泳道视图、实体卡片、超图 |
| **MinimapWidget** | `zho-node-panel/src/browser/minimap-widget.tsx` | 小地图：实体位置、路径规划、指令卡片 |
| **OperatorDirectiveCard** | `zho-node-panel/src/browser/operator-directive-card.tsx` | 操作员指令卡：通用审批、路径规划、BT 方案审批 |
| **SwimLaneView** | `zho-node-panel/src/browser/swimlane-view.tsx` | 泳道渲染：时间分组、类别列、实体卡片 |
| **RightWorkflowWidget** | `right-workflow/src/browser/right-workflow-widget.tsx` | BT 可视化：树视图、甘特图、指令面板 |
| **PerformancePanelWidget** | `zho-performance-panel/src/browser/performance-panel-widget.tsx` | 性能面板：甘特图、指标 |

### 5.2 事件订阅关系

```
NodePanelService (Emitters)
  │
  ├─ onNodesChanged ──────► NodePanelWidget (detectStateChanges → SwimLane)
  │                  ──────► MinimapWidget (更新实体位置)
  │
  ├─ onEntityEvent ───────► NodePanelWidget (handleEntityEvent → SwimLane)
  │                  ──────► PerformancePanelWidget (waypoint 进度)
  │
  ├─ onHumanDirective ────► MinimapWidget (显示 OperatorDirectiveCard)
  │                   ────► RightWorkflowWidget (显示 OperatorDirectiveCard)
  │
  ├─ onBTTickSnapshot ────► RightWorkflowWidget (BT 节点颜色/动画)
  │                   ────► NodePanelWidget (fsmStates 更新)
  │
  ├─ onProfilerGantt ─────► RightWorkflowWidget (GanttChart)
  │                   ─────► PerformancePanelWidget (GanttChart)
  │
  ├─ onBTPlanResult ──────► RightWorkflowWidget (显示 BT 树)
  │                  ──────► NodePanelService._emitBTPlanReviewDirective (创建审批指令)
  │
  ├─ onBTApproved ────────► NodePanelWidget (泳道条目)
  │
  ├─ onBTCompleted ───────► NodePanelWidget (泳道条目)
  │
  ├─ onHumanAction ───────► NodePanelWidget (泳道条目: 操作员做了什么)
  │
  ├─ onPathPlanResult ────► NodePanelWidget (路径规划结果)
  │                   ────► MinimapWidget (显示路径)
  │
  ├─ onGenerationProgress ► RightWorkflowWidget (生成进度条)
  │
  └─ onCapabilityGraphSnapshot ► NodePanelWidget (超图面板)
```

### 5.3 泳道条目生成链路

```
数据源                          生成位置                         条目描述
─────────                       ────────                         ────────
entity_update (首次)          → detectStateChanges              → "机器狗1 上线 (待命)"
entity_update (状态变化)      → detectStateChanges              → "机器狗1: 待命 → 移动中"
entity_event (path_complete)  → handleEntityEvent               → "机器狗1 已完成路径"
entity_event (waypoint)       → handleEntityEvent               → "机器狗1 到达路径点 3/5"
entity_event (stuck)          → handleEntityEvent               → "机器狗1 被困，需介入"
bt_approved                   → onBTApproved subscription       → "批准任务方案，开始执行"
bt_completed                  → onBTCompleted subscription      → "任务执行完成" / "任务执行失败"
human_response (sent)         → _trackHumanAction               → "已审批执行" / "已规划路径 (5 个点)"
```

### 5.4 SwimLaneView 渲染逻辑

```
entries (SwimLaneEntry[])
    │
    ▼ sort by timestamp
    │
    ▼ group by time (1s threshold) → TimeGroup[]
    │   each group has byCategory: { human: [], machine: [], object: [] }
    │
    ▼ if timeGroups.length === 0 → "暂无事件"
    │
    ▼ else → 每行: 时间列 | 人列 | 机列 | 物列
              每个条目: ●colored-dot + description text
```

---

## 6. WebSocket 消息类型总表

### 6.1 Backend → Frontend (broadcast)

| 类型 | Zenoh 来源 | 前端处理 |
|------|-----------|---------|
| `entity_register` | `zho/entity/registry` | mergeEntityUpdate → fireNodesChanged |
| `entity_update` | contextIndexer.onContextUpdate | mergeEntityUpdate → fireNodesChanged |
| `entity_unregister` | `zho/entity/registry` (unregister) | nodes.delete → fireNodesChanged |
| `entity_event` | `zho/entity/*/event` | onEntityEventEmitter |
| `node_registered` | NodeRegistry.onNodeRegistered | nodes.set → fireNodesChanged |
| `node_online` | NodeRegistry.onNodeOnline | nodes.set → fireNodesChanged |
| `node_offline` | contextIndexer (DISCONNECTED) | node.online=false → fireNodesChanged |
| `navmesh` | `zho/scene/navmesh` | onNavMeshChangedEmitter |
| `generation_progress` | `zho/bt/generate/**/progress` | onGenerationProgressEmitter |
| `bt_plan_result` | `zho/bt/generate/**/result` | onBTPlanResultEmitter + _emitBTPlanReviewDirective |
| `bt_tick_snapshot` | `zho/bt/execution/tick` | onBTTickSnapshotEmitter |
| `bt_approved` | handleBTApprove (内部) | onBTApprovedEmitter |
| `bt_completed` | `zho/bt/execution/status` | onBTCompletedEmitter |
| `human_directive` | `zho/directive/**` | onHumanDirectiveEmitter |
| `profiler_gantt` | `zho/bt/profiler/gantt` | onProfilerGanttEmitter |
| `allocation_trace` | bt_generate result | onAllocationTraceEmitter |
| `capability_graph_snapshot` | `zho/capability/snapshot` | onCapabilityGraphSnapshotEmitter |
| `workflow_catalog` | WorkflowCatalogService | onWorkflowCatalogEmitter |
| `workflow_status` | handleRunWorkflow | onWorkflowStatusEmitter |
| `workflow_automation_event` | automationTracker | onWorkflowAutomationEventEmitter |
| `path_plan_result` | PathPlanningService | onPathPlanResultEmitter |
| `message_trace` | emitTrace (内部) | onMessageTraceEmitter |
| `session_reset` | startNewSession | onSessionResetEmitter |
| `build_progress` | `zho/build/progress` | onBuildProgressEmitter |
| `build_result` | `zho/build/result` | onBuildResultEmitter |
| `runtime_status` | `zho/runtime/status` | onRuntimeStatusEmitter |
| `runtime_alert` | `zho/runtime/alert` | onRuntimeAlertEmitter |

### 6.2 Frontend → Backend (sendMessage)

| 类型 | 发送位置 | 后端处理 |
|------|---------|---------|
| `request_bt_plan` | RightWorkflowWidget | handleRequestBTPlan → generateBTViaHMTA |
| `human_response` | MinimapWidget / RightWorkflowWidget | 转发到 `zho/response/{directiveId}` |
| `bt_approve` | MinimapWidget / RightWorkflowWidget | handleBTApprove → btTicker.activate + execute/start |
| `bt_replan` | MinimapWidget / RightWorkflowWidget | 重新生成 BT |
| `bt_stop` | RightWorkflowWidget | handleBTStop → execute/stop |
| `plan_path` | MinimapWidget | PathPlanningService |
| `execute_path` | MinimapWidget | PathPlanningService.executePath |

---

## 7. 已知问题与待办

| # | 问题 | 状态 |
|---|------|------|
| 1 | **`zho/entity/{id}/control/action` 双发布者冲突** — HMTA CommandResolver 和 IDE ZhoCoreBackendService 都可能发送到同一 topic | ⚠️ 待梳理 |
| 2 | **EditHandler / InterventionHandler 未接入** — HMTA 中定义但 ZenohBridge 缺少泛型 subscribe/publish，main.py 未启动 | ⚠️ 未实现 |
| 3 | **`zho/bt/profiler/bottlenecks` 从未调用** — 方法已定义但无调用点 | 🔵 低优先级 |
| 4 | **`refreshNodes()` 不调用 `detectStateChanges`** — 初始加载的节点不生成泳道条目 | ✅ 已修复 |
| 5 | **BT Ticker 与 HMTA 执行可能重复** — IDE 有 BtTicker 前端执行，HMTA 有 py_trees 后端执行，两者独立 | ⚠️ 需明确职责 |
