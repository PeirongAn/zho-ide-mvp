# 能力 6（横切关注点）：Coze 工作流规范 详细设计

> 定义 K3 IDE 中 Coze 工作流的本地部署方案、节点规范、IDE 集成接口、错误处理与可观测性。
> 本文档是能力 3（Plan Mode）和能力 5（绩效评估）的横切基础设施。

---

## 1. 模块概述

### 1.1 Coze 在 K3 IDE 中的定位

```
┌─────────────────── K3 IDE ───────────────────┐
│                                                │
│  能力 3 (Plan Mode)      能力 5 (绩效评估)      │
│       │                       │               │
│       └───────┬───────────────┘               │
│               ▼                               │
│  ┌────────────────────────┐                  │
│  │ Coze 工作流引擎 (本地)   │ ← 本文档定义      │
│  │                        │                  │
│  │ • Plan 工作流 (6 Node) │                  │
│  │ • 绩效工作流 (4 Node)  │                  │
│  └────────────────────────┘                  │
│               │                               │
│       调用 Ollama LLM (本地)                   │
│       调用 IDE 能力 (Zenoh/UE5/Registry)       │
└────────────────────────────────────────────────┘
```

### 1.2 职责边界

| 做什么 | 不做什么 |
|---|---|
| 定义工作流节点的输入/输出 JSON Schema | 不实现节点内部的业务逻辑（由各能力模块负责） |
| 定义 IDE ↔ Coze 的 HTTP API 集成协议 | 不修改 Coze 引擎本身 |
| 定义 Suspended Node 的暂停/恢复协议 | 不实现前端审批 UI（由能力 3 TaskPanel 负责） |
| 定义错误处理与重试策略 | 不实现 Zenoh 通信（由能力 4 负责） |
| 定义本地部署配置 | 不管理 Ollama 模型（由各能力模块配置） |

---

## 2. 本地部署方案

### 2.1 Coze Studio 本地部署

基于 Coze 开源的 **Coze Studio**（Apache 2.0），本地部署工作流编辑与执行引擎。

**部署架构**：

```
┌─────────────── 操作员工作站 ───────────────────┐
│                                                  │
│  ┌─ Docker Compose ──────────────────────────┐  │
│  │                                            │  │
│  │  ┌──────────────┐  ┌───────────────────┐  │  │
│  │  │ Coze Studio  │  │ PostgreSQL        │  │  │
│  │  │ (Web + API)  │  │ (工作流持久化)     │  │  │
│  │  │ :8888        │  │ :5432             │  │  │
│  │  └──────┬───────┘  └───────────────────┘  │  │
│  │         │                                  │  │
│  │  ┌──────▼───────┐                         │  │
│  │  │ Coze Runtime │ ← 工作流执行引擎         │  │
│  │  │ (API Server) │                         │  │
│  │  │ :8889        │                         │  │
│  │  └──────────────┘                         │  │
│  └────────────────────────────────────────────┘  │
│                                                  │
│  IDE 主进程 ──HTTP──→ Coze Runtime :8889          │
│  操作员浏览器 ──HTTP──→ Coze Studio :8888 (可选)   │
└──────────────────────────────────────────────────┘
```

**最低配置**：2C4G（Docker Compose 一键启动）

### 2.2 模型配置

Coze Studio 中的 LLM 节点对接本地 Ollama：

```yaml
# coze-studio/config/model-providers.yaml
providers:
  - id: ollama-local
    type: openai-compatible
    name: "本地 Ollama"
    base_url: "http://host.docker.internal:11434/v1"
    api_key: "ollama"     # Ollama 不需要真实 key
    models:
      - id: qwen2.5:7b
        name: "Qwen 2.5 7B"
        context_length: 32768
      - id: deepseek-r1:7b
        name: "DeepSeek R1 7B"
        context_length: 32768
```

### 2.3 IDE 启动集成

IDE 主进程负责管理 Coze 子进程生命周期：

