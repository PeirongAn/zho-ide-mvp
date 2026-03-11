# Plan 03: 多 Agent 协作生成管线

> 优先级: P0 | 预估工期: 7-9 天 | 依赖: Plan 01 + Plan 02

## 目标

将当前的单次 LLM 调用（`generateBTFromLLM` 一个 Prompt 生成整棵树），替换为独立的 **BT Generation Service**，基于 **LangGraph + FastAPI** 实现多 Agent 协作管线：Coordinator → Task Planner → BT Builder → Constraint Validator → FSM & BB Initializer。

## 架构决策

### 为什么用 LangGraph

| 需求 | LangGraph 的能力 |
|------|-----------------|
| 有向图编排 (A→B→C) | 原生 `StateGraph` + `add_edge` |
| 迭代循环 (Validator 失败 → 回退 BT Builder) | 原生 `conditional_edges` + 循环计数 |
| 状态传递 (Agent 间共享上下文) | 内置 `TypedDict` State，自动在节点间传递 |
| 可观测性 (每步进度) | LangSmith 集成 + 自定义 callback |
| 断点恢复 (某步失败可从该步重试) | 内置 Checkpointer |
| 结构化输出 (LLM 返回 JSON) | 配合 Pydantic 做 output parsing |

### 为什么独立微服务

| 维度 | 理由 |
|------|------|
| 技术栈 | Python 的 LLM 生态远比 JS 成熟 (LangChain/LangGraph/LangSmith) |
| 解耦 | 设计文档已将"生成侧"与"执行侧"明确分离，服务化是自然延伸 |
| 测试 | Agent 管线可用 pytest 独立测试，不依赖 Theia 环境 |
| 部署 | 生成服务可独立扩容/重启，不影响 IDE |
| 复用 | 其他系统也可调用此服务 |

---

## 服务架构

```
bt-generation-service/          ← 独立 Python 项目
├── pyproject.toml              ← 依赖: langgraph, langchain, fastapi, uvicorn, pydantic
├── app/
│   ├── main.py                 ← FastAPI 入口
│   ├── api/
│   │   ├── routes.py           ← REST + WebSocket 路由
│   │   └── models.py           ← Pydantic 请求/响应模型
│   ├── graph/
│   │   ├── state.py            ← LangGraph State 定义
│   │   ├── coordinator.py      ← StateGraph 编排（主图）
│   │   ├── task_planner.py     ← Task Planner 节点
│   │   ├── bt_builder.py       ← BT Builder 节点
│   │   ├── constraint_validator.py  ← Validator 节点
│   │   └── fsm_bb_init.py      ← FSM & BB Initializer 节点
│   ├── prompts/
│   │   ├── task_planner.md     ← Task Planner Prompt
│   │   ├── bt_builder.md       ← BT Builder Prompt
│   │   └── bt_fix.md           ← BT 定向修复 Prompt
│   ├── schemas/
│   │   ├── entity.py           ← 实体 Schema (Pydantic)
│   │   ├── environment.py      ← 环境 Schema
│   │   ├── task_context.py     ← 任务上下文 Schema
│   │   ├── bt_schema.py        ← 行为树 JSON Schema
│   │   └── fsm_schema.py       ← FSM 定义 Schema
│   ├── validators/
│   │   ├── capability_check.py ← 能力约束校验
│   │   ├── safety_check.py     ← 安全约束校验
│   │   └── structure_check.py  ← 结构完整性校验
│   └── config.py               ← LLM 配置 (API keys, model selection)
├── tests/
│   ├── test_graph.py           ← 端到端图测试
│   ├── test_planner.py         ← Task Planner 单测
│   ├── test_builder.py         ← BT Builder 单测
│   └── test_validator.py       ← Validator 单测
└── Dockerfile                  ← 容器化部署
```

---

## 通信设计：Zenoh 为主 + HTTP 辅助

### 为什么用 Zenoh 而非纯 HTTP

| 维度 | 理由 |
|------|------|
| 一致性 | 系统已用 Zenoh 做实体状态分发 (`zho/entity/*/state`)，生成管线统一到同一通信层 |
| 多消费者 | BT/FSM/BB 三份产物需要被多个模块消费，pub/sub 天然支持 |
| 进度推流 | 各 Agent 的进度用 pub/sub 比 WebSocket 更自然 |
| 无需服务发现 | 只需约定 Zenoh key 前缀，不需要配置服务 URL |
| 解耦 | Generation Service 不需要知道谁在消费结果 |

### Zenoh Topic 约定

