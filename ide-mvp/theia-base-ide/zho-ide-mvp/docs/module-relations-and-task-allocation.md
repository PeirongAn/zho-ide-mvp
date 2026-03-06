# 模块关系与人机任务分配算法接入指南

> 版本：1.0 | 日期：2026-03-02 | 基于 zho-ide-mvp 当前代码

---

## 一、模块全景图

系统由 12 个核心包组成，分为 **基础设施层**、**中间服务层**、**UI 应用层** 三个层级。

```
                    ┌─────────────────────────────────────────┐
                    │            Applications                  │
                    │   browser (Web) / electron (桌面启智平台)  │
                    └─────────────────┬───────────────────────┘
                                      │ 依赖所有 packages
    ┌─────────────────────────────────┼────────────────────────────────────┐
    │                                 │  UI 应用层                         │
    │                                 │                                    │
    │  ┌──────────┐  ┌────────────┐  │  ┌─────────────┐  ┌────────────┐  │
    │  │ left-    │  │ right-     │  │  │ zho-task-   │  │ zho-perf-  │  │
    │  │ metadata │  │ workflow   │  │  │ panel       │  │ panel      │  │
    │  │ 人机物元数据│  │ 任务编排    │  │  │ 任务中心     │  │ 绩效评估    │  │
    │  └──────┬───┘  └──┬──┬─────┘  │  └──┬──┬──────┘  └──┬──┬──────┘  │
    │         │         │  │        │     │  │             │  │          │
    ├─────────┼─────────┼──┼────────┼─────┼──┼─────────────┼──┼──────────┤
    │         │         │  │  中间服务层   │  │             │  │          │
    │         │    ┌────┘  │        │  ┌──┘  │        ┌────┘  │          │
    │         │    │       │        │  │     │        │       │          │
    │         │  ┌─▼───────▼──┐  ┌─▼──▼─────▼──┐  ┌─▼───────▼──┐      │
    │         │  │ zho-node-  │  │   zho-ai     │  │ zho-log-   │      │
    │         │  │ panel      │  │ AI 服务       │  │ panel      │      │
    │         │  │ 人机物描述   │  │ 意图/规划/推演 │  │ 聚合日志    │      │
    │         │  └──────┬─────┘  └──────┬───────┘  └──────┬─────┘      │
    │         │         │               │                 │             │
    ├─────────┼─────────┼───────────────┼─────────────────┼─────────────┤
    │         │         │    基础设施层   │                 │             │
    │         │    ┌────┴───────────────┴─────────────────┴──┐          │
    │         └────►           zho-core                      ◄──────────┤
    │              │  Zenoh · WebSocket · Agent · 调度 · 注册  │          │
    │              └─────────────────┬───────────────────────┘          │
    │                                │                                  │
    │  独立模块: zho-ue-panel · zho-harmonyos · zho-cli · bottom-norm   │
    └────────────────────────────────┼──────────────────────────────────┘
                                     │
                    ┌────────────────┼─────────────────────┐
                    │           外部系统                     │
                    │  Zenoh Router · UE5 · Coze · Ollama   │
                    └───────────────────────────────────────┘
```

---

## 二、模块依赖矩阵

| 模块 | 层级 | 依赖 | 被依赖 | 核心职责 |
|------|------|------|--------|---------|
| **zho-core** | 基础设施 | — | 全部 | Zenoh 通信、WebSocket 桥接、节点注册、Agent 调度、任务上下文管理 |
| **zho-node-panel** | 中间服务 | zho-core | right-workflow, zho-task-panel, zho-perf-panel | 人机物实体管理、事件分发中枢、泳道视图 |
| **zho-ai** | 中间服务 | zho-core | zho-task-panel | 意图解析、任务规划、约束求解、影子推演、Coze/Ollama 对接 |
| **zho-log-panel** | 中间服务 | zho-core | — | 日志聚合与展示 |
| **right-workflow** | UI 应用 | zho-core, zho-node-panel | — | 可视化工作流设计 + 运行态监控 |
| **zho-task-panel** | UI 应用 | zho-core, zho-ai, zho-node-panel | — | AI 对话交互、任务队列、计划审批 |
| **zho-perf-panel** | UI 应用 | zho-core, zho-node-panel | — | 绩效仪表盘（9 种可视化组件） |
| **left-metadata** | UI 应用 | zho-core | — | 人机物元数据面板（iframe） |
| **bottom-norm** | UI 应用 | zho-core | — | 绩效指标面板（iframe） |
| **zho-ue-panel** | 独立 | zho-core | — | UE5 数字孪生视口（Pixel Streaming） |
| **zho-harmonyos** | 独立 | — | — | HarmonyOS 构建/部署 |
| **zho-cli** | 独立 | — | — | 命令行工具 |

---

## 三、人·机·物三元模型

### 3.1 概念定义

系统将所有参与实体统一抽象为三类：

```typescript
type EntityCategory = 'human' | 'machine' | 'object';

const CATEGORY_LABELS = {
    human:   '人',    // 操作员、指挥员、NPC
    machine: '机',    // 无人机(UAV)、无人车(UGV)、机器人
    object:  '物',    // 场景道具、传感器、补给点
};
```

### 3.2 实体数据结构

每个实体通过 `EntityMeta` 描述基本信息，通过 `EntityProfile` 描述能力画像：

```
EntityMeta（基本信息）              EntityProfile（能力画像）
┌─────────────────────┐           ┌─────────────────────────┐
│ id: "uav-001"       │           │ entityId: "uav-001"     │
│ name: "侦察无人机"    │           │ category: "machine"     │
│ category: "machine"  │           │ capabilities:           │
│ position: {x,y,z}   │           │   - locomotion/fly      │
│ state: "IDLE"        │           │   - sensor/camera       │
│ capabilities: [...]  │           │   - sensor/lidar        │
└─────────────────────┘           │ constraints:            │
                                  │   maxSpeed: 15          │
                                  │   maxRange: 2000        │
                                  └─────────────────────────┘
```

### 3.3 实体类型自动映射

`zho-node-panel` 提供 `toEntityCategory()` 将具体类型映射到三元分类：

| 输入类型 | 映射到 | 分类 |
|---------|--------|------|
| character, player, npc | human | 人 |
| robot, uav, ugv, drone, vehicle, mech | machine | 机 |
| prop, item, pickup | object | 物 |

### 3.4 实体在各模块中的流转

```
外部设备/UE5                              前端各面板
    │                                        ▲
    │ Zenoh: zho/entity/registry             │ WebSocket 推送
    │ Zenoh: zho/entity/{id}/state           │
    ▼                                        │
┌────────────────────────────────────────────┴──────┐
│                    zho-core (后端)                  │
│                                                    │
│  NodeRegistry ──► CentralRegistry                  │
│       │                  │                         │
│       │           ContextIndexer                   │
│       │           (能力/位置/状态快照)               │
│       │                  │                         │
│       ▼                  ▼                         │
│  WebSocketServer ◄── 统一推送 entity_update         │
│       │                                            │
└───────┼────────────────────────────────────────────┘
        │
        ▼
┌───────────────┐  ┌────────────────┐  ┌────────────────┐
│ zho-node-panel│  │ zho-perf-panel │  │ right-workflow  │
│ 实体列表/泳道  │  │ 实体绩效图表    │  │ 工作流实体绑定   │
└───────────────┘  └────────────────┘  └────────────────┘
```