```typescript
// packages/zho-core/src/coze/coze-process-manager.ts
export class CozeProcessManager {
    /** 启动 Coze Docker Compose */
    async start(): Promise<void> {
        await exec('docker compose -f coze-studio/docker-compose.yml up -d');
        await this.waitForHealthy('http://localhost:8889/health', 30000);
    }

    /** 停止 Coze */
    async stop(): Promise<void> {
        await exec('docker compose -f coze-studio/docker-compose.yml down');
    }

    /** 健康检查 */
    async isHealthy(): Promise<boolean> {
        const res = await fetch('http://localhost:8889/health');
        return res.ok;
    }
}
```

---

## 3. Coze API 集成协议

### 3.1 核心 API 端点

IDE 通过 HTTP 调用本地 Coze Runtime API：

| 端点 | 方法 | 说明 |
|---|---|---|
| `POST /v1/workflow/run` | POST | 同步执行工作流 |
| `POST /v1/workflow/stream_run` | POST | 流式执行工作流（SSE） |
| `POST /v1/workflow/resume` | POST | 恢复被暂停的工作流 |
| `GET /v1/workflow/run_histories/{execute_id}` | GET | 查询执行历史 |

### 3.2 执行工作流

**请求**：

```http
POST http://localhost:8889/v1/workflow/run
Authorization: Bearer {local_pat_token}
Content-Type: application/json

{
    "workflow_id": "plan_mode_workflow_001",
    "parameters": {
        "input": "让机器狗A巡检3号仓库",
        "context": { ... }
    },
    "is_async": false
}
```

**响应**：

```json
{
    "code": 0,
    "msg": "success",
    "data": {
        "execute_id": "exec-20260209-001",
        "output": "{\"plan_id\":\"plan-xxx\",\"steps\":[...],\"confidence\":0.85}",
        "execute_status": "Success",
        "cost": "1.2s"
    }
}
```

### 3.3 流式执行（SSE）

用于 Plan Mode 工作流，支持中间节点输出实时推送到 IDE 前端：

**请求**：

```http
POST http://localhost:8889/v1/workflow/stream_run
Authorization: Bearer {local_pat_token}
Content-Type: application/json

{
    "workflow_id": "plan_mode_workflow_001",
    "parameters": {
        "input": "让机器狗A巡检3号仓库"
    }
}
```

**SSE 事件流**：

```
event: node_start
data: {"node_id":"intent_resolver","node_name":"意图解析","status":"running"}

event: node_output
data: {"node_id":"intent_resolver","output":{"goal":{"action":"patrol","confidence":0.92}}}

event: node_start
data: {"node_id":"context_indexer","node_name":"上下文聚合","status":"running"}

event: node_output
data: {"node_id":"context_indexer","output":{"contexts":[{"entityId":"dog-A","battery":0.85}]}}

event: interrupt
data: {"interrupt_type":"question","node_id":"decision_gate","data":{"plan":{"id":"plan-xxx","steps":[...]}}}

(工作流在此暂停，等待 resume)
```

### 3.4 恢复暂停的工作流（Decision Gate）

当工作流执行到 **Question 节点**（即 Decision Gate / Suspended Node）时，Coze 会中断执行并返回 `interrupt` 事件。IDE 收集操作员决策后调用 `resume` 恢复：

**请求**：

```http
POST http://localhost:8889/v1/workflow/resume
Authorization: Bearer {local_pat_token}
Content-Type: application/json

{
    "workflow_id": "plan_mode_workflow_001",
    "execute_id": "exec-20260209-001",
    "interrupt_type": "question",
    "parameters": {
        "decision": "APPROVE",
        "operator": "op-001",
        "reason": "",
        "modified_params": {}
    }
}
```

**响应（继续 SSE 流）**：

```
event: node_output
data: {"node_id":"decision_gate","output":{"decision":"APPROVE"}}

event: node_start
data: {"node_id":"plan_executor","node_name":"计划执行","status":"running"}

event: node_output
data: {"node_id":"plan_executor","output":{"executed":true}}

event: workflow_complete
data: {"execute_id":"exec-20260209-001","status":"Success","output":{...}}
```

---

## 4. 工作流定义

### 4.1 Plan Mode 工作流（6 节点）

**工作流 ID**: `plan_mode_workflow_001`