沿用现有 `zho/{domain}/{id}/{type}` 命名风格：

```
zho/bt/generate/request             ← Theia 发起生成请求
zho/bt/generate/{task_id}/progress  ← Generation Service 推送进度
zho/bt/generate/{task_id}/result    ← Generation Service 推送最终结果
zho/bt/generate/{task_id}/error     ← Generation Service 推送错误
zho/bt/generate/{task_id}/trace     ← 各 Agent 的输入/输出记录 (调试)
```

### 请求消息 (`zho/bt/generate/request`)

Theia 后端 publish 到此 topic，Generation Service subscribe 监听：

```json
{
  "task_id": "gen_20260307_001",
  "entities": [...],
  "environment": {...},
  "task_context": {...},
  "options": {
    "max_iterations": 3,
    "llm_model": "gpt-4o",
    "include_fsm": true
  }
}
```

### 进度消息 (`zho/bt/generate/{task_id}/progress`)

Generation Service 在每个 Agent 节点的开始和结束时 publish：

```json
{
  "task_id": "gen_20260307_001",
  "step": "task_planner",
  "status": "completed",
  "iteration": 1,
  "elapsed_ms": 3200,
  "data": { ... }
}
```

step 值: `"task_planner"` → `"bt_builder"` → `"validator"` → `"fsm_bb_init"`

Theia 后端 subscribe `zho/bt/generate/*/progress`，收到后转发到前端 WebSocket。

### 结果消息 (`zho/bt/generate/{task_id}/result`)

生成完成后 publish 完整产物：

```json
{
  "task_id": "gen_20260307_001",
  "status": "completed",
  "behavior_tree": { ... },
  "fsm_definitions": [ ... ],
  "blackboard_init": { ... },
  "validation_report": { ... },
  "generation_trace": [ ... ]
}
```

多个消费者可独立订阅:
- `zho-core-backend-service.ts` → 加载到 bt-ticker / FSM Manager / Blackboard
- 前端 (通过 Theia 后端转发) → 渲染行为树
- 未来: Task Profiler → 记录生成侧指标

### HTTP 辅助接口 (仅用于运维和调试)

```
GET  /health                          ← 健康检查 (k8s probe / 部署验证)
GET  /api/v1/tasks                    ← 列出最近的生成任务
GET  /api/v1/tasks/{task_id}          ← 查询某个任务的详细状态和结果
POST /api/v1/generate                 ← HTTP 备用入口 (Zenoh 不可用时降级)
```

HTTP 仅用于运维/调试/降级，正常流程走 Zenoh。

### 通信流程总图

```
Theia Backend                    Zenoh Network                 BT Generation Service
     │                               │                               │
     │── publish ──────────────────→  │  zho/bt/generate/request      │
     │                               │  ─────────────────────────→   │ subscribe
     │                               │                               │
     │                               │                               │ LangGraph 执行:
     │                               │                               │   Task Planner...
     │                               │  zho/bt/generate/xxx/progress │
     │  subscribe  ←──────────────── │  ←─────────────────────────   │ publish
     │    ↓                          │                               │   BT Builder...
     │  转发到前端 WebSocket          │  zho/bt/generate/xxx/progress │
     │  subscribe  ←──────────────── │  ←─────────────────────────   │ publish
     │                               │                               │   Validator...
     │                               │                               │   Initializer...
     │                               │  zho/bt/generate/xxx/result   │
     │  subscribe  ←──────────────── │  ←─────────────────────────   │ publish
     │    ↓                          │                               │
     │  加载 BT/FSM/BB              │                               │
     │  推送到前端                    │                               │
```

---

## LangGraph 图定义

### State 定义

```python
# app/graph/state.py
from typing import TypedDict, Optional, List

class GenerationState(TypedDict):
    # 输入
    entities: list[dict]
    environment: dict
    task_context: dict

    # 中间产物
    task_plan: Optional[dict]           # Task Planner 输出
    behavior_tree: Optional[dict]       # BT Builder 输出
    validation_report: Optional[dict]   # Validator 输出
    violations: Optional[list[dict]]    # 违规项列表

    # 迭代控制
    iteration_count: int                # 当前迭代轮次
    max_iterations: int                 # 迭代上限

    # 最终产物
    fsm_definitions: Optional[list[dict]]
    blackboard_init: Optional[dict]

    # 元信息
    error: Optional[str]
    generation_trace: list[dict]        # 各步记录
```

### 图编排