---

## 四、模块间通信协议体系

### 4.1 三层通信架构

```
  前端模块                    后端模块                    外部系统
┌────────┐              ┌────────────┐              ┌──────────┐
│ React  │◄──Theia──►  │ zho-core   │◄──Zenoh──►  │ UE5/设备  │
│ Widget │   RPC/Event  │ zho-ai     │              │ 模拟器    │
│        │              │            │◄──HTTP──►   │ Coze     │
│        │◄──WebSocket─►│ WS Server  │              │ Ollama   │
└────────┘    :8081     └────────────┘              └──────────┘
```

### 4.2 Zenoh 主题结构（与人机物相关）

```
zho/
├── entity/
│   ├── registry                         # 实体注册/注销
│   ├── {entityId}/state                 # 实体状态（位姿、电量、行为状态）
│   ├── {entityId}/event                 # 实体事件（碰撞、到达、异常）
│   ├── {entityId}/control/path          # 路径控制命令
│   └── {entityId}/control/teleport      # 传送命令
├── workflow/
│   ├── catalog                          # 工作流目录广播
│   ├── register                         # 工作流注册
│   └── {wfId}/definition                # 工作流 DAG 定义
├── agent/
│   ├── request                          # Agent 任务请求
│   ├── intent                           # 意图解析结果
│   ├── workflow/select                  # Agent 选择的工作流
│   ├── execution/{execId}/event         # 执行节点事件
│   └── execution/{execId}/complete      # 执行完成
├── plan/
│   ├── {planId}/proposed                # 提议计划
│   ├── {planId}/decision                # 审批决策
│   ├── {planId}/execution               # 执行状态
│   ├── {planId}/feedback                # 执行反馈
│   └── {planId}/replan                  # 重规划请求
├── context/
│   ├── {entityId}/snapshot              # 实体上下文快照
│   └── query                            # 上下文查询
└── input/
    └── spatial/point                    # 空间打点（UE5→IDE）
```

### 4.3 WebSocket 消息协议（任务分配相关）

| 方向 | 消息类型 | 说明 |
|------|---------|------|
| C→S | `run_workflow` | 发起工作流执行 `{workflowId, input}` |
| C→S | `workflow_decision` | 审批决策 `{executionId, decision: 'approve'|'reject'}` |
| S→C | `workflow_interrupt` | 需要人工审批 `{executionId, interruptData}` |
| S→C | `workflow_node` | 节点执行事件 `{nodeId, status}` |
| S→C | `workflow_complete` | 工作流完成 |
| S→C | `workflow_automation_event` | 自动化等级变更（毕业/降级） |
| S→C | `task_context_event` | 任务上下文全生命周期事件 |

---

## 五、现有任务分配机制

### 5.1 任务上下文（TaskContext）

`TaskContext` 是任务全生命周期的核心数据结构，定义在 `zho-core/src/common/task-context.ts`：

```
TaskContext
├── id / taskType / taskName           # 任务标识
├── phase                              # 生命周期阶段（见下方状态机）
├── entities: TaskEntity[]             # 参与实体（含角色：主/辅/观察者）
├── input                              # 任务输入参数
├── planResult                         # 规划结果
├── decision: TaskDecision             # 审批决策记录
├── execution: TaskExecution           # 执行状态与进度
├── allocation: AllocationRecord       # ★ 人机分配记录
├── contextFeatures                    # 上下文特征（供学习使用）
├── dashboardConfig                    # 绩效仪表盘配置
└── suggestions: TaskSuggestion[]      # AI 建议
```

### 5.2 任务阶段状态机

```
created ──► planning ──► awaiting_approval ──► approved ──► executing ──► completed
                               │                                 │
                               ▼                                 ▼
                           rejected                           failed
```

### 5.3 当前分配目标类型（AllocationTarget）

```typescript
type AllocationTarget = 'human' | 'machine' | 'collaborative';
```

- **human**：全人工执行，机器辅助
- **machine**：全自动执行，人工监督
- **collaborative**：人机协同，关键节点需人工决策

### 5.4 分配记录（AllocationRecord）

```typescript
interface AllocationRecord {
    overallAllocation: AllocationTarget;       // 整体分配策略
    humanInterventions: InterventionRecord[];  // 人工介入记录
    machineSteps: StepRecord[];                // 机器执行步骤记录
}
```

### 5.5 自动化等级追踪（AutomationTracker）

`AutomationTracker` 实现了从 **人在环 (HITL)** 到 **人在环外 (HOTL)** 的渐进升级：

```
HITL (Human-In-The-Loop)        HOTL (Human-On-The-Loop)
  每次执行都需人工审批       ──►     自动执行，异常时通知人工
        │                                    │
        │  连续成功 >= graduationThreshold     │  失败时降级
        └────────────────────────────────────┘
```

核心逻辑（`automation-tracker.ts`）：
- `shouldAutoApprove(workflowId)`: 根据当前自动化等级决定是否自动批准
- `markCompleted()`: 记录成功，达到阈值时触发 `graduated` 事件
- `markFailed()`: 记录失败，触发 `demoted` 事件降级

### 5.6 审批决策引擎（ApprovalDecisionEngine）

支持三种策略：

| 策略 | 行为 |
|------|------|
| `always` | 始终需要人工审批 |
| `never` | 始终自动通过 |
| `auto` | 由 LLM 评估风险后决策（基于 Coze `approvalDecisionWorkflowId`） |

---

## 六、人机任务分配算法接入方案

### 6.1 接入架构概览

任务分配算法作为 **决策层** 嵌入到 `zho-core` 后端，位于任务创建和执行之间：

```
                    用户/AI 发起任务
                          │
                          ▼
              ┌───────────────────────┐
              │  TaskContextManager   │  创建 TaskContext
              └───────────┬───────────┘
                          │
                          ▼
              ┌───────────────────────┐
              │  ★ TaskAllocator      │  人机任务分配算法（新增模块）
              │                       │
              │  输入：                │
              │   - 任务模板/约束      │
              │   - 实体能力画像       │
              │   - 历史执行数据       │
              │   - 上下文特征         │
              │                       │
              │  输出：                │
              │   - AllocationTarget   │
              │   - 子任务分解与指派    │
              │   - 审批策略推荐       │
              └───────────┬───────────┘
                          │
                          ▼
              ┌───────────────────────┐
              │  ApprovalDecision     │  审批决策
              │  Engine               │
              └───────────┬───────────┘
                          │
                          ▼
              ┌───────────────────────┐
              │  WorkflowRouter /     │  执行工作流
              │  AgentCore            │
              └───────────────────────┘
```

### 6.2 推荐接入位置

在 `zho-core/src/node/` 下新增 `task-allocator.ts`，与现有模块协作：

```
zho-core/src/node/
├── task-context-manager.ts      # 任务上下文管理（已有）
├── task-allocator.ts            # ★ 人机任务分配算法（新增）
├── approval-decision-engine.ts  # 审批决策引擎（已有）
├── automation-tracker.ts        # 自动化等级追踪（已有）
├── workflow-registry.ts         # 工作流注册表（已有）
├── workflow-router.ts           # 工作流路由（已有）
├── agent-core.ts                # Agent 调度核心（已有）
├── task-history-store.ts        # 任务历史存储（已有）
└── task-similarity-matcher.ts   # 任务相似度匹配（已有）
```