```
┌─────────┐   ┌──────────┐   ┌──────────┐   ┌──────────┐   ┌──────────┐   ┌──────────┐
│  Start   │→ │ Node 1   │→ │ Node 2   │→ │ Node 3   │→ │ Node 4   │→ │ Node 5   │
│          │   │ 意图解析  │   │ 上下文    │   │ 任务规划  │   │ 决策门控  │   │ 执行监控  │
│          │   │ (Plugin)  │   │ (Plugin) │   │ (LLM)    │   │(Question)│   │ (Plugin) │
└─────────┘   └──────────┘   └──────────┘   └──────────┘   └──────────┘   └──────────┘
```

#### Node 1: 意图解析 (Plugin Node)

| 属性 | 值 |
|---|---|
| **节点类型** | Plugin (调用 IDE IntentResolver) |
| **节点 ID** | `intent_resolver` |
| **输入 Schema** | 见下方 |
| **输出 Schema** | 见下方 |
| **调用方式** | HTTP POST → IDE `/api/intent/resolve` |
| **超时** | 5000ms |
| **重试** | 1 次 |

**输入**:
```json
{
    "raw_input": "string — 操作员原始文本",
    "operator_id": "string — 操作员 ID",
    "timestamp": "number — 时间戳"
}
```

**输出**:
```json
{
    "goal": {
        "id": "string",
        "type": "IMMEDIATE | PLANNING",
        "action": "string",
        "targets": [{"id": "string", "type": "string"}],
        "location": {"x": 0, "y": 0, "z": 0},
        "confidence": 0.92,
        "raw_input": "string"
    }
}
```

**短路条件**: 若 `goal.type == "IMMEDIATE"` → 跳过 Node 2-4，直接进入 Node 5

#### Node 2: 上下文聚合 (Plugin Node)

| 属性 | 值 |
|---|---|
| **节点类型** | Plugin (调用 IDE ContextIndexer) |
| **节点 ID** | `context_indexer` |
| **调用方式** | HTTP POST → IDE `/api/context/query` |
| **超时** | 2000ms |

**输入**: `{ "entity_ids": ["dog-A"] }` (从 Node 1 的 targets 提取)

**输出**:
```json
{
    "contexts": [{
        "entityId": "dog-A",
        "entityType": "robot",
        "pose": {"x": 10.2, "y": 5.1, "z": 0, "yaw": 90},
        "battery": 0.85,
        "state": "IDLE",
        "constraints": {"maxSpeed": 1.5, "maxRange": 3000}
    }]
}
```

#### Node 3: 任务规划 (LLM Node)

| 属性 | 值 |
|---|---|
| **节点类型** | LLM (调用 Ollama) |
| **节点 ID** | `generative_planner` |
| **模型** | `qwen2.5:7b` (通过 Coze 模型配置) |
| **Temperature** | 0.3 (低随机性，确保计划稳定) |
| **Max Tokens** | 4096 |

**System Prompt**:
```
你是一个机器人任务规划专家。根据任务目标和实体上下文，生成一个原子动作序列。

输出格式（JSON）:
{
  "steps": [
    {"seq": 0, "type": "MOVE|SCAN|WAIT|PICK|DROP", "targetEntity": "设备ID",
     "params": {...}, "expectedDuration": 毫秒数}
  ],
  "constraints_check": [
    {"name": "约束名", "passed": true/false, "severity": "INFO|WARNING|CRITICAL", "message": "说明"}
  ],
  "estimated_duration": 总时长毫秒,
  "confidence": 0.0-1.0
}

规则:
- MOVE 动作需包含 targetX/Y/Z 参数
- 每个步骤的 expectedDuration 需考虑设备 maxSpeed
- 检查电量约束: 总能耗不超过当前电量
- 检查距离约束: 总移动距离不超过 maxRange
```

**User Prompt** (由 Coze 自动拼接 Node 1+2 输出):
```
任务目标: {{node1.goal}}
实体上下文: {{node2.contexts}}
```

**输出**: 标准 JSON → 映射为 `ProposedPlan`

#### Node 4: 决策门控 (Question Node)