```python
# app/graph/coordinator.py
from langgraph.graph import StateGraph, END

def build_generation_graph():
    graph = StateGraph(GenerationState)

    # 添加节点
    graph.add_node("task_planner", task_planner_node)
    graph.add_node("bt_builder", bt_builder_node)
    graph.add_node("validator", validator_node)
    graph.add_node("fsm_bb_init", fsm_bb_init_node)

    # 线性边
    graph.set_entry_point("task_planner")
    graph.add_edge("task_planner", "bt_builder")
    graph.add_edge("bt_builder", "validator")

    # 条件边：校验通过 → 初始化；不通过 → 回退 BT Builder
    graph.add_conditional_edges(
        "validator",
        should_retry_or_proceed,
        {
            "retry": "bt_builder",       # 校验失败，回退修改
            "proceed": "fsm_bb_init",    # 校验通过，继续
            "give_up": END,              # 迭代超限，报错
        }
    )

    graph.add_edge("fsm_bb_init", END)

    return graph.compile()


def should_retry_or_proceed(state: GenerationState) -> str:
    report = state["validation_report"]
    if report["validation_result"] == "PASSED":
        return "proceed"
    if state["iteration_count"] >= state["max_iterations"]:
        return "give_up"
    return "retry"
```

---

## 各 Agent 节点详细设计

### Task Planner 节点

**输入**: entities (Base + capabilities) + environment + task_context
**输出**: Task Decomposition Plan

```python
async def task_planner_node(state: GenerationState) -> dict:
    prompt = load_prompt("task_planner.md")
    # 只传 Base Schema + capabilities，不传 extensions
    context = {
        "entities": strip_extensions(state["entities"]),
        "environment": state["environment"],
        "task_context": state["task_context"],
    }
    result = await llm.ainvoke(prompt.format(**context))
    task_plan = parse_structured_output(result, TaskPlanSchema)
    return {"task_plan": task_plan}
```

**设计要点**:
- 只读 Base Schema 和 capabilities，不读 extensions
- 输出结构化 JSON: phases, subtasks, dependencies, constraints
- 理解 doctrine 并体现在阶段编排中

### BT Builder 节点

**输入**: task_plan + capabilities + (如果是修复轮次) violations
**输出**: 行为树 JSON

```python
async def bt_builder_node(state: GenerationState) -> dict:
    if state.get("violations"):
        # 修复模式：只修改违规节点
        prompt = load_prompt("bt_fix.md")
        context = {
            "behavior_tree": state["behavior_tree"],
            "violations": state["violations"],
        }
    else:
        # 首次构建
        prompt = load_prompt("bt_builder.md")
        context = {
            "task_plan": state["task_plan"],
            "capabilities": extract_capabilities(state["entities"]),
        }
    result = await llm.ainvoke(prompt.format(**context))
    bt = parse_structured_output(result, BTSchema)
    return {
        "behavior_tree": bt,
        "violations": None,  # 清除上轮违规
        "iteration_count": state["iteration_count"] + 1,
    }
```

### Constraint Validator 节点

**第一阶段：纯规则引擎（不用 LLM）**

```python
def validator_node(state: GenerationState) -> dict:
    bt = state["behavior_tree"]
    entities = state["entities"]
    task_ctx = state["task_context"]

    violations = []
    violations += check_capability_match(bt, entities)
    violations += check_safety_constraints(bt, entities, task_ctx)
    violations += check_structure_integrity(bt)
    violations += check_approval_gates(bt, task_ctx)
    violations += check_parallel_conflicts(bt)

    report = {
        "validation_result": "PASSED" if not violations else "FAILED",
        "violations": violations,
    }
    return {
        "validation_report": report,
        "violations": violations if violations else None,
    }
```

### FSM & BB Initializer 节点

**第一阶段：模板 + 规则引擎（不用 LLM）**

```python
def fsm_bb_init_node(state: GenerationState) -> dict:
    bt = state["behavior_tree"]
    entities = state["entities"]
    environment = state["environment"]

    # 按 entity_type 生成不同 FSM
    fsm_defs = []
    for entity in entities:
        template = ROBOT_FSM_TEMPLATE if entity["entity_type"] == "robot" else HUMAN_FSM_TEMPLATE
        fsm = tailor_fsm(template, bt, entity)
        fsm_defs.append(fsm)

    # 从 BT 的 condition 节点反推 Blackboard 需要的 key
    bb_init = derive_blackboard_init(bt, entities, environment)

    return {
        "fsm_definitions": fsm_defs,
        "blackboard_init": bb_init,
    }
```

