# Plan 04: BT 执行引擎 — 基于 py_trees 的成熟框架实现

> 优先级: P0 | 预估工期: 5-6 天 | 依赖: Plan 01 (Event Bus), Plan 02 (Entity Schema), Plan 03 (合并为同一 Python 服务)

## 目标

用 **py_trees**（Python 行为树框架）替代现有手写的 `bt-ticker.ts`，作为 BT 执行引擎。与 Plan 03 的 LangGraph 生成引擎合并为同一个 Python 服务（HMTA Service），Theia 后端退化为 Zenoh → WebSocket 桥接层。

## 为什么用 py_trees

### 与自研 bt-ticker.ts 的对比

| 能力 | bt-ticker.ts (手写 ~650 行) | py_trees (成熟框架) |
|------|---------------------------|-------------------|
| Composite 节点 | 手写 Sequence/Selector/Parallel | `py_trees.composites.*` 内置，经 ROS 生态验证 |
| Decorator | 手写 Timeout/Retry/Repeat | `py_trees.decorators.*` 十余种内置 |
| Blackboard | 手写封装 ContextIndexer | 内置，支持 namespace / watcher / activity_stream |
| Tick Loop | setInterval 500ms | `tick_tock(period_ms)` 内置，支持 pre/post tick handler |
| 快照/Trace | 无 (靠 bt-feedback-collector 事后采集) | `SnapshotVisitor` + `DisplaySnapshotVisitor` 内置实时采集 |
| 可视化调试 | 无 | `ascii_tree` / `dot_tree` / `xdot_tree` 内置 |
| hot_swap | 无 | `replace_subtree()` / `insert_subtree()` 内置 |
| 并行策略 | 简化 | `SuccessOnAll` / `SuccessOnOne` / `SuccessOnSelected` |
| 节点状态重置 | 部分支持 | 框架自动管理 `initialise()` / `terminate()` 生命周期 |
| 社区 & 文档 | — | ROS 生态广泛使用，文档完善 |

### 需要自定义的部分 (~15%)

| 自定义节点 | 父类 | 用途 |
|-----------|------|------|
| `CommandAction` | `py_trees.behaviour.Behaviour` | ActionNode: 构造 Abstract Command → Command Resolver → 查询状态 |
| `HumanGate` | `py_trees.behaviour.Behaviour` | 人工审批节点: 发送 Directive → 等待 Response |
| `ZenohCondition` | `py_trees.behaviour.Behaviour` | 从 Zenoh 同步的 Blackboard 读取实体/环境状态 |

---

## 架构：合并到 HMTA Service

Plan 03 已决定用 Python 独立服务做生成，执行引擎合并到同一服务中。

### 服务内部结构 (更新 Plan 03 的项目结构)

```
hmta-service/                          ← Human-Machine Task Allocation Service
├── pyproject.toml                     ← 依赖: py_trees, langgraph, langchain, zenoh, fastapi
├── app/
│   ├── main.py                        ← 入口: Zenoh + FastAPI + 执行循环
│   ├── zenoh_bridge.py                ← Zenoh 通信封装
│   │
│   ├── generation/                    ← 生成侧 (来自 Plan 03)
│   │   ├── graph/
│   │   │   ├── state.py
│   │   │   ├── coordinator.py         ← LangGraph StateGraph
│   │   │   ├── task_planner.py
│   │   │   ├── bt_builder.py
│   │   │   ├── constraint_validator.py
│   │   │   └── fsm_bb_init.py
│   │   ├── prompts/
│   │   └── validators/
│   │
│   ├── execution/                     ← 执行侧 (本 Plan)
│   │   ├── tree_loader.py             ← JSON → py_trees 节点树
│   │   ├── engine.py                  ← BehaviourTree 包装 (tick_tock + lifecycle)
│   │   ├── blackboard_sync.py         ← Zenoh 实体状态 → py_trees Blackboard
│   │   ├── behaviours/                ← 自定义节点
│   │   │   ├── command_action.py      ← ActionNode (通过 Command System)
│   │   │   ├── human_gate.py          ← HumanGateNode
│   │   │   └── zenoh_condition.py     ← 从 Blackboard 读 Zenoh 同步的状态
│   │   ├── command/                   ← 指令体系 (来自 Plan 05)
│   │   │   ├── abstract_command.py
│   │   │   ├── command_resolver.py
│   │   │   ├── robot_translator.py
│   │   │   ├── human_translator.py
│   │   │   └── response_resolver.py
│   │   ├── fsm/                       ← FSM Manager (来自 Plan 06)
│   │   │   ├── fsm_manager.py
│   │   │   └── templates.py
│   │   └── trace/                     ← Trace 采集
│   │       └── snapshot_publisher.py  ← py_trees Visitor → Zenoh 发布
│   │
│   ├── schemas/                       ← 共享 Pydantic models
│   │   ├── entity.py
│   │   ├── bt_schema.py
│   │   ├── fsm_schema.py
│   │   ├── command.py
│   │   └── directive.py
│   │
│   └── config.py
├── tests/
└── Dockerfile
```

