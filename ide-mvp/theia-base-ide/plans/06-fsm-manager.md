# Plan 06: FSM 状态机管理器 (Python)

> 优先级: P1 | 预估工期: 2-3 天 | 依赖: Plan 04 (py_trees Blackboard)
> 实现语言: Python，作为 HMTA Service 的 `app/execution/fsm/` 模块
> 可考虑使用 `python-statemachine` 库简化实现

## 目标

为每个执行体维护独立的有限状态机实例，处理状态转移，并将状态同步到 py_trees Blackboard。

## 框架选择

| 方案 | 说明 | 推荐度 |
|------|------|--------|
| **python-statemachine** | 成熟的 Python FSM 库，声明式定义，内置 guard/action/listener | **首选** |
| transitions | 轻量 FSM 库，字典驱动 | 备选 |
| 手写 | 简单但无 guard/listener | 不推荐 |

`python-statemachine` 的优势：
- 声明式状态/转移定义，代码即文档
- 内置 `on_enter_state` / `on_exit_state` 回调
- 内置 guard 条件
- 支持转移历史

## 任务分解

### 6.1 Robot FSM 定义

**位置**: `hmta-service/app/execution/fsm/robot_fsm.py`

```python
from statemachine import StateMachine, State

class RobotFSM(StateMachine):
    # States
    idle = State(initial=True)
    moving = State()
    scanning = State()
    target_marked = State()
    disarming = State()
    stuck = State()
    sensor_fault = State()
    battery_low = State()
    offline = State()

    # Normal transitions
    move_command = idle.to(moving)
    waypoint_reached = moving.to(idle)
    scan_command = idle.to(scanning)
    scan_complete = scanning.to(idle)
    explosive_detected = scanning.to(target_marked)
    disarm_command = target_marked.to(disarming)
    disarm_complete = disarming.to(idle)

    # Recovery
    navigation_failed = moving.to(stuck)
    stuck_resolved = stuck.to(idle)

    # Global exceptions (from any state)
    sensor_failure = (
        idle.to(sensor_fault) |
        moving.to(sensor_fault) |
        scanning.to(sensor_fault)
    )
    battery_low_event = (
        idle.to(battery_low) |
        moving.to(battery_low) |
        scanning.to(battery_low)
    )
    comm_lost = (
        idle.to(offline) |
        moving.to(offline) |
        scanning.to(offline) |
        target_marked.to(offline) |
        disarming.to(offline)
    )
    comm_restored = offline.to(idle)

    def on_enter_state(self, state, event):
        """状态变化回调 → 同步到 Blackboard"""
        if self._sync_callback:
            self._sync_callback(self.entity_id, state.id, event)

    def __init__(self, entity_id: str, sync_callback=None):
        self.entity_id = entity_id
        self._sync_callback = sync_callback
        super().__init__()
```

### 6.2 Human FSM 定义

**位置**: `hmta-service/app/execution/fsm/human_fsm.py`

```python
from statemachine import StateMachine, State

class HumanFSM(StateMachine):
    idle = State(initial=True)
    briefed = State()
    deciding = State()
    executing = State()
    reporting = State()
    overloaded = State()
    fatigued = State()
    unresponsive = State()

    # Normal flow
    directive_received = idle.to(briefed)
    briefing_acknowledged = briefed.to(deciding)
    decision_made = deciding.to(executing)
    task_reported = executing.to(reporting)
    report_submitted = reporting.to(idle)

    # Approval shortcut
    approval_requested = idle.to(deciding)
    approval_given = deciding.to(idle)

    # Global exceptions
    overloaded_event = (
        idle.to(overloaded) |
        briefed.to(overloaded) |
        deciding.to(overloaded) |
        executing.to(overloaded)
    )
    fatigue_detected = (
        idle.to(fatigued) |
        executing.to(fatigued)
    )
    no_response = (
        briefed.to(unresponsive) |
        deciding.to(unresponsive)
    )
    recovered = (
        unresponsive.to(idle) |
        overloaded.to(idle) |
        fatigued.to(idle)
    )

    def on_enter_state(self, state, event):
        if self._sync_callback:
            self._sync_callback(self.entity_id, state.id, event)

    def __init__(self, entity_id: str, sync_callback=None):
        self.entity_id = entity_id
        self._sync_callback = sync_callback
        super().__init__()
```