---

## 与 Theia IDE 后端的集成

### 发起请求

**修改**: `packages/zho-core/src/node/zho-core-backend-service.ts`

```typescript
// 替换现有 generateBTFromLLM()
private async requestBTGeneration(
    entities: EntityBase[],
    environment: EnvironmentMeta,
    taskContext: TaskContext
): Promise<void> {
    const taskId = `gen_${Date.now()}`;

    // 订阅进度推送
    await this.zenohClient.subscribe(
        `zho/bt/generate/${taskId}/progress`,
        (data) => {
            const progress = JSON.parse(new TextDecoder().decode(data));
            this.wsServer.broadcast({
                type: 'generation_progress',
                data: progress,
            });
        }
    );

    // 订阅最终结果
    await this.zenohClient.subscribe(
        `zho/bt/generate/${taskId}/result`,
        (data) => {
            const result = JSON.parse(new TextDecoder().decode(data));
            this.handleGenerationResult(result);
        }
    );

    // 订阅错误
    await this.zenohClient.subscribe(
        `zho/bt/generate/${taskId}/error`,
        (data) => {
            const error = JSON.parse(new TextDecoder().decode(data));
            this.wsServer.broadcast({
                type: 'bt_plan_result',
                data: { success: false, error: error.message },
            });
        }
    );

    // 发布生成请求
    await this.zenohClient.publish(
        'zho/bt/generate/request',
        JSON.stringify({
            task_id: taskId,
            entities,
            environment,
            task_context: taskContext,
        })
    );
}

private handleGenerationResult(result: any): void {
    // 加载行为树
    this.activeBehaviorTree = result.behavior_tree;
    // FSM 定义 → FSM Manager
    this.fsmManager?.loadDefinitions(result.fsm_definitions);
    // Blackboard 初始化
    this.blackboard?.initialize(result.blackboard_init);
    // 持久化
    this.persistLastBT(result.behavior_tree, result.task_context?.objective ?? '');
    // 推送到前端
    this.wsServer.broadcast({
        type: 'bt_plan_result',
        data: { success: true, tree: result.behavior_tree },
    });
}
```

### Generation Service 侧 (Python)

```python
# app/zenoh_bridge.py
import zenoh, json

class ZenohBridge:
    def __init__(self, router_url: str = "tcp/localhost:7447"):
        config = zenoh.Config()
        config.insert_json5("connect/endpoints", json.dumps([router_url]))
        self.session = zenoh.open(config)

    def listen_requests(self, callback):
        """订阅生成请求"""
        self.session.declare_subscriber(
            "zho/bt/generate/request",
            lambda sample: callback(json.loads(sample.payload.to_string()))
        )

    def publish_progress(self, task_id: str, step: str, status: str, **kwargs):
        """发布进度"""
        self.session.put(
            f"zho/bt/generate/{task_id}/progress",
            json.dumps({"task_id": task_id, "step": step, "status": status, **kwargs})
        )

    def publish_result(self, task_id: str, result: dict):
        """发布最终结果"""
        self.session.put(
            f"zho/bt/generate/{task_id}/result",
            json.dumps({"task_id": task_id, "status": "completed", **result})
        )

    def publish_error(self, task_id: str, message: str):
        """发布错误"""
        self.session.put(
            f"zho/bt/generate/{task_id}/error",
            json.dumps({"task_id": task_id, "message": message})
        )
```

### LangGraph 节点中的进度发布

```python
# 在每个 Agent 节点内发布进度
async def task_planner_node(state: GenerationState) -> dict:
    zenoh_bridge.publish_progress(state["task_id"], "task_planner", "started")
    # ... LLM 调用 ...
    zenoh_bridge.publish_progress(state["task_id"], "task_planner", "completed",
                                  elapsed_ms=elapsed, data=task_plan)
    return {"task_plan": task_plan}
```

### 输入组装

现有 `capability-serializer.ts` 的逻辑迁移到 Generation Service 的 Python 侧。
Theia 后端只需要从 Schema Registry + ContextIndexer 拿到原始数据，通过 Zenoh publish 发送。

### 输出消费

Generation Service publish 的三份产物，Theia 后端通过 subscribe 接收后分发：
- `behavior_tree` → bt-ticker.ts (Plan 04) 加载执行
- `fsm_definitions` → FSM Manager (Plan 06) 加载实例
- `blackboard_init` → Blackboard (Plan 04) 初始化

---

## LLM 选择