---

## 核心模块详细设计

### 4.1 Tree Loader — JSON → py_trees 节点树

**位置**: `app/execution/tree_loader.py`

将 LangGraph 生成的 BT JSON 转换为 py_trees 的节点对象树。

```python
import py_trees
from app.execution.behaviours.command_action import CommandAction
from app.execution.behaviours.human_gate import HumanGate

NODE_TYPE_MAP = {
    "sequence":  lambda n: py_trees.composites.Sequence(name=n["name"], memory=True),
    "selector":  lambda n: py_trees.composites.Selector(name=n["name"], memory=True),
    "parallel":  lambda n: py_trees.composites.Parallel(
        name=n["name"],
        policy=py_trees.common.ParallelPolicy.SuccessOnAll()
            if n.get("policy") == "wait_all"
            else py_trees.common.ParallelPolicy.SuccessOnOne(),
    ),
    "condition": lambda n: py_trees.behaviours.CheckBlackboardVariableValue(
        name=n["name"],
        check=py_trees.common.ComparisonExpression(
            variable=n["key"],
            value=n["expected"],
            operator=operator.eq,
        ),
    ),
    "action":    lambda n: CommandAction(
        name=n["name"],
        intent=n["intent"],
        entity_id=n["entity"],
        params=n.get("params", {}),
    ),
    "humanGate": lambda n: HumanGate(
        name=n["name"],
        entity_id=n["entity"],
        intent=n.get("intent", "command.approve"),
        params=n.get("params", {}),
        timeout_sec=n.get("timeout_sec", 120),
    ),
    "timeout":   lambda n: py_trees.decorators.Timeout(
        name=n["name"],
        duration=n.get("timeout_sec", 60),
        child=PLACEHOLDER,  # 在递归时填充
    ),
    "retry":     lambda n: py_trees.decorators.Retry(
        name=n["name"],
        num_failures=n.get("max_retries", 3),
        child=PLACEHOLDER,
    ),
}

def load_tree(bt_json: dict) -> py_trees.trees.BehaviourTree:
    """将 BT JSON 转换为 py_trees BehaviourTree"""
    root_node = _build_node(bt_json["nodes"], bt_json["rootId"])
    tree = py_trees.trees.BehaviourTree(root=root_node)
    return tree

def _build_node(nodes: dict, node_id: str) -> py_trees.behaviour.Behaviour:
    node_data = nodes[node_id]
    node_type = node_data["type"]

    builder = NODE_TYPE_MAP.get(node_type)
    if not builder:
        raise ValueError(f"Unknown node type: {node_type}")

    bt_node = builder(node_data)

    # 递归构建子节点
    if "children" in node_data and hasattr(bt_node, "add_children"):
        for child_id in node_data["children"]:
            child = _build_node(nodes, child_id)
            bt_node.add_child(child)

    # Decorator 的 child 是单个子节点
    if node_type in ("timeout", "retry") and "children" in node_data:
        child = _build_node(nodes, node_data["children"][0])
        bt_node.decorated = child  # py_trees decorator pattern

    return bt_node
```

### 4.2 Execution Engine — py_trees BehaviourTree 包装

**位置**: `app/execution/engine.py`