### 6.3 FSM Manager

**位置**: `hmta-service/app/execution/fsm/fsm_manager.py`

```python
import py_trees
import time
import logging

logger = logging.getLogger(__name__)

class FSMManager:
    def __init__(self):
        self.instances: dict[str, StateMachine] = {}
        self.history: list[dict] = []

    def create_instance(self, entity_id: str, entity_type: str):
        callback = self._on_state_change
        if entity_type == "robot":
            self.instances[entity_id] = RobotFSM(entity_id, sync_callback=callback)
        elif entity_type == "human":
            self.instances[entity_id] = HumanFSM(entity_id, sync_callback=callback)

    def load_definitions(self, fsm_defs: list[dict]):
        """从生成侧输出的 FSM 定义创建实例"""
        for fsm_def in fsm_defs:
            entity_id = fsm_def["entity_id"]
            entity_type = fsm_def["entity_type"]
            self.create_instance(entity_id, entity_type)

    def trigger(self, entity_id: str, event: str) -> bool:
        fsm = self.instances.get(entity_id)
        if not fsm:
            logger.warning(f"FSM not found for {entity_id}")
            return False
        try:
            fsm.send(event)
            return True
        except Exception as e:
            logger.warning(f"FSM transition failed: {entity_id}.{event} - {e}")
            return False

    def get_state(self, entity_id: str) -> str | None:
        fsm = self.instances.get(entity_id)
        return fsm.current_state.id if fsm else None

    def sync_to_blackboard(self):
        """将所有实体 FSM 状态写入 py_trees Blackboard (每个 tick 前调用)"""
        bb = py_trees.blackboard.Client(name="fsm_manager")
        for entity_id, fsm in self.instances.items():
            bb.set(f"entities/{entity_id}/fsm_state", fsm.current_state.id)

    def _on_state_change(self, entity_id: str, new_state: str, event: str):
        record = {
            "entity_id": entity_id,
            "to": new_state,
            "trigger": event,
            "timestamp": time.time(),
        }
        self.history.append(record)
        logger.info(f"FSM [{entity_id}] → {new_state} (trigger: {event})")

    def get_transition_history(self, entity_id: str | None = None) -> list[dict]:
        if entity_id:
            return [r for r in self.history if r["entity_id"] == entity_id]
        return self.history
```

### 6.4 与执行引擎集成

已在 Plan 04 中定义：

```python
# engine.py → pre_tick_handler
def pre_tick(tree):
    fsm_manager.sync_to_blackboard()  # 每个 tick 前同步 FSM 状态

# device_adapter.py → 设备回调时
fsm_manager.trigger(entity_id, event)  # 触发 FSM 转移
```

**协作链路**:
```
设备回调 → DeviceAdapter → FSM Manager.trigger()
  → FSM 状态转移 → on_enter_state 回调 → 记录历史
  → pre_tick: FSM Manager.sync_to_blackboard()
  → py_trees Blackboard 更新
  → BT ConditionNode 读取 → 驱动分支切换
```

### 6.5 与 ContextIndexer 的协调

| 维度 | ContextIndexer (Theia 侧) | FSM Manager (Python 侧) |
|------|--------------------------|-------------------------|
| 数据源 | Zenoh 实体物理状态 (position, battery) | BT 指令体系驱动的逻辑状态 |
| 更新方式 | Zenoh subscribe 被动接收 | trigger() 主动转移 |
| 消费者 | 前端 Node Panel 展示 | py_trees Blackboard → BT ConditionNode |
| 关系 | 物理状态变化 → Zenoh → BlackboardSync → FSM trigger | 逻辑状态 → Blackboard → BT |

## 验收标准

- [ ] RobotFSM / HumanFSM 使用 python-statemachine 声明式定义
- [ ] FSMManager 能为每个实体创建独立实例
- [ ] trigger() 能正确执行状态转移，失败时静默忽略 + 日志
- [ ] 全局异常转移 (comm_lost 等) 从任意状态正确工作
- [ ] sync_to_blackboard() 将所有实体 FSM 状态写入 py_trees Blackboard
- [ ] on_enter_state 回调记录转移历史
- [ ] 异常状态 (Stuck/Offline/BatteryLow) 写入 Blackboard 后触发 BT fallback