### 6.3 接口设计

```typescript
// ===== task-allocator.ts =====

import { TaskContext, AllocationTarget, TaskTemplate } from '../common/task-context';
import { EntityProfile } from '../common/task-context';

/**
 * 分配决策结果
 */
interface AllocationDecision {
    /** 整体分配策略 */
    overallTarget: AllocationTarget;

    /** 子任务指派方案 */
    assignments: SubTaskAssignment[];

    /** 推荐的审批策略 */
    suggestedApprovalMode: 'always' | 'never' | 'auto';

    /** 决策置信度 (0~1) */
    confidence: number;

    /** 决策依据/说明 */
    reasoning: string;
}

/**
 * 子任务指派
 */
interface SubTaskAssignment {
    /** 子任务/步骤标识 */
    stepId: string;

    /** 分配给谁执行 */
    assignee: 'human' | 'machine';

    /** 指定的实体 ID（如具体哪台无人机） */
    entityId?: string;

    /** 分配理由 */
    reason: string;
}

/**
 * 分配算法输入上下文
 */
interface AllocationContext {
    /** 任务模板 */
    template: TaskTemplate;

    /** 任务输入参数 */
    input: Record<string, unknown>;

    /** 可用实体的能力画像 */
    availableEntities: EntityProfile[];

    /** 历史同类任务的分配记录 */
    historicalAllocations?: AllocationRecord[];

    /** 当前自动化等级 */
    automationLevel: 'hitl' | 'hotl';

    /** 环境/场景上下文特征 */
    contextFeatures: Record<string, unknown>;
}

/**
 * 任务分配器接口
 */
interface ITaskAllocator {
    /**
     * 根据任务上下文决定人机分配方案
     */
    allocate(context: AllocationContext): Promise<AllocationDecision>;

    /**
     * 基于执行反馈更新分配策略（在线学习）
     */
    updateFromFeedback(
        taskContextId: string,
        outcome: 'success' | 'partial' | 'failed',
        actualAllocation: AllocationRecord
    ): Promise<void>;
}
```

### 6.4 与现有模块的集成点

#### 集成点 1：TaskContextManager — 任务创建时调用分配

```typescript
// task-context-manager.ts 中的修改
class TaskContextManager {
    private allocator: ITaskAllocator;

    async createTask(template: TaskTemplate, input: Record<string, unknown>): Promise<TaskContext> {
        // 1. 收集可用实体
        const entities = this.contextIndexer.getAvailableEntities();

        // 2. 调用分配算法
        const decision = await this.allocator.allocate({
            template,
            input,
            availableEntities: entities,
            historicalAllocations: this.historyStore.getSimilar(template.taskType),
            automationLevel: this.automationTracker.getLevel(template.id),
            contextFeatures: this.contextIndexer.getSceneFeatures(),
        });

        // 3. 将分配结果写入 TaskContext
        const taskContext: TaskContext = {
            // ...
            allocation: {
                overallAllocation: decision.overallTarget,
                humanInterventions: [],
                machineSteps: [],
            },
            contextFeatures: { allocationDecision: decision },
        };

        return taskContext;
    }
}
```

#### 集成点 2：AgentCore — Agent 调度时参考分配结果

```typescript
// agent-core.ts 中的修改
class AgentCore {
    async process(request: AgentRequest): Promise<AgentAction> {
        // ... LLM 选择工作流后 ...
        const decision = taskContext.contextFeatures.allocationDecision as AllocationDecision;

        if (decision.overallTarget === 'human') {
            // 通知人工操作员接管
            return { type: 'ask_user', message: '此任务建议由人工执行' };
        }

        if (decision.overallTarget === 'collaborative') {
            // 按子任务指派分步执行
            for (const assignment of decision.assignments) {
                if (assignment.assignee === 'human') {
                    this.emitEvent(requestId, 'approval_needed', `步骤 ${assignment.stepId} 需要人工操作`);
                }
            }
        }

        // machine: 全自动执行工作流
        return this.dispatchWorkflow(requestId, selectedWorkflow, params);
    }
}
```

#### 集成点 3：AutomationTracker — 执行完成后反馈

```typescript
// automation-tracker.ts 中的修改
class AutomationTracker {
    markCompleted(executionId: string, output?: Record<string, unknown>): void {
        // ... 现有逻辑 ...

        // 将执行结果反馈给分配算法
        this.allocator.updateFromFeedback(
            exec.taskContextId,
            'success',
            exec.allocationRecord
        );
    }
}
```

#### 集成点 4：zho-ai PlanModeOrchestrator — 规划时参考分配

```typescript
// plan-mode-orchestrator.ts
class PlanModeOrchestrator {
    async planMission(goal: MissionGoal): Promise<ProposedPlan> {
        // 获取分配决策
        const allocation = await this.allocator.allocate({...});

        // 在计划步骤中标注每步的执行者
        const steps = this.planner.decompose(goal).map(step => ({
            ...step,
            executor: allocation.assignments.find(a => a.stepId === step.seq)?.assignee
        }));

        return { steps, ... };
    }
}
```

### 6.5 数据流全景

```
                         ┌──────────────────────────┐
                         │   workflow-registry.json   │
                         │   任务模板 + 能力要求        │
                         └────────────┬───────────────┘
                                      │
            ┌─────────────────────────┼──────────────────────────┐
            │                         │                          │
            ▼                         ▼                          ▼
   ┌─────────────────┐    ┌──────────────────┐     ┌────────────────────┐
   │ ContextIndexer  │    │ TaskHistory      │     │ AutomationTracker  │
   │ 实体能力/状态快照 │    │ Store            │     │ 自动化等级          │
   │                 │    │ 历史分配记录       │     │                    │
   └────────┬────────┘    └────────┬─────────┘     └──────────┬─────────┘
            │                      │                          │
            └──────────────────────┼──────────────────────────┘
                                   │
                                   ▼
                       ┌───────────────────────┐
                       │   ★ TaskAllocator     │
                       │                       │
                       │  算法策略（可插拔）：    │
                       │  · 规则引擎            │
                       │  · 约束优化 (OR)       │
                       │  · 强化学习 (RL)       │
                       │  · LLM 推理            │
                       │                       │
                       └───────────┬───────────┘
                                   │
                    ┌──────────────┼──────────────┐
                    │              │              │
                    ▼              ▼              ▼
          AllocationTarget   Assignments   ApprovalPolicy
          (human/machine/   (子任务指派)   (审批策略推荐)
           collaborative)
                    │              │              │
                    └──────────────┼──────────────┘
                                   │
                                   ▼
                          ┌─────────────────┐
                          │   TaskContext    │  写入分配结果
                          │   .allocation   │
                          └─────────────────┘
                                   │
                    ┌──────────────┼──────────────┐
                    │              │              │
                    ▼              ▼              ▼
           ┌──────────┐  ┌──────────────┐  ┌──────────────┐
           │ AgentCore│  │ Approval     │  │ Performance  │
           │ 调度执行  │  │ Engine 审批  │  │ Panel 绩效   │
           └──────────┘  └──────────────┘  └──────────────┘
```

### 6.6 分配算法策略建议

系统已有的 `AllocationTarget` 和 `AllocationRecord` 为算法提供了标准接口，推荐按以下方式实现可插拔策略：

#### 策略 1：基于规则的分配（适合 MVP）