```python
import py_trees
from app.execution.tree_loader import load_tree
from app.execution.blackboard_sync import BlackboardSync
from app.execution.trace.snapshot_publisher import SnapshotPublisher

class ExecutionEngine:
    def __init__(self, zenoh_bridge, command_resolver, fsm_manager):
        self.zenoh = zenoh_bridge
        self.command_resolver = command_resolver
        self.fsm_manager = fsm_manager
        self.tree: py_trees.trees.BehaviourTree | None = None
        self.bb_sync: BlackboardSync | None = None
        self.snapshot_publisher: SnapshotPublisher | None = None
        self._running = False

    def load(self, bt_json: dict, bb_init: dict, fsm_defs: list[dict]):
        """加载行为树、Blackboard 初始状态、FSM 定义"""
        # 1. 构建 py_trees 树
        self.tree = load_tree(bt_json)

        # 2. 初始化 Blackboard
        bb = py_trees.blackboard.Client(name="engine")
        bb.register_key(key="/*", access=py_trees.common.Access.WRITE)
        for key, value in self._flatten(bb_init).items():
            bb.set(key, value)

        # 3. 加载 FSM
        self.fsm_manager.load_definitions(fsm_defs)

        # 4. 设置 Zenoh → Blackboard 同步
        self.bb_sync = BlackboardSync(self.zenoh)
        self.bb_sync.start()

        # 5. 注册 Snapshot Visitor (Trace)
        self.snapshot_publisher = SnapshotPublisher(self.zenoh)
        self.tree.visitors.append(
            py_trees.visitors.SnapshotVisitor()
        )

        # 6. 注入依赖到自定义节点
        self._inject_dependencies(self.tree.root)

    def start(self, tick_period_ms: int = 100):
        """启动 tick 循环 (默认 10Hz)"""
        self._running = True

        def pre_tick(tree):
            self.fsm_manager.sync_to_blackboard()

        def post_tick(tree):
            snapshot = tree.visitors[0]  # SnapshotVisitor
            self.snapshot_publisher.publish(snapshot)

        self.tree.tick_tock(
            period_ms=tick_period_ms,
            pre_tick_handler=pre_tick,
            post_tick_handler=post_tick,
        )

    def stop(self):
        self._running = False
        if self.tree:
            self.tree.interrupt()

    def pause(self):
        self._running = False
        if self.tree:
            self.tree.interrupt()

    def resume(self, tick_period_ms: int = 100):
        if self.tree:
            self.start(tick_period_ms)

    def hot_swap(self, new_bt_json: dict):
        """运行时替换行为树"""
        if self.tree:
            new_root = load_tree(new_bt_json).root
            self._inject_dependencies(new_root)
            self.tree.replace_subtree(self.tree.root.id, new_root)

    def _inject_dependencies(self, node):
        """向自定义节点注入 command_resolver 等依赖"""
        if hasattr(node, "set_command_resolver"):
            node.set_command_resolver(self.command_resolver)
        if hasattr(node, "set_zenoh"):
            node.set_zenoh(self.zenoh)
        for child in node.children if hasattr(node, "children") else []:
            self._inject_dependencies(child)
```

### 4.3 自定义 Behaviour — CommandAction

**位置**: `app/execution/behaviours/command_action.py`

```python
import py_trees

class CommandAction(py_trees.behaviour.Behaviour):
    """ActionNode: 通过指令体系发出 Abstract Command，轮询执行状态"""

    def __init__(self, name: str, intent: str, entity_id: str, params: dict):
        super().__init__(name=name)
        self.intent = intent
        self.entity_id = entity_id
        self.params = params
        self.command_resolver = None  # 由 engine 注入
        self.command_id: str | None = None

    def set_command_resolver(self, resolver):
        self.command_resolver = resolver

    def initialise(self):
        """首次进入 RUNNING: 构造并发送 Abstract Command"""
        command = {
            "intent": self.intent,
            "entity_id": self.entity_id,
            "params": self.params,
        }
        result = self.command_resolver.resolve(command)
        if result.error:
            self.feedback_message = result.error
            self.command_id = None
        else:
            self.command_id = result.command_id

    def update(self) -> py_trees.common.Status:
        """每次 tick: 查询指令执行状态"""
        if not self.command_id:
            return py_trees.common.Status.FAILURE

        status = self.command_resolver.get_status(self.command_id)
        if status.state == "completed":
            return py_trees.common.Status.SUCCESS
        elif status.state == "failed":
            self.feedback_message = status.error or "command failed"
            return py_trees.common.Status.FAILURE
        else:
            return py_trees.common.Status.RUNNING

    def terminate(self, new_status):
        """节点完成或被中断时的清理"""
        if new_status == py_trees.common.Status.INVALID and self.command_id:
            self.command_resolver.cancel(self.command_id)
```

### 4.4 自定义 Behaviour — HumanGate

**位置**: `app/execution/behaviours/human_gate.py`

