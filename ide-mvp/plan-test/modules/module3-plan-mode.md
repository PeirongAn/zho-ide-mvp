# 能力 3：任务分配与工作流 / Plan Mode 详细设计

> 基于本地 Coze 工作流 + Ollama 大模型的任务编排引擎，实现从操作员意图到机器人执行的端到端闭环。

---

## 1. 模块概述与边界

### 1.1 职责定义

| 做什么 | 不做什么 |
|---|---|
| 解析人的元数据（文本/语音/空间打点）为 MissionGoal | 不管理设备连接（由能力 4 承担） |
| 聚合实体上下文生成规划所需快照 | 不维护元数据持久化（由能力 1 承担） |
| 调用 Ollama 大模型进行任务分解与约束求解 | 不做 3D 场景渲染（由能力 2 承担） |
| 通过 Coze 工作流编排完整规划-审批-执行流程 | 不计算绩效指标（由能力 5 承担） |
| 影子推演验证（调用 UE5） | 不运行 UE5 引擎（由能力 2 承担） |
| 人在回路审批（Decision Gate / Coze Suspended Node） | 不做 Zenoh 消息传输（由能力 4 承担） |
| 计划执行与偏差监控 | |
| 动态重规划 | |

### 1.2 核心设计哲学：本地 Coze 工作流 = 编排骨架

Plan Mode 的核心不是一段 TypeScript 代码，而是一条 **Coze 工作流**。IDE 的 TypeScript 模块只是工作流节点的实现体。

```
┌─────────────────────────────────────────────────────────┐
│  Coze 工作流（6 个节点）                                  │
│                                                          │
│  [Start] → [Intent] → [Context] → [Plan] → [Gate] → [Exec]  │
│                                                          │
│  每个节点内部调用 IDE 能力:                                │
│  • Intent  → IntentResolver (Ollama)                     │
│  • Context → ContextIndexer (Zenoh Sub)                  │
│  • Plan    → PlanSynthesizer (Ollama)                    │
│  • Gate    → Suspended Node (操作员审批)                  │
│  • Exec    → PlanExecutor (Zenoh Pub)                    │
└─────────────────────────────────────────────────────────┘
```

### 1.3 模块间依赖关系

```
        能力 4 (Zenoh Bus)        能力 1 (元数据)       能力 2 (UE5)
            ▲                        ▲                    ▲
            │ Pub/Sub               │ 上下文查询          │ 影子推演
            │                        │                    │ 空间打点
      ┌─────┴────────────────────────┴────────────────────┴─────┐
      │                    能力 3 (Plan Mode)                     │
      │                                                          │
      │  IntentResolver → ContextIndexer → PlanSynthesizer       │
      │       → DecisionGate → PlanExecutor → ReplanTrigger      │
      └──────────────────────────────────────────────────────────┘
            ▲                                        │
            │ 操作员元数据                            │ ActionSignal
            └───── 人（Zenoh）              机器人（Zenoh）──┘
```

---

## 2. 内部架构

