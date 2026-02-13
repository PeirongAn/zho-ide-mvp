# 模块 3 — 任务分配与工作流（Plan Mode）详细设计文档

> 基于 theia-base-ide 现有代码增量开发，以 Coze Workflow 为编排核心

---

## 1. 现状分析

### 1.1 已有代码资产

| 包 | 文件 | 能力 | 限制 |
|---|---|---|---|
| `zho-ai` | `local-intent-parser.ts` | 规则匹配，支持 UAV/Scene/Dev 指令 | 无实体提取，无任务分级 |
| `zho-ai` | `ollama-service.ts` | 本地 LLM 意图识别 | 输出格式未标准化 |
| `zho-ai` | `workflow-engine.ts` | 预定义多步骤工作流执行 | 不支持 LLM 驱动的动态规划 |
| `zho-ai` | `conversation-manager.ts` | 多轮对话上下文管理 | 仅 20 条历史 |
| `zho-task-panel` | `coze-service.ts` | Coze API 对接 | 单纯聊天，无 Workflow 触发 |
| `zho-task-panel` | `task-dispatcher.ts` | 意图到节点的路由 | 模拟执行，无真实下发 |
| `zho-task-panel` | `ai-controller.ts` | 协调 Coze + Dispatcher | 无审批环节 |
| `zho-core` | `task-scheduler.ts` | 任务队列/调度/冲突检测 | 无闭环监控 |
| `zho-core` | `connector/` | UE5/Ollama/DevEco 连接器 | 无影子推演接口 |
| `zho-core` | `registry/` | 节点注册/心跳 | 无实时位姿/电量聚合 |
| `zho-core` | `zenoh/client.ts` | Zenoh Pub/Sub | 基础完备 |

### 1.2 差距总结

- **A. 意图解析器** — 缺少实体提取、任务分级、MissionGoal 标准输出
- **B. 上下文索引器** — 完全缺失
- **C. 生成式规划器** — 缺少 LLM 驱动的任务分解、约束解算、影子推演、计划合成
- **D. 决策门控** — 完全缺失
- **E. 执行监控与重规划** — 缺少闭环偏差监测和自动重规划

---

## 2. 数据结构定义

### 2.1 MissionGoal（意图解析器输出）

```typescript
interface EntityRef {
    id: string;           // "dog-A", "uav-001"
    type: string;         // "robot", "uav", "scene"
}

interface GeoPoint {
    x: number;
    y: number;
    z: number;
}

interface MissionGoal {
    id: string;
    type: 'IMMEDIATE' | 'PLANNING';
    action: string;               // "patrol", "move", "inspect", "compile"
    targets: EntityRef[];
    location?: GeoPoint;
    params: Record<string, any>;
    confidence: number;           // 0.0 ~ 1.0
    rawInput: string;
    timestamp: number;
}
```

### 2.2 EntityContext（上下文索引器输出）

```typescript
interface EntityContext {
    entityId: string;
    entityType: string;
    pose: { x: number; y: number; z: number; yaw: number };
    battery: number;              // 0.0 ~ 1.0
    state: 'IDLE' | 'WORKING' | 'ERROR' | 'CHARGING';
    velocity?: { linearX: number; linearY: number; angularZ: number };
    capabilities: string[];
    constraints: {
        maxSpeed: number;
        maxPayload: number;
        maxRange: number;         // 基于电量计算
        maxClimb: number;
    };
    sensorStatus: Record<string, 'OK' | 'WARN' | 'FAIL'>;
    lastUpdated: number;
}
```

### 2.3 ProposedPlan / AtomicAction（规划器输出）

```typescript
interface AtomicAction {
    seq: number;
    type: string;                 // "MOVE", "SCAN", "WAIT", "PICK", "DROP"
    targetEntity: string;
    params: Record<string, any>;
    expectedDuration: number;     // ms
    preconditions?: string[];
    postconditions?: string[];
}

interface ConstraintCheck {
    name: string;
    passed: boolean;
    message: string;
    severity: 'INFO' | 'WARNING' | 'CRITICAL';
}

interface ProposedPlan {
    id: string;
    missionGoalId: string;
    confidence: number;
    steps: AtomicAction[];
    constraints: ConstraintCheck[];
    shadowSimResult?: {
        passed: boolean;
        collisions: number;
        warnings: string[];
        estimatedPath?: GeoPoint[];
    };
    estimatedDuration: number;
    estimatedEnergyCost: number;
    state: PlanState;
    createdAt: number;
    modifiedAt?: number;
}

type PlanState = 'PROPOSED' | 'PENDING_APPROVAL' | 'APPROVED' | 'REJECTED'
              | 'MODIFIED' | 'EXECUTING' | 'COMPLETED' | 'FAILED';
```