```python
import time
import py_trees

class HumanGate(py_trees.behaviour.Behaviour):
    """HumanGateNode: 发送人员指示，等待人员回复"""

    def __init__(self, name, entity_id, intent, params, timeout_sec=120):
        super().__init__(name=name)
        self.entity_id = entity_id
        self.intent = intent
        self.params = params
        self.timeout_sec = timeout_sec
        self.command_resolver = None
        self.directive_id: str | None = None
        self.start_time: float = 0

    def set_command_resolver(self, resolver):
        self.command_resolver = resolver

    def initialise(self):
        """发送 Human Directive"""
        command = {
            "intent": self.intent,
            "entity_id": self.entity_id,
            "params": self.params,
            "timeout_sec": self.timeout_sec,
        }
        result = self.command_resolver.resolve(command)
        self.directive_id = result.command_id
        self.start_time = time.time()

    def update(self) -> py_trees.common.Status:
        """查询人员回复"""
        if not self.directive_id:
            return py_trees.common.Status.FAILURE

        # 超时检查
        if time.time() - self.start_time > self.timeout_sec:
            self.feedback_message = "human gate timeout"
            # 写入 Blackboard
            bb = py_trees.blackboard.Client(name=self.name)
            bb.set("approval_result", "timeout")
            return py_trees.common.Status.FAILURE

        status = self.command_resolver.get_status(self.directive_id)
        if status.state == "completed":
            return py_trees.common.Status.SUCCESS
        elif status.state == "failed":
            return py_trees.common.Status.FAILURE
        return py_trees.common.Status.RUNNING
```

### 4.5 Blackboard 同步 — Zenoh → py_trees Blackboard

**位置**: `app/execution/blackboard_sync.py`

```python
import json
import py_trees

class BlackboardSync:
    """将 Zenoh 实体状态实时同步到 py_trees Blackboard"""

    def __init__(self, zenoh_bridge):
        self.zenoh = zenoh_bridge
        self.bb = py_trees.blackboard.Client(name="zenoh_sync")
        self.bb.register_key(key="/*", access=py_trees.common.Access.WRITE)

    def start(self):
        # 订阅实体状态
        self.zenoh.session.declare_subscriber(
            "zho/entity/*/state",
            lambda sample: self._on_entity_state(sample)
        )
        # 订阅设备回调
        self.zenoh.session.declare_subscriber(
            "zho/device/*/callback",
            lambda sample: self._on_device_callback(sample)
        )

    def _on_entity_state(self, sample):
        key = sample.key_expr.to_string()
        entity_id = key.split("/")[2]  # zho/entity/{id}/state
        data = json.loads(sample.payload.to_string())

        # 写入 Blackboard (py_trees 用 / 分隔)
        self.bb.set(f"entities/{entity_id}/position", data.get("position"))
        self.bb.set(f"entities/{entity_id}/status", data.get("status"))
        self.bb.set(f"entities/{entity_id}/comm_status", data.get("comm_status"))
        # ... 其他字段

    def _on_device_callback(self, sample):
        data = json.loads(sample.payload.to_string())
        event_type = data.get("event")
        entity_id = data.get("entity_id")

        # 触发 FSM 转移 (由 engine pre_tick 同步)
        # 更新 Blackboard 对应状态
        if event_type == "waypoint_reached":
            zone = data.get("zone")
            self.bb.set(f"entities/{entity_id}/current_zone", zone)
        elif event_type == "scan_complete_clear":
            zone = data.get("zone")
            self.bb.set(f"zones/{zone}/explored", True)
            self.bb.set(f"zones/{zone}/cleared", True)
        # ... 其他事件
```

### 4.6 Trace 发布 — py_trees Snapshot → Zenoh

**位置**: `app/execution/trace/snapshot_publisher.py`

```python
import json
import py_trees

class SnapshotPublisher:
    """将 py_trees 的每次 tick 快照发布到 Zenoh，供前端可视化"""

    def __init__(self, zenoh_bridge):
        self.zenoh = zenoh_bridge
        self.tick_count = 0

    def publish(self, snapshot_visitor: py_trees.visitors.SnapshotVisitor):
        self.tick_count += 1

        # 节点状态列表
        node_statuses = {}
        for node in snapshot_visitor.visited:
            node_statuses[node.name] = {
                "status": node.status.value,          # SUCCESS/FAILURE/RUNNING/INVALID
                "feedback": node.feedback_message,
                "is_active": node in snapshot_visitor.running_nodes,
            }

        payload = {
            "tick": self.tick_count,
            "timestamp": time.time(),
            "root_status": snapshot_visitor.root.status.value,
            "nodes": node_statuses,
        }

        self.zenoh.session.put(
            "zho/bt/execution/tick",
            json.dumps(payload)
        )
```

---

## Zenoh Topic 约定 (执行侧)