```
┌─────────────────────── 能力 3: Plan Mode ───────────────────────┐
│                                                                   │
│  ┌──────────────────── 后端 (zho-ai) ────────────────────────┐  │
│  │                                                             │  │
│  │  ┌─────────────────┐                                       │  │
│  │  │ PlanMode        │ ←── 主入口: processInput()            │  │
│  │  │ Orchestrator    │ ←── 空间入口: processSpatialPoint()   │  │
│  │  │                 │                                       │  │
│  │  │ 状态机:          │                                       │  │
│  │  │ IDLE→PARSING    │                                       │  │
│  │  │ →CONTEXT        │                                       │  │
│  │  │ →PLANNING       │                                       │  │
│  │  │ →APPROVAL       │                                       │  │
│  │  │ →EXECUTING      │                                       │  │
│  │  │ →COMPLETED      │                                       │  │
│  │  └────────┬────────┘                                       │  │
│  │           │                                                 │  │
│  │  ┌────────▼────────┐  ┌─────────────────────────────────┐ │  │
│  │  │ IntentResolver  │  │ PlanSynthesizer (汇合层)          │ │  │
│  │  │                 │  │                                   │ │  │
│  │  │ LocalParser     │  │  ┌──────────────┐                │ │  │
│  │  │  ↓              │  │  │TaskDecomposer│→ Ollama LLM    │ │  │
│  │  │ Ollama LLM      │  │  ├──────────────┤                │ │  │
│  │  │  ↓              │  │  │ConstraintSolver│→ 规则引擎    │ │  │
│  │  │ Coze (兜底)     │  │  ├──────────────┤                │ │  │
│  │  └─────────────────┘  │  │ShadowProposer│→ UE5 API      │ │  │
│  │                        │  └──────────────┘                │ │  │
│  │                        └─────────────────────────────────┘ │  │
│  └─────────────────────────────────────────────────────────────┘  │
│                                                                   │
│  ┌──────────────────── 后端 (zho-core) ──────────────────────┐  │
│  │                                                             │  │
│  │  ┌─────────────────┐  ┌──────────────┐  ┌──────────────┐ │  │
│  │  │ PlanExecutor    │  │ Feedback     │  │ Deviation    │ │  │
│  │  │                 │  │ Monitor      │  │ Detector     │ │  │
│  │  │ • execute()     │  │              │  │              │ │  │
│  │  │ • abort()       │  │ • 订阅反馈   │  │ • 偏差检测   │ │  │
│  │  │ • getStatus()   │  │ • 比对预期   │  │ • 阈值判断   │ │  │
│  │  └─────────────────┘  └──────────────┘  └──────┬───────┘ │  │
│  │                                                  │         │  │
│  │                                         ┌────────▼───────┐ │  │
│  │                                         │ ReplanTrigger  │ │  │
│  │                                         │ • 触发重规划   │ │  │
│  │                                         └────────────────┘ │  │
│  └─────────────────────────────────────────────────────────────┘  │
│                                                                   │
│  ┌──────────────────── 前端 (zho-task-panel) ────────────────┐  │
│  │                                                             │  │
│  │  ┌──────────────────┐  ┌────────────────────────────────┐ │  │
│  │  │ TaskPanelWidget  │  │ PlanReviewWidget (未来)         │ │  │
│  │  │                  │  │                                │ │  │
│  │  │ • 聊天输入框     │  │ • 计划步骤列表                  │ │  │
│  │  │ • 对话消息流     │  │ • 约束校验结果                  │ │  │
│  │  │ • 任务状态卡片   │  │ • 审批按钮 (批准/修改/拒绝)    │ │  │
│  │  │ • 执行进度条     │  │ • 影子推演预览                  │ │  │
│  │  └──────────────────┘  └────────────────────────────────┘ │  │
│  └─────────────────────────────────────────────────────────────┘  │
└───────────────────────────────────────────────────────────────────┘
```

**子模块清单**：

| 子模块 | 包 | 类型 | 职责 |
|---|---|---|---|
| `PlanModeOrchestrator` | zho-ai | 后端 | 端到端编排控制器，状态机驱动 |
| `IntentResolver` | zho-ai | 后端 | 三级意图解析链（Local→Ollama→Coze） |
| `LocalIntentParser` | zho-ai | 后端 | 规则+正则快速解析 |
| `PlanSynthesizer` | zho-ai | 后端 | 计划合成：汇合分解/约束/推演 |
| `TaskDecomposer` | zho-ai | 后端 | 任务分解为 AtomicAction 序列 |
| `ConstraintSolver` | zho-ai | 后端 | 约束校验（电量/距离/能力） |
| `ShadowProposer` | zho-ai | 后端 | 影子推演：调用 UE5 验证路径 |
| `PlanExecutor` | zho-core | 后端 | 逐步执行计划，Zenoh 下发指令 |
| `FeedbackMonitor` | zho-core | 后端 | 订阅执行反馈 |
| `DeviationDetector` | zho-core | 后端 | 偏差检测与分级 |
| `ReplanTrigger` | zho-core | 后端 | 偏差超阈值时触发重规划 |
| `TaskPanelWidget` | zho-task-panel | 前端 | 聊天式任务交互界面 |

---

## 3. 前端设计

### 3.1 TaskPanelWidget

**文件**: `packages/zho-task-panel/src/browser/task-panel-widget.tsx`

**注册位置**: Theia 右侧面板 (RightPanel)

**UI 结构**:

```
┌──────────────────────────────────────────┐
│ ▎ 任务面板                                │
├──────────────────────────────────────────┤
│                                          │
│  [系统] 您好，请输入指令                   │
│                                          │
│  [你] 让机器狗A巡检3号仓库               │
│                                          │
│  [系统] 正在解析意图...                   │
│  [系统] 目标: 巡检 (类型: PLANNING)       │
│  [系统] 实体: dog-A (robot)              │
│                                          │
│  ┌─ 计划审批 ──────────────────────┐    │
│  │ Plan: plan-xxx                   │    │
│  │ 置信度: 0.85                     │    │
│  │                                  │    │
│  │ Step 1: MOVE dog-A → 仓库入口   │    │
│  │ Step 2: SCAN dog-A 3号仓库      │    │
│  │ Step 3: MOVE dog-A → 返回基地   │    │
│  │                                  │    │
│  │ ⚠ 电量约束: 剩余62%可完成       │    │
│  │ ✓ 距离约束: 往返800m在范围内     │    │
│  │                                  │    │
│  │ [批准] [修改] [拒绝]             │    │
│  └──────────────────────────────────┘    │
│                                          │
│  [系统] 计划已批准，开始执行...           │
│  [进度] ████████░░ 80% Step 2/3          │
│                                          │
├──────────────────────────────────────────┤
│ [输入指令...]                    [发送]  │
└──────────────────────────────────────────┘
```

**React 组件树**:

```
TaskPanelWidget (ReactWidget)
├── MessageList
│   └── ChatMessage × N
│       ├── SystemMessage (带状态机动画)
│       ├── UserMessage
│       ├── PlanReviewCard (内嵌审批 UI)
│       │   ├── StepList
│       │   ├── ConstraintResults
│       │   └── DecisionButtons
│       └── ExecutionProgress
│           ├── ProgressBar
│           └── StepIndicator
├── TaskList (可折叠)
│   └── TaskCard × N
│       ├── 任务名称
│       ├── 状态图标 (○ / 动画 / ✓ / ✗)
│       └── 进度
└── InputArea
    ├── TextInput
    └── SendButton
```

### 3.2 前端交互流

```
用户输入文本 → 发送到后端
    │
    ├─ 显示 "正在解析意图..." 消息
    │
    ├─ 收到 goal 结果
    │   └─ 显示意图解析结果消息
    │
    ├─ IMMEDIATE:
    │   ├─ 显示 "即时执行" 消息
    │   └─ 显示执行结果
    │
    └─ PLANNING:
        ├─ 显示 "正在生成计划..." 消息
        ├─ 收到 ProposedPlan
        │   └─ 渲染 PlanReviewCard（步骤+约束+审批按钮）
        ├─ 用户点击审批按钮
        │   ├─ 批准 → 显示执行进度条
        │   ├─ 修改 → 弹出参数修改面板
        │   └─ 拒绝 → 显示拒绝消息
        └─ 执行完成 → 显示结果
```

---

## 4. 后端设计

### 4.1 PlanModeOrchestrator (编排控制器)

**文件**: `packages/zho-ai/src/node/plan-mode-orchestrator.ts`

**状态机**:

```
IDLE ──(processInput)──→ PARSING_INTENT ──→ GATHERING_CONTEXT ──→ PLANNING
  ▲                                                                    │
  │                                                      IMMEDIATE ←──┤──→ PLANNING
  │                                                         │                │
  │                                                         ▼                ▼
  │                                                    EXECUTING      AWAITING_APPROVAL
  │                                                         │                │
  │                                              ┌──────────┤         ┌──────┴──────┐
  │                                              │          │         │      │      │
  │                                         COMPLETED   FAILED    APPROVE MODIFY REJECT
  │                                              │          │         │      │      │
  │                                              └──────────┴─────────┘      │      │
  │                                                         ▲                │      │
  │                                                         │           REPLANNING  │
  │                                                         │                │      │
  └─────────────────────────────────────────────────────────┴────────────────┘──────┘
```

**核心方法**:

```typescript
@injectable()
export class PlanModeOrchestrator {
    /** 文本输入主入口 */
    async processInput(input: string): Promise<PlanResult>;

    /** 空间打点入口 — 跳过文本解析 */
    async processSpatialPoint(event: SpatialPointEvent): Promise<SpatialInputResult>;

    /** 设置外部依赖 */
    setDependencies(deps: {
        contextIndexer?: IContextIndexer;
        decisionGate?: IDecisionGate;
        planExecutor?: IPlanExecutor;
    }): void;

    /** 状态变化事件 */
    readonly onStateChange: Event<OrchestratorEvent>;
}
```