```typescript
class RuleBasedAllocator implements ITaskAllocator {
    async allocate(ctx: AllocationContext): Promise<AllocationDecision> {
        // 规则 1：无可用机器实体 → 人工
        if (!ctx.availableEntities.some(e => e.category === 'machine')) {
            return { overallTarget: 'human', ... };
        }

        // 规则 2：HOTL 等级 + 高成功率 → 全自动
        if (ctx.automationLevel === 'hotl') {
            return { overallTarget: 'machine', ... };
        }

        // 规则 3：任务模板默认分配
        return { overallTarget: ctx.template.defaultAllocation, ... };
    }
}
```

#### 策略 2：基于约束优化的分配

```typescript
class ConstraintBasedAllocator implements ITaskAllocator {
    async allocate(ctx: AllocationContext): Promise<AllocationDecision> {
        // 1. 构建约束集：实体能力 ⊇ 任务需求
        // 2. 目标函数：最小化人工介入 + 最大化成功概率
        // 3. 求解器输出最优指派
    }
}
```

#### 策略 3：基于 LLM 的分配（与现有 Coze 集成）

```typescript
class LLMAllocator implements ITaskAllocator {
    async allocate(ctx: AllocationContext): Promise<AllocationDecision> {
        const prompt = this.buildAllocationPrompt(ctx);
        const result = await this.cozeLlm.queryJSON<AllocationDecision>(
            prompt, JSON.stringify(ctx)
        );
        return result;
    }
}
```

### 6.7 Zenoh 主题扩展（可选）

如需将分配决策广播到外部系统，建议扩展以下主题：

```
zho/
└── allocation/
    ├── {taskId}/decision        # 分配决策结果
    ├── {taskId}/feedback        # 执行反馈（供在线学习）
    └── policy/update            # 分配策略更新通知
```

### 6.8 工作流注册表扩展

在 `workflow-registry.json` 中为每个工作流增加分配相关配置：

```json
{
    "id": "7610608537433014272",
    "name": "路径规划",
    "applicableEntityTypes": ["machine"],
    "automationLevel": "hitl",
    "graduationThreshold": 5,
    "allocationConfig": {
        "defaultTarget": "collaborative",
        "requiredCapabilities": ["locomotion"],
        "humanRoles": ["审批路径安全性", "设置途经点"],
        "machineRoles": ["计算最优路径", "执行导航"],
        "riskLevel": "medium"
    }
}
```

---

## 七、面板布局与人机交互流

### 7.1 IDE 面板布局

```
┌─────────────┬──────────────────────────┬─────────────────┐
│   LEFT      │         MAIN             │     RIGHT       │
│             │                          │                 │
│ ┌─────────┐ │  ┌────────────────────┐  │ ┌─────────────┐│
│ │人机物描述│ │  │                    │  │ │ 任务编排     ││
│ │实体列表  │ │  │  UE5 数字孪生视口   │  │ │ (DAG 设计)  ││
│ │泳道时间线│ │  │                    │  │ │             ││
│ ├─────────┤ │  │  路径可视化          │  │ ├─────────────┤│
│ │人机物    │ │  │  实体运动            │  │ │ 任务中心    ││
│ │元数据    │ │  │  空间打点            │  │ │ AI 对话     ││
│ │         │ │  │                    │  │ │ 计划审批     ││
│ └─────────┘ │  └────────────────────┘  │ └─────────────┘│
├─────────────┴──────────────────────────┴─────────────────┤
│                        BOTTOM                            │
│ ┌─────────────┐ ┌────────────┐ ┌──────────────────────┐ │
│ │ 绩效仪表盘   │ │ 聚合日志    │ │ 绩效指标              │ │
│ │ 人机分配统计  │ │            │ │                      │ │
│ └─────────────┘ └────────────┘ └──────────────────────┘ │
└──────────────────────────────────────────────────────────┘
```

### 7.2 人机协同典型场景

以"为无人机规划巡逻路径"为例：

```
① 用户在 UE5 视口中空间打点 (zho/input/spatial/point)
   或在任务中心输入 "让 uav-001 巡逻 A 区域"
                    │
                    ▼
② zho-ai IntentResolver 解析意图
   MissionGoal: { action: "patrol", targets: ["uav-001"], location: {A区域} }
                    │
                    ▼
③ ★ TaskAllocator 决定人机分配
   输入：uav-001 能力画像 + 巡逻任务模板 + 历史成功率
   输出：collaborative（路径规划机器做，安全审批人工做）
                    │
                    ▼
④ AgentCore 选择"巡逻"工作流
   Coze 执行路径规划 → 返回巡逻路点
                    │
                    ▼
⑤ 工作流中断 → workflow_interrupt
   right-workflow 面板弹出审批界面
   人工审批路径安全性
                    │
                    ▼
⑥ 审批通过 → 下发路径到 UE5 执行
   zho/entity/uav-001/control/path
                    │
                    ▼
⑦ 实时反馈 → FeedbackMonitor 监控偏差
   偏差超限 → ReplanTrigger 重规划
                    │
                    ▼
⑧ 任务完成 → AllocationRecord 记录
   AutomationTracker 累计成功次数
   达到阈值 → 自动化升级（下次可自动批准）
```

---

## 八、接入检查清单

### 8.1 核心代码文件

| 文件 | 作用 | 接入时需关注 |
|------|------|------------|
| `zho-core/src/common/task-context.ts` | 任务上下文类型定义 | AllocationTarget, AllocationRecord, TaskTemplate |
| `zho-core/src/node/agent-core.ts` | Agent 调度核心 | process() 中嵌入分配逻辑 |
| `zho-core/src/node/automation-tracker.ts` | 自动化等级追踪 | shouldAutoApprove(), graduated/demoted 事件 |
| `zho-core/src/node/task-context-manager.ts` | 任务上下文管理 | createTask() 中调用分配器 |
| `zho-core/src/node/task-history-store.ts` | 历史数据存储 | 为分配算法提供训练数据 |
| `zho-core/src/node/task-similarity-matcher.ts` | 相似度匹配 | 复用历史分配决策 |
| `zho-node-panel/src/common/protocol.ts` | 实体类型与能力定义 | EntityCategory, EntityCapabilityInfo |
| `zho-ai/src/common/plan-protocol.ts` | 规划协议 | EntityContext, EntityConstraints |
| `configs/workflow-registry.json` | 工作流注册配置 | applicableEntityTypes, automationLevel |

### 8.2 接入步骤概要

1. **定义接口**：在 `zho-core/src/common/` 中新增 `task-allocator-protocol.ts`，定义 `ITaskAllocator` 接口和相关类型
2. **实现算法**：在 `zho-core/src/node/` 中新增 `task-allocator.ts`，实现具体分配策略
3. **注入依赖**：在 `zho-core-backend-module.ts` 中注册 `ITaskAllocator` 为 Inversify 服务
4. **集成 TaskContextManager**：在任务创建流程中调用分配器
5. **集成 AgentCore**：在工作流调度时参考分配结果
6. **集成 AutomationTracker**：在执行完成后反馈给分配器
7. **扩展 UI**：在 `zho-perf-panel` 中增加人机分配统计可视化
8. **扩展配置**：在 `workflow-registry.json` 中增加分配相关配置字段

---

## 九、术语表