| 属性 | 值 |
|---|---|
| **节点类型** | Question (Coze 内置暂停节点) |
| **节点 ID** | `decision_gate` |
| **中断类型** | `question` |
| **暂停行为** | 工作流暂停，返回 `interrupt` 事件给 IDE |
| **恢复方式** | IDE 调用 `POST /v1/workflow/resume` |
| **超时** | 300000ms (5 分钟，操作员审批超时) |

**中断时发送给 IDE 的数据**:
```json
{
    "interrupt_type": "question",
    "node_id": "decision_gate",
    "data": {
        "plan": { /* ProposedPlan 完整内容 */ },
        "prompt": "请审批以下计划",
        "options": ["APPROVE", "MODIFY", "REJECT"]
    }
}
```

**恢复时 IDE 传回的数据**:
```json
{
    "decision": "APPROVE | MODIFY | REJECT",
    "operator": "op-001",
    "reason": "可选说明",
    "modified_params": { /* MODIFY 时的修改参数 */ }
}
```

**分支逻辑**:
- `APPROVE` → 进入 Node 5 执行
- `MODIFY` → 回到 Node 3 重新规划（携带 modified_params）
- `REJECT` → 跳到 End 节点，返回拒绝结果

#### Node 5: 执行监控 (Plugin Node)

| 属性 | 值 |
|---|---|
| **节点类型** | Plugin (调用 IDE PlanExecutor) |
| **节点 ID** | `plan_executor` |
| **调用方式** | HTTP POST → IDE `/api/plan/execute` |
| **超时** | 600000ms (10 分钟，长时间执行) |

**输入**:
```json
{
    "plan_id": "plan-xxx",
    "steps": [ /* AtomicAction[] */ ]
}
```

**输出**:
```json
{
    "executed": true,
    "final_status": "COMPLETED | FAILED",
    "steps_completed": 3,
    "steps_total": 3,
    "duration_ms": 45000
}
```

### 4.2 绩效生成工作流（4 节点）

**工作流 ID**: `perf_dashboard_workflow_001`

```
┌─────────┐   ┌──────────┐   ┌──────────┐   ┌──────────┐
│  Start   │→ │ Node 1   │→ │ Node 2   │→ │ Node 3   │
│          │   │ 指标推理  │   │ 数据绑定  │   │ 发布配置  │
│          │   │ (LLM)    │   │ (Code)   │   │ (Plugin) │
└─────────┘   └──────────┘   └──────────┘   └──────────┘
```

#### Node 1: 指标推理 (LLM Node)

| 属性 | 值 |
|---|---|
| **模型** | `qwen2.5:7b` |
| **Temperature** | 0.5 |

**System Prompt**: 参见 module5-performance.md §4.2 MetricInferenceEngine.buildPrompt()

**输出**: `{ "metrics": [...], "layout": "grid-2x2" }`

#### Node 2: 数据绑定 (Code Node)

将 LLM 输出的指标名称映射为具体的 Zenoh Topic 和 UI 组件：

```javascript
// Coze Code Node (JavaScript)
function main(params) {
    const metrics = params.metrics;
    const panels = metrics.map((m, idx) => ({
        component: m.component,
        props: {
            label: m.label,
            dataSource: resolveDataSource(m.metric_name, params.task_context),
            field: m.field || undefined,
            thresholds: m.thresholds || undefined,
        },
        priority: idx + 1,
    }));

    return {
        taskId: params.task_context.planId || 'idle',
        trigger: params.task_context.trigger,
        layout: params.layout,
        panels: panels,
        timestamp: Date.now(),
    };
}

function resolveDataSource(metricName, ctx) {
    const mapping = {
        'coverage': 'zho/metrics/coverage',
        'battery': `zho/device/${ctx.entityId}/state`,
        'eta': 'zho/metrics/eta',
        'deviation': 'zho/metrics/deviation',
        'online_count': 'zho/metrics/online-count',
        'utilization': 'zho/metrics/utilization',
        'autonomy_level': 'zho/metrics/autonomy-level',
    };
    return mapping[metricName] || `zho/metrics/${metricName}`;
}
```