**两条输入通道**:

| 通道 | 入口方法 | 意图解析 | 置信度 | 典型流程 |
|---|---|---|---|---|
| 文本/语音 | `processInput(string)` | IntentResolver 三级链 | 0.0~1.0 | 完整 Plan Mode |
| 空间打点 | `processSpatialPoint(event)` | 直接构建 MissionGoal | 1.0（精确坐标） | IMMEDIATE 快速路径 |

### 4.2 IntentResolver (意图解析器)

**文件**: `packages/zho-ai/src/node/intent-resolver.ts`

**三级解析链**:

```
输入文本
    │
    ├─ Level 1: LocalIntentParser (规则+正则)
    │   ├─ confidence ≥ 0.85 → 直接采用
    │   └─ confidence < 0.85 → 进入 Level 2
    │
    ├─ Level 2: Ollama LLM (本地大模型)
    │   ├─ 调用 AIService.parseIntent()
    │   ├─ 若 LLM 结果 > 本地结果 → 采用 LLM
    │   └─ 若 LLM 不可用/失败 → 回退
    │
    └─ Level 3: 本地结果兜底
        └─ 无论置信度多低，始终返回结果
```

**实体提取策略**:

```
1. 从 intent.target 提取 → EntityRef
2. 正则扫描原始输入:
   - /机器狗|robot|dog[-_]?(\w+)/ → type: "robot"
   - /无人机|uav|drone[-_]?(\w+)/ → type: "uav"
   - /机器人|bot[-_]?(\w+)/       → type: "robot"
3. 默认推断: uav 动作 → uav-001, scene 动作 → ue5-scene
```

**任务分级规则**:

| 规则 | 优先级 | 结果 |
|---|---|---|
| 动作在 PLANNING_ACTIONS 集合中 | 1 | PLANNING |
| 多实体操作（targets > 1） | 2 | PLANNING |
| 低置信度（< 0.9） | 3 | PLANNING |
| 动作在 IMMEDIATE_ACTIONS 集合中 | 4 | IMMEDIATE |
| 输入包含规划关键词 | 5 | PLANNING |
| 默认 | 6 | IMMEDIATE |

### 4.3 PlanSynthesizer (计划合成器)

**文件**: `packages/zho-ai/src/node/planner/plan-synthesizer.ts`

**合成流水线**:

```
MissionGoal + EntityContext[]
    │
    ├─ Step 1: TaskDecomposer.decompose()
    │   └─ Ollama LLM 分解为 AtomicAction[]
    │
    ├─ Step 2: ConstraintSolver.solve()
    │   └─ 规则引擎校验每个步骤的约束
    │       ├─ 电量约束: battery >= estimatedCost
    │       ├─ 距离约束: totalDistance <= maxRange
    │       ├─ 速度约束: requiredSpeed <= maxSpeed
    │       └─ 能力约束: entity.capabilities ⊇ required
    │
    ├─ Step 3: ShadowProposer.propose()
    │   └─ 调用 UE5 Remote Control API 模拟路径
    │       ├─ 碰撞检测
    │       └─ 路径可行性验证
    │
    ├─ Step 4: 计算综合指标
    │   ├─ estimatedDuration = Σ step.expectedDuration
    │   ├─ estimatedEnergyCost = Σ actionCost(step.type)
    │   └─ confidence = goal.confidence - criticalFails*0.3 - warnings*0.05 - (!simPassed)*0.2
    │
    └─ Step 5: 打包 ProposedPlan
        └─ state = hasCriticalFailure ? 'FAILED' : 'PROPOSED'
```

**能耗模型**:

| 动作类型 | 消耗（电量百分比） |
|---|---|
| MOVE | 5% |
| TAKEOFF / LAND | 3% |
| SCAN | 2% |
| 其他 | 1% |

### 4.4 PlanExecutor (计划执行器)

**文件**: `packages/zho-core/src/executor/plan-executor.ts`

**执行流程**:

```
execute(planId, steps):
    state = EXECUTING
    
    for each step in steps:
        if abortRequested → ABORTED, return false
        
        // 1. 下发 ActionSignal → Zenoh
        publish("zho/device/{entity}/cmd", ActionSignal)
        
        // 2. 发布执行状态 → Zenoh (供 UI 监控)
        publish("zho/plan/{planId}/execution", status)
        
        // 3. 等待步骤完成
        waitForStepCompletion(step)
    
    state = COMPLETED
    return true
```

**ActionSignal 下发通道**:

```
PlanExecutor → Zenoh "zho/device/{targetEntity}/cmd"
                                    │
                                    ▼
                            机器人订阅并执行
                                    │
                                    ▼
                            Zenoh "zho/device/{entity}/feedback"
                                    │
                                    ▼
                            FeedbackMonitor 接收
```

### 4.5 执行监控三件套

**FeedbackMonitor**: 订阅 `zho/device/*/feedback`，收集 FeedbackReport

**DeviationDetector**: 对比 actualPose vs expectedPose，计算偏差

```
偏差分级:
    deviation < 0.5m  AND  timeDeviation < 2000ms  → ON_TRACK
    deviation < 2.0m  AND  timeDeviation < 5000ms  → MINOR_DEVIATION
    deviation < 5.0m  OR   timeDeviation < 10000ms → MAJOR_DEVIATION
    其他                                            → ANOMALY
```

**ReplanTrigger**: MAJOR_DEVIATION 或 ANOMALY 时生成 ReplanRequest → 回到 PlanSynthesizer

---

## 5. 算法块设计

### 5.1 空间打点快速路径

```
processSpatialPoint(event):
    1. 坐标转换: UE5(cm) → 内部(m): x/100, y/100, z/100
    2. 目标匹配:
       if event.targetEntity → 使用指定实体
       else → resolveNearestEntity():
           遍历 ContextIndexer 中所有 entityType 匹配的实体
           按欧几里得距离排序，取最近的
    3. 构建 MissionGoal: type=IMMEDIATE, action="move", confidence=1.0
    4. 直接进入 PlanExecutor.execute() (跳过审批)
    5. 估算移动时间: distance / min(maxSpeed, 1.5) * 1000ms
```

### 5.2 Coze 工作流节点映射

| Coze 节点 | IDE 实现体 | 输入 | 输出 |
|---|---|---|---|
| Node 1: Intent | IntentResolver.resolve() | 人的元数据（文本/语音） | MissionGoal |
| Node 2: Context | ContextIndexer.getContext() | MissionGoal.targets | EntityContext[] |
| Node 3: Plan | PlanSynthesizer.synthesize() | MissionGoal + Contexts | ProposedPlan |
| Node 4: Gate | Coze Suspended Node | ProposedPlan | PlanDecision |
| Node 5: Execute | PlanExecutor.execute() | ApprovedPlan | boolean |
| Node 6: Monitor | FeedbackMonitor + DeviationDetector | FeedbackReport | ReplanRequest? |

---

## 6. 数据结构

### 6.1 核心数据类型

**MissionGoal** (意图解析输出):

```typescript
interface MissionGoal {
    id: string;
    type: 'IMMEDIATE' | 'PLANNING';
    action: string;               // "patrol", "move", "inspect"
    targets: EntityRef[];         // [{id: "dog-A", type: "robot"}]
    location?: GeoPoint;          // {x, y, z}
    params: Record<string, any>;
    confidence: number;           // 0.0 ~ 1.0
    rawInput: string;
    timestamp: number;
}
```

**ProposedPlan** (计划合成输出):

```typescript
interface ProposedPlan {
    id: string;
    missionGoalId: string;
    confidence: number;
    steps: AtomicAction[];
    constraints: ConstraintCheck[];
    shadowSimResult?: ShadowSimResult;
    estimatedDuration: number;    // ms
    estimatedEnergyCost: number;  // 0.0 ~ 1.0
    state: PlanState;
    createdAt: number;
    modifiedAt?: number;
}
```

**AtomicAction** (原子动作):

```typescript
interface AtomicAction {
    seq: number;
    type: string;                 // "MOVE", "SCAN", "WAIT", "PICK"
    targetEntity: string;
    params: Record<string, any>;
    expectedDuration: number;     // ms
    preconditions?: string[];
    postconditions?: string[];
}
```