### 2.4 PlanDecision（决策门控输出）

```typescript
interface PlanDecision {
    planId: string;
    decision: 'APPROVE' | 'MODIFY' | 'REJECT';
    operator: string;
    modifiedParams?: Record<string, any>;
    reason?: string;
    timestamp: number;
}
```

### 2.5 FeedbackReport（执行反馈）

```typescript
interface FeedbackReport {
    planId: string;
    stepSeq: number;
    entityId: string;
    actualPose: GeoPoint;
    expectedPose: GeoPoint;
    deviation: number;            // 偏差距离 (米)
    timeDeviation: number;        // 时间偏差 (ms)
    status: 'ON_TRACK' | 'MINOR_DEVIATION' | 'MAJOR_DEVIATION' | 'ANOMALY';
    timestamp: number;
}
```

---

## 3. 模块详细设计

### 3.1 子模块 A：意图解析器 (IntentResolver)

**位置**: `zho-ai/src/node/intent-resolver.ts`

**设计**:
- 统一入口 `resolve(input: string): Promise<MissionGoal>`
- 三级解析链: LocalParser → Ollama → Coze
- 实体提取: 从输入中识别目标实体（正则 + LLM）
- 任务分级: 简单指令 → IMMEDIATE / 复杂任务 → PLANNING

**分级规则**:
- IMMEDIATE: 单实体 + 单动作 + 高置信度(>0.9) → 直接执行
- PLANNING: 多实体 / 多步骤 / 低置信度 / 包含约束关键词 → 进入 Plan Mode

### 3.2 子模块 B：上下文索引器 (ContextIndexer)

**位置**: `zho-core/src/context/context-indexer.ts`, `zho-core/src/context/entity-snapshot.ts`

**设计**:
- 订阅 Zenoh Topics: `zho/device/+/state`, `zho/device/+/telemetry`
- 维护 `Map<entityId, EntityContext>` 内存缓存
- 合并 CentralRegistry 的静态元数据（能力边界、物理极限）
- 提供 `getContext(entityIds: string[]): EntityContext[]`
- 自动计算约束字段（如: maxRange = battery * fullRange）

### 3.3 子模块 C：生成式规划器 (GenerativePlanner)

**位置**: `zho-ai/src/node/planner/`

**四个子模块**:

1. **TaskDecomposer** (`task-decomposer.ts`)
   - 输入: MissionGoal + EntityContext[]
   - 调用 Coze Workflow / Ollama 生成 AtomicAction[]
   - 使用预定义的 Action Template 库

2. **ConstraintSolver** (`constraint-solver.ts`)
   - 输入: AtomicAction[] + EntityContext[]
   - 校验: 电量、速度、负载、路径长度、环境约束
   - 输出: ConstraintCheck[]

3. **ShadowProposer** (`shadow-proposer.ts`)
   - 输入: AtomicAction[] (移动类)
   - 通过 UE5 Connector 发送推演请求
   - 通过 Zenoh 接收仿真结果
   - 输出: shadowSimResult

4. **PlanSynthesizer** (`plan-synthesizer.ts`)
   - 汇合以上三个模块的输出
   - 计算 confidence、estimatedDuration
   - 打包为 ProposedPlan

### 3.4 子模块 D：决策门控 (DecisionGate)

**位置**: `zho-task-panel/src/node/decision-gate.ts`, `zho-task-panel/src/browser/plan-review/`

**后端服务**:
- 维护 `pendingPlans: Map<planId, ProposedPlan>`
- `submitForApproval(plan)`: 将计划挂起等待
- `handleDecision(decision)`: 处理 Approve/Modify/Reject
- Coze Workflow Suspended Node 集成

**前端 UI**:
- `PlanReviewWidget`: 计划审批面板
- `PlanTimeline`: 步骤时间线可视化
- `ConstraintBadges`: 约束校验结果展示
- Approve / Modify / Reject 操作按钮

### 3.5 子模块 E：执行监控与重规划 (ExecutorReplan)

**位置**: `zho-core/src/executor/`

**四个子模块**:

1. **PlanExecutor** (`plan-executor.ts`)
   - 将 ApprovedPlan 的 AtomicAction[] 逐步转为 Zenoh ActionSignal
   - 通过 Zenoh publish 到 `zho/device/{id}/cmd`
   - 管理执行进度状态

2. **FeedbackMonitor** (`feedback-monitor.ts`)
   - 订阅 `zho/device/+/feedback`
   - 解析 FeedbackReport
   - 将反馈与预期进行比对