| 术语 | 英文 | 含义 |
|------|------|------|
| 人 | Human | 操作员、指挥员等人类参与者 |
| 机 | Machine | 无人机、机器人等自主设备 |
| 物 | Object | 场景中的静态/被动实体（道具、传感器等） |
| HITL | Human-In-The-Loop | 人在环：每个关键决策都需人工参与 |
| HOTL | Human-On-The-Loop | 人在环外：自动执行，异常时通知人工 |
| 毕业机制 | Graduation | 连续成功执行达到阈值后自动化等级升级 |
| 审批门控 | Decision Gate | 工作流中断点，等待人工或自动审批 |
| 影子推演 | Shadow Simulation | 在虚拟环境中模拟执行以验证计划可行性 |
| DAG | Directed Acyclic Graph | 有向无环图，工作流的底层表示 |
| ZEP | Zenoh Entity Protocol | 基于 Zenoh 的实体通信标准协议 |
| TaskContext | 任务上下文 | 单次任务从创建到完成的全生命周期数据容器 |

---

# 第二部分：问题分析与开发计划

> 基于 2026-03-02 讨论笔记整理，逐条分析现状、差距和实施方案。

---

## 十、问题逐项分析

### 问题 1：如何扩展任务字段（算法）

**现状**：

`TaskContext` 设计上已预留了可扩展性：
- `TaskType` 使用 `(string & {})` 联合类型，新任务类型无需改枚举
- `input`、`planResult`、`contextFeatures` 使用 `Record<string, unknown>` 泛化
- `TaskTemplate.inputSchema` 用 `FieldSchema` 描述字段元信息

```typescript
// 当前支持的字段类型
type FieldSchema = {
    type: 'string' | 'number' | 'position' | 'entity_ref' | 'json';
    label: string;
    required?: boolean;
};
```

**差距**：

1. **缺少算法专用字段**：`AllocationRecord` 只记录 `humanInterventions` 和 `machineSteps`，没有记录分配算法的决策过程（置信度、特征权重、策略类型等）
2. **缺少运行时指标**：任务执行过程中缺少算法需要的实时指标（人工响应延迟、机器执行效率、资源利用率）
3. **TaskSimilarityMatcher 特征有限**：目前只用 `taskType`、`entities.category`、`contextFeatures` 中的数值做匹配，缺少对能力匹配度、历史分配策略效果的综合评估

**方案 — 扩展 TaskContext 和 AllocationRecord**：

```typescript
// ===== task-context.ts 扩展 =====

interface AllocationDecisionMeta {
    /** 使用的算法/策略名称 */
    strategy: 'rule_based' | 'constraint_optimization' | 'rl' | 'llm' | string;
    /** 决策置信度 */
    confidence: number;
    /** 候选方案（含未选中的） */
    candidates?: Array<{
        target: AllocationTarget;
        score: number;
        reason: string;
    }>;
    /** 输入特征快照（便于回溯和学习） */
    featureSnapshot: Record<string, unknown>;
    /** 算法耗时 ms */
    latencyMs: number;
}

interface AllocationRecord {
    overallAllocation: AllocationTarget;
    humanInterventions: InterventionRecord[];
    machineSteps: StepRecord[];
    // ★ 新增
    decisionMeta?: AllocationDecisionMeta;
    /** 人工实际响应延迟统计 */
    humanResponseStats?: {
        avgLatencyMs: number;
        maxLatencyMs: number;
        interventionCount: number;
    };
    /** 机器执行效率统计 */
    machineEfficiencyStats?: {
        completionRate: number;
        avgStepDurationMs: number;
        deviationCount: number;
    };
}

// ===== TaskTemplate 扩展 =====

interface TaskTemplate {
    // ... 现有字段 ...
    // ★ 新增：算法所需的任务特征声明
    allocationFeatures?: {
        /** 任务风险等级 */
        riskLevel: 'low' | 'medium' | 'high' | 'critical';
        /** 时间敏感度 */
        timeSensitivity: 'relaxed' | 'normal' | 'urgent';
        /** 所需最低能力集 */
        requiredCapabilities: string[];
        /** 人机协同模式偏好 */
        preferredAllocation: AllocationTarget;
        /** 允许的最大自动化等级 */
        maxAutomationLevel: 'hitl' | 'hotl' | 'full_auto';
    };
}
```

---

### 问题 1.1：protocol.ts + WS → protobuf + RPC？

**现状**：

| 层 | 当前实现 | 状态 |
|------|---------|------|
| 协议定义 | `proto/schema.proto` 已有完整 protobuf 定义 | 已完成 |
| 编解码器 | `ProtoHelper` 类支持 encode/decode | 已完成 |
| WebSocket | JSON 格式传输，binary 消息直接透传 | 主要通道 |
| Theia RPC | `/services/zho-core`、`/services/zho-plan` | 已有 |
| Zenoh | JSON 或 protobuf 均可 | 混合使用 |

**差距**：

1. `handleWebSocketMessage` 全部按 JSON 解析，未利用已有的 protobuf 定义
2. 高频消息（心跳 3s/次、实体状态更新、路径点流）JSON 序列化开销大
3. 前端 → 后端没有类型安全的 RPC 接口，全靠 WebSocket `type` 字符串分发

**方案 — 渐进式迁移**：

```
阶段 1（短期）：高频消息 protobuf 化
  - 心跳 (Heartbeat)、实体状态 (EntityState)、路径点 (Waypoint)
  - WebSocket 增加 binary 消息路由：按首字节 message type ID 分发
  - 前端 ProtoHelper 镜像实现（浏览器端 protobufjs）

阶段 2（中期）：RPC 接口规范化
  - 将 WebSocket 的 request-response 模式消息迁移到 Theia RPC
    例如：get_nodes, get_entities, plan_path, run_workflow
  - WebSocket 保留纯 pub/sub 场景（实时推送）

阶段 3（长期）：全面 protobuf
  - Zenoh 消息统一 protobuf 编码
  - WebSocket 仅保留 protobuf binary
  - JSON 降级为调试/兼容通道
```

**迁移路径图**：

```
当前:  前端 ──JSON/WS──► 后端 ──JSON/Zenoh──► 设备
        │                  │
        │                  │  已有但未接入
        │               [ProtoHelper]
        │               [schema.proto]
        │                  │
目标:  前端 ──Proto/WS──► 后端 ──Proto/Zenoh──► 设备
        │──Theia RPC──► 后端（请求-响应类消息）
```

---

### 问题 2 + 5.2：如何把"学习"到的东西变为 RUNTIME，在云/边缘端部署

**现状**：

学习数据的积累路径已存在：
```
任务执行 → TaskContextManager.completeTask()
         → TaskHistoryStore.append()
         → ~/.zho-ide/task-history.json（最多 500 条 FIFO）
         → TaskSimilarityMatcher.findSimilar()（基于历史做建议）
```

但是：
1. 历史数据仅做本地文件持久化，无导出/导入/同步接口
2. `TaskSimilarityMatcher` 是基于规则的相似度匹配，不是真正的学习模型
3. 没有模型训练、导出、部署的流程

**"学习到 Runtime"的完整路径**：