**PlanDecision** (审批决策):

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

**SpatialPointEvent** (空间打点):

```typescript
interface SpatialPointEvent {
    source: 'ring' | 'controller' | 'mouse' | 'touch' | 'gaze';
    point: GeoPoint;
    hitActor?: string;
    hitNormal?: GeoPoint;
    targetEntity?: string;
    targetEntityType?: string;
    timestamp: number;
}
```

### 6.2 Zenoh Topic 映射

```typescript
const PlanTopics = {
    proposed:        (planId) => `zho/plan/${planId}/proposed`,
    decision:        (planId) => `zho/plan/${planId}/decision`,
    execution:       (planId) => `zho/plan/${planId}/execution`,
    feedback:        (planId) => `zho/plan/${planId}/feedback`,
    replan:          (planId) => `zho/plan/${planId}/replan`,
    shadow:          (planId) => `zho/plan/${planId}/shadow`,
    contextSnapshot: (entityId) => `zho/context/${entityId}/snapshot`,
    spatialPoint:    'zho/input/spatial/point',
};
```

---

## 7. 接口契约

### 7.1 对外暴露接口

| 接口 | 消费模块 | 说明 |
|---|---|---|
| `PlanModeOrchestrator.processInput()` | 前端 TaskPanel | 文本输入处理 |
| `PlanModeOrchestrator.processSpatialPoint()` | 能力 4 (事件) | 空间打点处理 |
| `PlanModeOrchestrator.onStateChange` | 前端 TaskPanel | 状态变化通知 |
| `PlanModeOrchestrator.getCurrentPlan()` | 能力 5 | 当前计划（用于绩效分析） |
| `PlanExecutor.onExecutionEvent` | 前端 TaskPanel / 能力 5 | 执行进度事件 |
| `PlanExecutor.getStatus()` | 前端 TaskPanel | 执行状态查询 |

### 7.2 依赖的上游接口

| 上游模块 | 接口 | 说明 |
|---|---|---|
| 能力 1 (ContextIndexer) | `getContext(entityIds)` | 获取实体上下文 |
| 能力 1 (ContextIndexer) | `getAllContexts()` | 空间打点目标匹配 |
| 能力 2 (UESceneController) | `moveActor()` | 影子推演 |
| 能力 4 (ZenohClient) | `publish()` | 下发 ActionSignal |
| 能力 4 (ZenohClient) | `subscribe()` | 订阅 FeedbackReport |
| 能力 4 (CoreBackend) | `onSpatialPoint` | 空间打点事件 |
| Ollama (本地 LLM) | HTTP API | 意图解析、任务分解 |
| Coze (本地工作流) | HTTP API | 工作流编排、Suspended Node |

---

## 8. 数据流转

### 8.1 文本输入完整流

```mermaid
sequenceDiagram
    participant User as 操作员
    participant TaskPanel as TaskPanelWidget
    participant Orch as Orchestrator
    participant IR as IntentResolver
    participant LLM as Ollama_LLM
    participant CI as ContextIndexer
    participant PS as PlanSynthesizer
    participant TD as TaskDecomposer
    participant CS as ConstraintSolver
    participant SP as ShadowProposer
    participant DG as DecisionGate
    participant PE as PlanExecutor
    participant Zenoh as Zenoh_Bus
    participant Robot as 机器人

    User->>TaskPanel: "让机器狗A巡检3号仓库"
    TaskPanel->>Orch: processInput(text)
    
    Orch->>IR: resolve(text)
    IR->>IR: LocalParser.parse() → confidence=0.7
    IR->>LLM: parseIntent(text) → confidence=0.9
    IR-->>Orch: MissionGoal{type:PLANNING, action:"inspect"}
    
    Orch->>CI: getContext(["dog-A"])
    CI-->>Orch: EntityContext[]{pose, battery:0.62, ...}
    
    Orch->>PS: synthesize(goal, contexts)
    PS->>TD: decompose() → AtomicAction[3]
    PS->>CS: solve() → ConstraintCheck[2]
    PS->>SP: propose() → ShadowSimResult{passed:true}
    PS-->>Orch: ProposedPlan{confidence:0.85}
    
    Orch->>DG: submitForApproval(plan)
    DG->>TaskPanel: 显示审批 UI
    User->>DG: 点击"批准"
    DG-->>Orch: PlanDecision{APPROVE}
    
    Orch->>PE: execute(planId, steps)
    loop 每个步骤
        PE->>Zenoh: publish("zho/device/dog-A/cmd", ActionSignal)
        Zenoh->>Robot: 接收指令
        Robot->>Zenoh: publish("zho/device/dog-A/feedback")
        PE->>TaskPanel: 更新进度
    end
    PE-->>Orch: true
    
    Orch->>TaskPanel: COMPLETED
```