3. **DeviationDetector** (`deviation-detector.ts`)
   - 位置偏差: |actual - expected| > threshold
   - 时间偏差: actualDuration > expectedDuration * factor
   - 状态异常: entity.state == 'ERROR'

4. **ReplanTrigger** (`replan-trigger.ts`)
   - 偏差超阈值 → 触发 Coze Workflow 重规划
   - 通知 UI 显示重规划状态
   - 发送 ReplanRequest 到 `zho/plan/{id}/replan`

---

## 4. Zenoh Topic 规划

```
zho/plan/
├── {plan_id}/proposed          # 规划器 → 决策门控 (ProposedPlan)
├── {plan_id}/decision          # 决策门控 → 执行器 (PlanDecision)
├── {plan_id}/execution         # 执行器 → UI (执行状态更新)
├── {plan_id}/feedback          # 机器人 → 执行器 (FeedbackReport)
├── {plan_id}/replan            # 执行器 → 规划器 (ReplanRequest)
└── {plan_id}/shadow            # 规划器 ↔ UE5 (影子推演请求/结果)

zho/context/
├── {entity_id}/snapshot        # 上下文索引器发布的实体快照
└── query                       # 上下文查询请求
```

---

## 5. Protobuf 消息扩展

在现有 `proto/schema.proto` 基础上新增:

- `MissionGoal` — 意图解析输出
- `EntityContext` — 实体上下文快照
- `AtomicAction` — 原子动作
- `ConstraintCheck` — 约束校验结果
- `ProposedPlan` — 待审批计划
- `PlanDecision` — 审批决策
- `ActionSignal` — 执行指令
- `FeedbackReport` — 执行反馈
- `ReplanRequest` — 重规划请求

---

## 6. 文件变更清单

### zho-ai 包

| 文件 | 操作 | 说明 |
|---|---|---|
| `src/common/protocol.ts` | 修改 | 新增 MissionGoal、PlanState 等类型 |
| `src/node/intent-resolver.ts` | 新增 | 统一意图解析入口 |
| `src/node/planner/index.ts` | 新增 | planner 模块入口 |
| `src/node/planner/task-decomposer.ts` | 新增 | LLM 驱动的任务分解 |
| `src/node/planner/constraint-solver.ts` | 新增 | 约束校验 |
| `src/node/planner/shadow-proposer.ts` | 新增 | UE5 影子推演 |
| `src/node/planner/plan-synthesizer.ts` | 新增 | 计划合成 |

### zho-core 包

| 文件 | 操作 | 说明 |
|---|---|---|
| `src/context/context-indexer.ts` | 新增 | 实时实体上下文聚合 |
| `src/context/entity-snapshot.ts` | 新增 | EntityContext 数据结构 |
| `src/context/index.ts` | 新增 | context 模块入口 |
| `src/executor/plan-executor.ts` | 新增 | 计划执行引擎 |
| `src/executor/feedback-monitor.ts` | 新增 | 执行反馈监控 |
| `src/executor/deviation-detector.ts` | 新增 | 偏差检测算法 |
| `src/executor/replan-trigger.ts` | 新增 | 重规划触发器 |
| `src/executor/index.ts` | 新增 | executor 模块入口 |

### zho-task-panel 包

| 文件 | 操作 | 说明 |
|---|---|---|
| `src/node/decision-gate.ts` | 新增 | 决策门控后端服务 |
| `src/browser/plan-review/plan-review-widget.tsx` | 新增 | 计划审批 UI |
| `src/browser/plan-review/plan-timeline.tsx` | 新增 | 步骤时间线 |
| `src/browser/plan-review/constraint-badges.tsx` | 新增 | 约束校验展示 |
| `src/browser/plan-review/index.ts` | 新增 | plan-review 模块入口 |
| `src/common/protocol.ts` | 修改 | 新增 Plan 相关类型 |

### Protobuf

| 文件 | 操作 | 说明 |
|---|---|---|
| `proto/schema.proto` | 修改 | 新增 Plan Mode 消息定义 |

---

## 7. 实现优先级（Sprint 计划）

| Sprint | 内容 | 依赖 | 工作量 |
|---|---|---|---|
| A | IntentResolver + MissionGoal | 无 | 1d |
| B | ContextIndexer + EntitySnapshot | 无 | 1d |
| C | GenerativePlanner (4 子模块) | A + B | 2d |
| D | DecisionGate + PlanReview UI | C | 1.5d |
| E | Executor + Monitor + Replan | C + D | 1.5d |
| Proto | Protobuf 消息扩展 | 无 | 0.5d |
| E2E | 端到端集成联调 | All | 1d |

**总计**: ~8.5 人天

---

*文档版本: 1.0*
*最后更新: 2026-02-09*