```
┌─────────────────────────────────────────────────────────┐
│                    训练阶段（IDE 内）                      │
│                                                         │
│  TaskHistoryStore ──► 特征提取 ──► 模型训练               │
│  (500条历史记录)       │              │                   │
│                       │         ┌────┴─────┐            │
│                       │         │ 训练产物   │            │
│                       │         │ · 决策树   │            │
│                       │         │ · RL 策略  │            │
│                       │         │ · LLM 微调 │            │
│                       │         └────┬─────┘            │
│                       │              │                   │
│                       ▼              ▼                   │
│                  AllocationModel (序列化产物)              │
│                  · model.json / model.onnx               │
│                  · policy-weights.bin                    │
│                  · feature-config.json                   │
└───────────────────────┬─────────────────────────────────┘
                        │ 导出
                        ▼
┌─────────────────────────────────────────────────────────┐
│                Runtime 阶段（可部署）                      │
│                                                         │
│  AllocationRuntime                                      │
│  ├── 输入：EntityProfile[] + TaskTemplate + 上下文        │
│  ├── 推理：加载 model → predict(features)                │
│  └── 输出：AllocationDecision                            │
│                                                         │
│  部署形态：                                               │
│  ┌────────┐  ┌────────────┐  ┌────────────────────┐    │
│  │ IDE 内  │  │ 边缘端      │  │ 云端               │    │
│  │ 本地推理 │  │ WASM/ONNX  │  │ Coze Workflow /   │    │
│  │ (TS/JS) │  │ 轻量推理    │  │ 微服务 API         │    │
│  └────────┘  └────────────┘  └────────────────────┘    │
└─────────────────────────────────────────────────────────┘
```

**实施方案**：

```typescript
// ===== allocation-runtime.ts (新增) =====

interface AllocationModel {
    /** 模型 ID */
    id: string;
    /** 模型版本 */
    version: number;
    /** 训练样本数 */
    trainedOnSamples: number;
    /** 模型类型 */
    type: 'decision_tree' | 'rl_policy' | 'llm_prompt' | 'rule_set';
    /** 序列化的模型数据 */
    payload: string | ArrayBuffer;
    /** 特征配置（哪些 contextFeatures 作为输入） */
    featureConfig: {
        features: Array<{ name: string; type: 'numeric' | 'categorical'; weight: number }>;
        normalizers: Record<string, { min: number; max: number }>;
    };
    /** 训练时间 */
    trainedAt: number;
    /** 验证指标 */
    metrics: { accuracy: number; f1: number; avgLatencyMs: number };
}

interface AllocationRuntime {
    /** 加载模型 */
    loadModel(model: AllocationModel): Promise<void>;
    /** 推理 */
    predict(features: Record<string, unknown>): Promise<AllocationDecision>;
    /** 导出为可部署格式 */
    exportForEdge(): Promise<{ format: 'onnx' | 'wasm' | 'json'; data: ArrayBuffer }>;
    /** 导出为 Coze 工作流参数 */
    exportForCoze(): Promise<{ workflowId: string; promptTemplate: string }>;
}
```

**云/边缘部署策略**：

| 部署形态 | 适用场景 | 技术方案 | 延迟 |
|---------|---------|---------|------|
| **IDE 内本地** | 开发/调试 | TypeScript 直接推理 | < 5ms |
| **边缘端** | 无网络/低延迟场景 | ONNX Runtime / WASM | < 10ms |
| **云端** | 复杂推理/大模型 | Coze Workflow + LLM | 100~500ms |
| **混合** | 生产环境 | 边缘快速决策 + 云端兜底 | 自适应 |

---

### 问题 2.2：人的能力、机的能力如何在任务规则中定义 → 工作流？

**现状**：

能力定义分散在两处，结构相似但独立：
```
zho-core/task-context.ts     →  EntityCapability { id, type, name, params }
zho-node-panel/protocol.ts   →  EntityCapabilityInfo { id, type, name, params }
```

`WorkflowRouter` 对人的处理很粗糙：
```typescript
// workflow-router.ts 当前逻辑
route(entityCategory: EntityCategory): WorkflowDefinition[] {
    if (entityCategory === 'human') return [];  // 人不触发工作流！
    return this.registry.getForEntity(entityCategory);
}
```

`workflow-registry.json` 中 `applicableEntityTypes` 只有 `["machine"]`，人和物没有可用工作流。

**差距**：

1. "人的能力"没有形式化定义（指挥决策、审批、手动操控等）
2. 工作流只绑定实体类型（machine），未绑定具体能力
3. 没有"能力 → 任务 → 工作流"的匹配链

**方案 — 统一能力模型**：

```typescript
// ===== capability-model.ts (新增) =====

/**
 * 统一能力定义 — 人、机、物共用
 */
interface Capability {
    id: string;
    category: 'perception' | 'decision' | 'action' | 'communication';
    name: string;
    /** 能力提供者类型 */
    provider: EntityCategory;  // human | machine | object
    /** 能力参数 */
    params?: Record<string, unknown>;
    /** 能力等级 (0~1) */
    proficiency?: number;
}

/**
 * 能力目录 — 人机物各自的典型能力
 */
const CAPABILITY_CATALOG = {
    // ===== 人的能力 =====
    human: {
        'h.decision.approve':      { name: '审批决策',   category: 'decision' },
        'h.decision.command':      { name: '指挥调度',   category: 'decision' },
        'h.decision.risk_assess':  { name: '风险评估',   category: 'decision' },
        'h.action.manual_control': { name: '手动操控',   category: 'action' },
        'h.action.fire_authorize': { name: '开火授权',   category: 'decision' },
        'h.perception.situational':{ name: '态势感知',   category: 'perception' },
    },
    // ===== 机的能力 =====
    machine: {
        'm.perception.camera':     { name: '视觉感知',   category: 'perception' },
        'm.perception.lidar':      { name: '激光雷达',   category: 'perception' },
        'm.action.locomotion':     { name: '自主移动',   category: 'action' },
        'm.action.manipulate':     { name: '机械操作',   category: 'action' },
        'm.decision.path_plan':    { name: '路径规划',   category: 'decision' },
        'm.decision.target_detect':{ name: '目标识别',   category: 'decision' },
        'm.communication.relay':   { name: '通信中继',   category: 'communication' },
    },
    // ===== 物的能力 =====
    object: {
        'o.perception.sensor':     { name: '环境感知',   category: 'perception' },
        'o.communication.beacon':  { name: '信标定位',   category: 'communication' },
        'o.action.supply':         { name: '物资补给',   category: 'action' },
    },
};
```

**能力 → 工作流的匹配链**：

```
                     任务需求
                       │
                       ▼
            ┌──────────────────┐
            │  所需能力集        │  例: [目标识别, 开火授权, 自主移动]
            │  requiredCaps     │
            └────────┬─────────┘
                     │ 匹配
                     ▼
  ┌──────────────────────────────────────────┐
  │ 可用实体                                  │
  │                                          │
  │  机器狗-A: [视觉感知, 目标识别, 自主移动]   │  → 能执行 感知+移动
  │  指挥员-1: [审批决策, 开火授权, 态势感知]   │  → 能执行 授权+决策
  │                                          │
  └──────────────────────────────────────────┘
                     │
                     ▼
            ┌──────────────────┐
            │  TaskAllocator    │  将子任务分配给匹配能力的实体
            │                  │
            │  机器狗-A → 搜索目标 │
            │  指挥员-1 → 确认开火 │
            └────────┬─────────┘
                     │
                     ▼
            ┌──────────────────┐
            │  工作流 DAG       │  子任务 → 工作流节点
            │                  │
            │  [搜索] → [识别] → [请求授权] → [开火/撤退]
            │   (机)    (机)      (人审批)      (机)
            └──────────────────┘
```