### 8.2 空间打点快速流

```mermaid
sequenceDiagram
    participant Ring as 指环
    participant UE5 as UE5
    participant Core as ZhoCoreBackend
    participant Orch as Orchestrator
    participant CI as ContextIndexer
    participant PE as PlanExecutor
    participant Zenoh as Zenoh_Bus
    participant Dog as 机器狗

    Ring->>UE5: 指环打点
    UE5->>Core: WS: spatial_point{x,y,z}
    Core->>Orch: onSpatialPoint → processSpatialPoint()
    
    Orch->>Orch: convertUE5ToInternal(point)
    Orch->>CI: getAllContexts()
    Orch->>Orch: resolveNearestEntity() → "dog-A"
    Orch->>Orch: 构建 MissionGoal{IMMEDIATE, "move", confidence:1.0}
    
    Orch->>PE: execute("spatial-xxx", [MOVE step])
    PE->>Zenoh: publish("zho/device/dog-A/cmd")
    Zenoh->>Dog: MOVE 指令
    PE-->>Orch: true
    
    Note over Orch: 全程 < 200ms (不含物理移动)
```

---

## 9. 配置与扩展点

### 9.1 配置项

| 配置 | 默认值 | 说明 |
|---|---|---|
| `intentResolver.localConfidenceThreshold` | `0.85` | 本地解析置信度阈值 |
| `intentResolver.immediateConfidenceThreshold` | `0.9` | IMMEDIATE 分级阈值 |
| `intentResolver.enableLLMFallback` | `true` | 启用 LLM 兜底 |
| `executor.stepTimeout` | `30000` (ms) | 单步执行超时 |
| `deviation.minorThreshold` | `2.0` (m) | MINOR 偏差阈值 |
| `deviation.majorThreshold` | `5.0` (m) | MAJOR 偏差阈值 |
| `replan.maxRetries` | `3` | 最大重规划次数 |
| `spatial.ue5Scale` | `100.0` | UE5→内部坐标缩放因子 |
| `spatial.defaultSpeed` | `1.5` (m/s) | 默认移动速度 |

### 9.2 扩展点

#### 新增意图动作

在 `LocalIntentParser` 中添加规则：

```typescript
// 添加新的意图模式
PATTERNS.push({
    regex: /(?:配送|deliver)\s*到\s*(.+)/,
    action: 'deliver',
    extractParams: (match) => ({ destination: match[1] })
});
```

#### 新增原子动作类型

在 `TaskDecomposer` 中扩展分解逻辑：

```typescript
// 新增 DELIVER 动作支持
case 'deliver':
    actions.push(
        { seq: 0, type: 'PICK', ... },
        { seq: 1, type: 'MOVE', ... },
        { seq: 2, type: 'DROP', ... }
    );
```

#### 自定义约束规则

在 `ConstraintSolver` 中注册新约束：

```typescript
solver.addRule({
    name: 'weather_constraint',
    check: (step, ctx) => {
        if (step.type === 'MOVE' && ctx.weather === 'storm') {
            return { passed: false, severity: 'CRITICAL', message: '暴风天气禁止室外移动' };
        }
        return { passed: true, severity: 'INFO', message: 'OK' };
    }
});
```

#### 替换 LLM Provider

通过 Inversify 绑定替换 AIService 实现：

```typescript
bind(AIService).to(CustomLLMService).inSingletonScope();
// 或
bind(AIService).to(CozeAPIService).inSingletonScope();
```

---

*文档版本: 1.0*
*所属: K3 自研 IDE 详细设计*
*关联: [system-overview-design.md](../system-overview-design.md) 第 3.3 节*
*关联: [spatial-input-detailed-design.md](../spatial-input-detailed-design.md)*