| 场景 | 推荐模型 | 理由 |
|------|---------|------|
| Task Planner | GPT-4o / Claude Sonnet | 需要强语义理解 |
| BT Builder | GPT-4o / Claude Sonnet | 需要结构化输出能力 |
| BT Fix (定向修复) | GPT-4o-mini / Claude Haiku | 简单修改，速度优先 |

**也可继续使用 Coze**：在 Python 侧通过 Coze API 调用 workflow，保持与现有系统一致。

---

## 开发分工建议

| 任务 | 角色 | 预估 |
|------|------|------|
| 项目脚手架 + FastAPI 健康检查 + Zenoh Bridge | 后端 | 1.5 天 |
| LangGraph 图定义 + State | AI 工程 | 1 天 |
| Task Planner Prompt + 节点 | AI 工程 | 1.5 天 |
| BT Builder Prompt + 节点 + Fix Prompt | AI 工程 | 2 天 |
| Constraint Validator (规则引擎) | 后端 | 1.5 天 |
| FSM & BB Initializer (模板) | 后端 | 1 天 |
| Theia 集成 (Zenoh subscribe + 结果分发) | IDE 后端 | 1 天 |
| 测试 + 联调 | 全员 | 1-2 天 |

---

## 部署方案

### 开发环境

```bash
# 1. 启动 Zenoh router (所有服务共用)
zenohd --cfg zenoh-config.json5

# 2. 启动 Generation Service
cd bt-generation-service
pip install -e ".[dev]"
python -m app.main  # 连接 Zenoh + 启动 HTTP 健康检查
```

无需在 Theia 侧配置服务 URL，双方通过 Zenoh topic 约定自动发现。

### 生产环境

```yaml
# docker-compose.yml
services:
  zenoh-router:
    image: eclipse/zenoh:latest
    ports:
      - "7447:7447"    # TCP
      - "10000:10000"  # WebSocket

  bt-generation:
    build: ./bt-generation-service
    ports:
      - "8000:8000"    # HTTP 健康检查/调试
    environment:
      - ZENOH_ROUTER=tcp/zenoh-router:7447
      - OPENAI_API_KEY=${OPENAI_API_KEY}
      - COZE_API_KEY=${COZE_API_KEY}

  theia-ide:
    build: ./zho-ide-mvp
    ports:
      - "3000:3000"
    environment:
      - ZENOH_URL=ws://zenoh-router:10000
```

### 服务项目结构 (更新)

```
bt-generation-service/
├── pyproject.toml              ← 依赖: langgraph, langchain, zenoh, fastapi, pydantic
├── app/
│   ├── main.py                 ← 入口: 初始化 Zenoh + FastAPI (健康检查)
│   ├── zenoh_bridge.py         ← Zenoh 通信封装 (subscribe request / publish result)
│   ├── api/
│   │   └── health.py           ← GET /health + GET /api/v1/tasks (调试)
│   ├── graph/
│   │   ├── state.py            ← LangGraph State
│   │   ├── coordinator.py      ← StateGraph 编排
│   │   ├── task_planner.py     ← Task Planner 节点
│   │   ├── bt_builder.py       ← BT Builder 节点
│   │   ├── constraint_validator.py
│   │   └── fsm_bb_init.py
│   ├── prompts/
│   │   ├── task_planner.md
│   │   ├── bt_builder.md
│   │   └── bt_fix.md
│   ├── schemas/                ← Pydantic models
│   ├── validators/             ← 规则引擎
│   └── config.py
├── tests/
└── Dockerfile
```

---

## 验收标准

- [ ] Generation Service 独立启动，连接 Zenoh，`GET /health` 返回 200
- [ ] Theia publish `zho/bt/generate/request` 后 Service 正确接收并启动生成
- [ ] LangGraph 图正确执行 5 个 Agent 节点
- [ ] 各 Agent 进度通过 `zho/bt/generate/{task_id}/progress` 实时推送
- [ ] Theia subscribe 进度并转发到前端 WebSocket
- [ ] Validator 校验失败时自动触发 BT Builder 修复（最多 3 轮）
- [ ] 最终产物通过 `zho/bt/generate/{task_id}/result` 推送
- [ ] Theia 接收结果后加载到 bt-ticker / FSM Manager / Blackboard
- [ ] 结果通过 WebSocket `bt_plan_result` 推送到前端
- [ ] 现有"载入上次方案"功能不受影响
- [ ] 各 Agent 有独立单元测试
- [ ] Zenoh 不可用时可通过 HTTP `POST /api/v1/generate` 降级调用