**workflow-registry.json 扩展**：

```json
{
    "id": "fire_mission_001",
    "name": "目标搜索与开火",
    "requiredCapabilities": [
        "m.decision.target_detect",
        "m.action.locomotion",
        "h.action.fire_authorize"
    ],
    "applicableEntityTypes": ["machine", "human"],
    "allocationConfig": {
        "defaultTarget": "collaborative",
        "stepAllocations": [
            { "step": "搜索目标", "assignee": "machine", "requiredCap": "m.action.locomotion" },
            { "step": "目标识别", "assignee": "machine", "requiredCap": "m.decision.target_detect" },
            { "step": "开火授权", "assignee": "human",   "requiredCap": "h.action.fire_authorize" },
            { "step": "执行打击", "assignee": "machine", "requiredCap": "m.action.locomotion" }
        ]
    }
}
```

---

### 问题 3：新增场景 — 机器狗找到目标、请求开火授权

这是验证人机协同架构的理想场景，涉及完整的 人→机→人→机 闭环。

**场景端到端流程**：

```
┌───────────────────────────────────────────────────────────────────────┐
│                    "机器狗搜索目标并请求开火授权" 场景                     │
├───────────────────────────────────────────────────────────────────────┤
│                                                                       │
│  ① 指挥员（人）发出命令                                                │
│     任务中心输入："机器狗 A 前往 B 区搜索可疑目标"                        │
│     ↓                                                                 │
│  ② IntentResolver 解析意图                                            │
│     MissionGoal: { action: "search_and_engage",                       │
│                    targets: ["dog-A"], location: B区 }                 │
│     ↓                                                                 │
│  ③ ★ TaskAllocator 做人机分配                                         │
│     输入: dog-A 能力画像 + 指挥员能力 + 任务模板                        │
│     输出: collaborative                                               │
│       搜索/移动 → dog-A (machine)                                     │
│       目标确认 → dog-A (machine, 自动)                                 │
│       开火授权 → 指挥员 (human, 必须人工)                               │
│       执行打击 → dog-A (machine, 授权后)                               │
│     ↓                                                                 │
│  ④ AgentCore 选择并执行"搜索与打击"工作流                              │
│     ↓                                                                 │
│  ⑤ 工作流执行阶段 1：机器狗搜索                                        │
│     机器狗在 UE5 中移动到 B 区 → 实体状态: SEARCHING                    │
│     路径规划 → Zenoh: zho/entity/dog-A/control/path                   │
│     实时位姿更新 → 泳道视图 + 小地图                                    │
│     ↓                                                                 │
│  ⑥ 工作流执行阶段 2：目标识别                                          │
│     机器狗传感器检测到目标 → Zenoh: zho/entity/dog-A/event              │
│     {eventType: "target_detected", data: {confidence: 0.92, ...}}    │
│     ↓                                                                 │
│  ⑦ 工作流中断：请求开火授权 ★ 关键人机交互点                            │
│     workflow_interrupt → 右侧任务编排面板弹出审批界面                    │
│     展示：目标画面、置信度、机器狗状态、风险评估                          │
│     指挥员选择：[批准开火] [拒绝/撤退] [修改目标]                        │
│     ↓                                                                 │
│  ⑧ 决策记录                                                           │
│     TaskDecision: { decision: 'approve', decidedBy: 'human',          │
│                     latencyMs: 3200, reason: '目标确认' }              │
│     ↓                                                                 │
│  ⑨ 工作流继续：执行打击或撤退                                          │
│     审批通过 → 机器狗执行打击 → 状态: ENGAGING                          │
│     审批拒绝 → 机器狗撤退 → 状态: RETREATING                           │
│     ↓                                                                 │
│  ⑩ 任务完成 → 记录 AllocationRecord                                   │
│     humanInterventions: [{action:'fire_authorize', latencyMs:3200}]   │
│     machineSteps: [{搜索,✓}, {识别,✓}, {执行,✓}]                      │
│     AutomationTracker 累计成功次数                                     │
│     ↓                                                                 │
│  ⑪ 绩效面板更新                                                       │
│     人工审批延迟统计、机器执行效率、成功率趋势                            │
│                                                                       │
└───────────────────────────────────────────────────────────────────────┘
```

---

### 问题 3.1：机器狗掉下去了，应标注 "Dead"（红色）

**现状**：

实体状态枚举（`entity-snapshot.ts`）：
```typescript
type EntityState = 'IDLE' | 'MOVING' | 'WORKING' | 'STUCK' | 'ERROR' | 'CHARGING';
```

UI 状态渲染（`node-list.tsx`）：
```typescript
const stateLabels = {
    'IDLE':    { text: '空闲',   className: 'state-idle' },
    'WORKING': { text: '工作中', className: 'state-working' },
    'MOVING':  { text: '移动中', className: 'state-working' },
    'ERROR':   { text: '异常',   className: 'state-error' },
};
```

**差距**：
1. 缺少 `DEAD`、`DESTROYED`、`DISCONNECTED` 等终态
2. `entity-card.tsx` 中非 IDLE 状态统一用蓝色背景，未区分 ERROR/DEAD
3. `style.css` 中缺少 `.state-error`、`.state-dead` 的样式定义

**方案**：

```typescript
// entity-snapshot.ts 扩展
type EntityState = 'IDLE' | 'MOVING' | 'WORKING' | 'STUCK'
    | 'ERROR' | 'CHARGING'
    | 'DEAD' | 'DESTROYED' | 'DISCONNECTED';  // ★ 新增终态

// node-list.tsx 扩展
const stateLabels = {
    'IDLE':         { text: '空闲',   className: 'state-idle' },
    'WORKING':      { text: '工作中', className: 'state-working' },
    'MOVING':       { text: '移动中', className: 'state-working' },
    'ERROR':        { text: '异常',   className: 'state-error' },
    'STUCK':        { text: '卡住',   className: 'state-warning' },
    'CHARGING':     { text: '充电中', className: 'state-idle' },
    'DEAD':         { text: '失联',   className: 'state-dead' },     // ★
    'DESTROYED':    { text: '损毁',   className: 'state-dead' },     // ★
    'DISCONNECTED': { text: '断连',   className: 'state-warning' },  // ★
};

// style.css 新增
// .state-dead    → 红色背景 rgba(244, 67, 54, 0.3)，红色文字
// .state-warning → 橙色背景 rgba(255, 152, 0, 0.3)
// .state-error   → 红色边框 + 闪烁动画
```

---

### 问题 3.2：机器狗名字改正

**现状**：

- `displayName` 由实体注册消息的 `displayName` 字段或 `entityId` 决定
- 后端 `zho-core-backend-service.ts`: `displayName = msg.displayName || entityId`
- 前端 `node-panel-service.ts`: `mergeEntityUpdate` 可更新 `displayName`
- 当前无 UI 编辑 `displayName` 的入口

**方案**：

短期（快速修复）：
- 在 UE5/模拟器端修改注册消息的 `displayName` 字段

中期（IDE 内编辑）：
- 在 `entity-card.tsx` 增加名称编辑功能
- 通过 WebSocket 发送 `update_entity` 消息更新后端
- 后端广播 `entity_update` 通知所有面板刷新

---

### 问题 4：在 IDE 内部编辑 IDE（build IDE）