| Topic | 方向 | 用途 |
|-------|------|------|
| `zho/bt/execution/tick` | Service → Theia | 每次 tick 的节点状态快照 |
| `zho/bt/execution/status` | Service → Theia | 树整体状态 (running/completed/failed) |
| `zho/bt/execution/trace` | Service → Theia | Trace 记录 (节点生命周期) |
| `zho/command/{entity_id}` | Service → UE/设备 | 下发执行指令 (Robot Command) |
| `zho/directive/{entity_id}` | Service → Theia 前端 | 下发人员指示 (Human Directive) |
| `zho/response/{directive_id}` | Theia 前端 → Service | 人员回复 |
| `zho/device/*/callback` | UE/设备 → Service | 设备回调 |
| `zho/entity/*/state` | UE/设备 → Service | 实体状态 (已有) |

---

## Theia 后端的角色变化

**修改**: `packages/zho-core/src/node/zho-core-backend-service.ts`

Theia 后端从"BT 执行引擎"退化为"Zenoh ↔ WebSocket 桥接层"：

```typescript
// 删除 bt-ticker.ts 的调用
// 改为订阅 Zenoh 执行状态并转发到前端

// 1. 订阅 tick 快照 → 转发到前端 (驱动节点高亮动画)
await this.zenohClient.subscribe('zho/bt/execution/tick', (data) => {
    const snapshot = JSON.parse(new TextDecoder().decode(data));
    this.wsServer.broadcast({ type: 'bt_tick_snapshot', data: snapshot });
});

// 2. 订阅人员指示 → 转发到前端 (显示 Directive 卡片)
await this.zenohClient.subscribe('zho/directive/*', (data) => {
    const directive = JSON.parse(new TextDecoder().decode(data));
    this.wsServer.broadcast({ type: 'human_directive', data: directive });
});

// 3. 前端人员回复 → 发布到 Zenoh
this.onWsMessage('human_response', (clientId, response) => {
    this.zenohClient.publish(
        `zho/response/${response.directive_id}`,
        JSON.stringify(response)
    );
});
```

**前端 bt-view.tsx / bt-node-types.tsx** 改为从 `bt_tick_snapshot` 消息更新节点状态，替代之前直接从 bt-ticker 事件获取。

---

## 与现有模块的关系

| 现有模块 | 处理方式 |
|---------|---------|
| `bt-ticker.ts` | **废弃**，替换为 py_trees ExecutionEngine |
| `bt-blackboard.ts` | **废弃**，替换为 py_trees Blackboard + BlackboardSync |
| `bt-feedback-collector.ts` | **迁移到 Python**，由 SnapshotPublisher + py_trees activity_stream 替代 |
| `bt-schema.ts` (前端) | **保留**，前端渲染仍需要 TypeScript 接口，但数据来源改为 Zenoh |
| `bt-view.tsx` / `bt-node-types.tsx` | **保留**，数据源改为 `bt_tick_snapshot` WebSocket 消息 |
| `bt-detail-panel.tsx` | **保留**，Directive 卡片数据来源改为 `human_directive` WebSocket 消息 |
| `bayesian-competence.ts` | **迁移到 Python** 或保留在 TypeScript (通过 Zenoh 同步数据) |
| `capability-serializer.ts` | **迁移到 Python** (已在 Plan 03 中决定) |

---

## 开发任务

| 任务 | 预估 |
|------|------|
| tree_loader.py: JSON → py_trees 节点映射 | 1 天 |
| command_action.py + human_gate.py: 自定义 Behaviour | 1.5 天 |
| engine.py: BehaviourTree 包装 + 生命周期 | 0.5 天 |
| blackboard_sync.py: Zenoh → Blackboard 同步 | 1 天 |
| snapshot_publisher.py: tick 快照 → Zenoh 发布 | 0.5 天 |
| Theia 后端适配: subscribe Zenoh → 转发 WebSocket | 0.5 天 |
| 前端适配: bt_tick_snapshot 数据源切换 | 0.5 天 |
| 测试 + 联调 | 1 天 |

---

## 验收标准

- [ ] py_trees BehaviourTree 正确加载 LangGraph 生成的 BT JSON
- [ ] tick_tock 以 10Hz 运行，pre_tick 同步 Blackboard，post_tick 发布快照
- [ ] CommandAction 通过 Command Resolver 发出指令并轮询状态
- [ ] HumanGate 发送 Directive 到 Zenoh，接收 Response 并映射为 SUCCESS/FAILURE
- [ ] Blackboard 实时反映 Zenoh 实体状态
- [ ] 每次 tick 快照通过 Zenoh 发布，Theia 后端转发到前端
- [ ] 前端行为树可视化（节点高亮、进度条）正常工作
- [ ] hot_swap 能在运行时替换行为树
- [ ] start/stop/pause/resume 生命周期正常