#### Node 3: 发布配置 (Plugin Node)

调用 IDE 接口发布 DashboardSpec 到 Zenoh：

**调用**: HTTP POST → IDE `/api/dashboard/publish`
**输入**: Node 2 的完整 DashboardSpec JSON
**输出**: `{ "published": true }`

---

## 5. IDE 侧 Coze 客户端

### 5.1 CozeWorkflowClient

**文件**: `packages/zho-core/src/coze/coze-workflow-client.ts`（新增）

```typescript
export interface WorkflowRunResult {
    executeId: string;
    output: any;
    status: 'Success' | 'Fail' | 'Running' | 'Interrupted';
    cost?: string;
}

export interface WorkflowInterrupt {
    interruptType: 'question';
    nodeId: string;
    data: any;
}

@injectable()
export class CozeWorkflowClient {
    protected baseUrl: string = 'http://localhost:8889';
    protected token: string;

    /** 同步执行工作流 */
    async run(workflowId: string, params: Record<string, any>): Promise<WorkflowRunResult>;

    /** 流式执行工作流（返回 AsyncGenerator） */
    async *streamRun(workflowId: string, params: Record<string, any>):
        AsyncGenerator<WorkflowEvent>;

    /** 恢复暂停的工作流 */
    async resume(
        workflowId: string,
        executeId: string,
        interruptType: string,
        params: Record<string, any>
    ): Promise<WorkflowRunResult>;

    /** 查询执行历史 */
    async getRunHistory(workflowId: string, executeId: string): Promise<WorkflowRunResult>;
}
```

### 5.2 IDE Plugin Endpoint（供 Coze 回调）

Coze 的 Plugin 节点需要 HTTP 端点来调用 IDE 能力。IDE 在启动时注册以下端点：

```typescript
// packages/zho-core/src/coze/coze-plugin-endpoints.ts

/** IDE 为 Coze Plugin 节点暴露的 HTTP 端点 */
const ENDPOINTS = {
    /** Node 1: 意图解析 */
    '/api/intent/resolve': async (req) => {
        const goal = await intentResolver.resolve(req.body.raw_input);
        return { goal };
    },

    /** Node 2: 上下文查询 */
    '/api/context/query': async (req) => {
        const contexts = contextIndexer.getContext(req.body.entity_ids);
        return { contexts };
    },

    /** Node 5: 计划执行 */
    '/api/plan/execute': async (req) => {
        const result = await planExecutor.execute(req.body.plan_id, req.body.steps);
        return { executed: result };
    },

    /** 绩效: 发布仪表板配置 */
    '/api/dashboard/publish': async (req) => {
        await zenohClient.publish('zho/dashboard/config', JSON.stringify(req.body));
        return { published: true };
    },
};
```

端口复用 Theia 后端 (`:3000`)，通过 Express 中间件挂载。

---

## 6. 错误处理

### 6.1 错误分级

| 级别 | 场景 | 处理策略 |
|---|---|---|
| **L1 可恢复** | 单个 Plugin 节点超时 | 自动重试 1 次 |
| **L2 可降级** | LLM 节点输出格式错误 | 使用 Code 节点做 JSON 修复/兜底 |
| **L3 可降级** | Coze Runtime 不可用 | 回退到 IDE 内置 TypeScript 编排 |
| **L4 致命** | 工作流定义缺失 | 抛出异常，通知操作员 |

### 6.2 Coze 不可用时的降级路径

```
CozeWorkflowClient.run() 失败
    │
    ├─ 重试 1 次（间隔 2s）
    │
    ├─ 仍失败 → 切换到 TypeScript 内置编排
    │   │
    │   ├─ Plan Mode: PlanModeOrchestrator.processInput()
    │   │   (已有完整 TypeScript 实现，不依赖 Coze)
    │   │
    │   └─ 绩效: MetricInferenceEngine.fallbackGenerate()
    │       (规则兜底，不依赖 LLM)
    │
    └─ 记录降级日志 → zho/log/coze-fallback
```