**现状**：

- 构建通过 `yarn build` / `scripts/rebuild.ps1` 在终端执行
- IDE 有完整的终端支持（Theia Terminal）
- 没有专门的"IDE 自构建"集成

**方案**：

```
阶段 1：IDE 内集成构建任务
  - 利用 Theia Task System 注册构建任务
  - .theia/tasks.json 定义 rebuild / rebuild-and-restart
  - 快捷键绑定

阶段 2：热重载开发模式
  - 前端 Webpack HMR（已有 webpack.config.js 基础）
  - 后端 TypeScript 增量编译 + 进程重启
  - rebuild.ps1 -Watch 已支持

阶段 3：IDE 自编辑
  - IDE 打开自身源码（workspace 指向 zho-ide-mvp/）
  - 编辑 → 增量编译 → 热重载预览
  - 类似 VS Code 的 Extension Development Host 模式
```

---

## 十一、开发计划

### Sprint 概览

```
Sprint 1 (1~2 周)：基础设施 + 紧急修复
  ├── P0: 实体状态可视化修复 (3.1, 3.2)
  ├── P1: TaskContext 字段扩展 (1)
  └── P1: 统一能力模型定义 (2.2)

Sprint 2 (2~3 周)：核心算法接入
  ├── P0: TaskAllocator 接口与规则引擎实现 (1, 2.2)
  ├── P1: "机器狗开火授权"场景开发 (3)
  └── P1: 工作流注册表能力匹配扩展

Sprint 3 (2~3 周)：协议优化 + Runtime
  ├── P1: 高频消息 protobuf 化 (1.1)
  ├── P1: TaskHistoryStore 导出/导入 (2)
  └── P2: AllocationRuntime 本地推理 (2, 5.2)

Sprint 4 (2~3 周)：部署与自构建
  ├── P2: Runtime 边缘端部署 (5.2)
  ├── P2: IDE 内构建任务集成 (4)
  └── P2: 绩效面板人机分配可视化
```

### 详细任务拆解

#### Sprint 1：基础设施 + 紧急修复

| # | 任务 | 涉及文件 | 预估 | 优先级 |
|---|------|---------|------|--------|
| 1.1 | 扩展 EntityState 枚举，增加 DEAD/DESTROYED/DISCONNECTED | `entity-snapshot.ts` | 0.5h | P0 |
| 1.2 | node-list.tsx 增加新状态的文案和样式类 | `node-list.tsx` | 1h | P0 |
| 1.3 | entity-card.tsx 按状态分色（红/橙/绿/蓝） | `entity-card.tsx`, `style.css` | 2h | P0 |
| 1.4 | style.css 补充 .state-dead, .state-warning, .state-error 样式 | `style.css` | 1h | P0 |
| 1.5 | 修改模拟器/UE5 端机器狗 displayName | 外部配置 | 0.5h | P0 |
| 1.6 | entity-card 增加名称编辑入口 | `entity-card.tsx`, WebSocket 协议 | 4h | P1 |
| 1.7 | 新增 `task-allocator-protocol.ts` 定义 ITaskAllocator 接口 | `zho-core/src/common/` | 2h | P1 |
| 1.8 | 扩展 AllocationRecord 增加 decisionMeta | `task-context.ts` | 1h | P1 |
| 1.9 | 扩展 TaskTemplate 增加 allocationFeatures | `task-context.ts` | 1h | P1 |
| 1.10 | 新增 `capability-model.ts` 统一能力定义 | `zho-core/src/common/` | 3h | P1 |
| 1.11 | 统一 EntityCapability 和 EntityCapabilityInfo | `task-context.ts`, `protocol.ts` | 2h | P1 |

#### Sprint 2：核心算法接入

| # | 任务 | 涉及文件 | 预估 | 优先级 |
|---|------|---------|------|--------|
| 2.1 | 实现 RuleBasedAllocator | `zho-core/src/node/task-allocator.ts` | 4h | P0 |
| 2.2 | TaskContextManager 集成 Allocator | `task-context-manager.ts` | 3h | P0 |
| 2.3 | AgentCore 集成分配决策 | `agent-core.ts` | 3h | P0 |
| 2.4 | AutomationTracker 增加反馈回调 | `automation-tracker.ts` | 2h | P0 |
| 2.5 | 新增 "搜索与打击" 工作流模板 | `workflow-registry.json` | 2h | P1 |
| 2.6 | Coze 工作流：搜索→识别→授权→执行 | Coze Studio | 4h | P1 |
| 2.7 | WorkflowRouter 支持人类实体和能力匹配 | `workflow-router.ts` | 3h | P1 |
| 2.8 | 右侧面板增强：开火授权审批 UI | `right-workflow` | 4h | P1 |
| 2.9 | 端到端测试：机器狗开火场景 | 测试脚本 | 4h | P1 |

#### Sprint 3：协议优化 + Runtime

| # | 任务 | 涉及文件 | 预估 | 优先级 |
|---|------|---------|------|--------|
| 3.1 | WebSocket binary 消息路由（message type ID 分发） | `websocket/server.ts` | 4h | P1 |
| 3.2 | 前端 ProtoHelper 实现（浏览器端 protobufjs） | 新增前端模块 | 4h | P1 |
| 3.3 | Heartbeat/EntityState 切换 protobuf | `zho-core-backend-service.ts` | 3h | P1 |
| 3.4 | TaskHistoryStore 增加 export/import API | `task-history-store.ts` | 3h | P1 |
| 3.5 | AllocationRuntime 接口定义 | `zho-core/src/common/` | 2h | P2 |
| 3.6 | 本地推理 Runtime（规则引擎序列化/反序列化） | `zho-core/src/node/` | 6h | P2 |
| 3.7 | AllocationModel 导出格式定义 | `zho-core/src/common/` | 2h | P2 |

#### Sprint 4：部署与自构建

| # | 任务 | 涉及文件 | 预估 | 优先级 |
|---|------|---------|------|--------|
| 4.1 | Runtime WASM 打包方案调研 | — | 4h | P2 |
| 4.2 | Coze 工作流版 Allocator（LLM 推理） | Coze Studio + `coze-protocol.ts` | 6h | P2 |
| 4.3 | .theia/tasks.json 构建任务定义 | `.theia/tasks.json` | 2h | P2 |
| 4.4 | 快捷键绑定 rebuild/restart | keybindings | 1h | P2 |
| 4.5 | 绩效面板：人机分配统计组件 | `zho-performance-panel` | 6h | P2 |
| 4.6 | 绩效面板：人工响应延迟 vs 机器执行效率对比图 | `zho-performance-panel` | 4h | P2 |

### 里程碑

```
M1 (Sprint 1 结束)：
  ✓ 实体状态可视化完善（Dead 红色标注）
  ✓ TaskContext 和能力模型扩展完成
  ✓ ITaskAllocator 接口定义完成

M2 (Sprint 2 结束)：
  ✓ 规则引擎分配算法上线
  ✓ "机器狗开火授权"场景可演示
  ✓ 人机协同完整闭环验证

M3 (Sprint 3 结束)：
  ✓ 高频消息性能优化（protobuf）
  ✓ 历史数据可导出
  ✓ 本地推理 Runtime 原型

M4 (Sprint 4 结束)：
  ✓ Runtime 可部署到边缘端
  ✓ IDE 自构建集成
  ✓ 绩效面板完善
```