**关键设计**: IDE 的 TypeScript 模块是**完整可独立运行**的，Coze 是**增强层而非必需层**。Coze 不可用时，所有功能仍可通过 TypeScript 实现体工作，只是失去了可视化编排和 Suspended Node 的天然暂停能力。

### 6.3 LLM 节点输出修复

```javascript
// Coze Code Node: LLM 输出后置处理
function sanitizeLLMOutput(raw) {
    // 1. 提取 JSON 块（LLM 可能包裹在 markdown ```json...```）
    const jsonMatch = raw.match(/```json\s*([\s\S]*?)\s*```/) || raw.match(/\{[\s\S]*\}/);
    if (!jsonMatch) return { error: 'no_json_found', fallback: true };

    try {
        const parsed = JSON.parse(jsonMatch[1] || jsonMatch[0]);
        // 2. Schema 校验
        if (!parsed.steps || !Array.isArray(parsed.steps)) {
            return { error: 'invalid_schema', fallback: true };
        }
        return parsed;
    } catch (e) {
        return { error: 'json_parse_failed', fallback: true };
    }
}
```

### 6.4 Decision Gate 超时处理

```
操作员 5 分钟内未审批
    │
    ├─ Coze Question Node 超时
    │
    ├─ 工作流返回 timeout 状态
    │
    └─ IDE 处理:
        ├─ 默认策略: 自动 REJECT（安全优先）
        ├─ 可配置为: 自动 APPROVE（效率优先）
        └─ 通知操作员: "审批超时，计划已自动拒绝"
```

---

## 7. 可观测性

### 7.1 执行追踪

每次工作流执行生成一条 Trace，包含所有节点的输入/输出/耗时：

```json
{
    "trace_id": "trace-20260209-001",
    "workflow_id": "plan_mode_workflow_001",
    "execute_id": "exec-20260209-001",
    "start_time": 1739088000000,
    "end_time": 1739088045000,
    "status": "Success",
    "nodes": [
        {
            "node_id": "intent_resolver",
            "start_time": 1739088000100,
            "end_time": 1739088001200,
            "duration_ms": 1100,
            "status": "success",
            "input_size_bytes": 128,
            "output_size_bytes": 512
        },
        {
            "node_id": "decision_gate",
            "start_time": 1739088005000,
            "end_time": 1739088030000,
            "duration_ms": 25000,
            "status": "resumed",
            "interrupt_duration_ms": 25000
        }
    ]
}
```

### 7.2 日志与指标

| 日志 Topic | 内容 |
|---|---|
| `zho/log/coze/workflow` | 工作流级别日志（启动/完成/失败） |
| `zho/log/coze/node` | 节点级别日志（执行/超时/重试） |
| `zho/log/coze/fallback` | 降级事件（Coze 不可用，回退到 TS） |
| `zho/metrics/coze/latency` | 工作流端到端延迟 |
| `zho/metrics/coze/success_rate` | 工作流成功率 |

---

## 8. 配置项

| 配置 | 默认值 | 说明 |
|---|---|---|
| `coze.baseUrl` | `http://localhost:8889` | Coze Runtime API 地址 |
| `coze.studioUrl` | `http://localhost:8888` | Coze Studio Web 地址 |
| `coze.token` | `local-dev-token` | 本地 PAT Token |
| `coze.planWorkflowId` | `plan_mode_workflow_001` | Plan Mode 工作流 ID |
| `coze.perfWorkflowId` | `perf_dashboard_workflow_001` | 绩效工作流 ID |
| `coze.pluginEndpointPort` | `3000` | IDE Plugin 回调端口（复用 Theia） |
| `coze.decisionTimeout` | `300000` (ms) | Decision Gate 审批超时 |
| `coze.nodeRetryCount` | `1` | Plugin 节点重试次数 |
| `coze.enableFallback` | `true` | 启用 TypeScript 降级路径 |

---

*文档版本: 1.0*
*所属: K3 自研 IDE 详细设计*
*关联: [module3-plan-mode.md](module3-plan-mode.md), [module5-performance.md](module5-performance.md)*
*参考: [Coze Open Platform API](https://www.coze.cn/open/docs), [Coze Studio 开源](https://github.com/coze-dev/coze-studio)*
