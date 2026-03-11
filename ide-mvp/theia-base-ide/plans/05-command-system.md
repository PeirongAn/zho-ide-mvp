# Plan 05: 三层指令体系 (Python)

> 优先级: P0 | 预估工期: 5-6 天 | 依赖: Plan 01 + Plan 02 + Plan 04
> 实现语言: Python，作为 HMTA Service 的 `app/execution/command/` 模块

## 目标

实现设计文档中的三层指令模型：L1 Abstract Command → L2 Typed Command → L3 Protocol Command，将 BT 节点的意图与具体执行解耦。

## 当前系统分析

**现有实现**:
- bt-ticker.ts 中 ActionNode 直接通过 WebSocket 发送 `entity_control` 消息
- 消息格式: `{ action: 'MOVE_TO'/'PATROL'/'SCAN', params: {...} }`
- 没有翻译层，机器和人使用相同的消息格式
- 没有能力校验和状态检查

**差距**: 当前是 L1 直接到 L3，跳过了 L2 翻译层

## 任务分解

### 5.1 L1 — Abstract Command

**位置**: `hmta-service/app/schemas/command.py`

```python
from pydantic import BaseModel, Field
from uuid import uuid4

class AbstractCommand(BaseModel):
    command_id: str = Field(default_factory=lambda: str(uuid4()))
    intent: str                           # 意图标识 (Capability 命名空间)
    entity_id: str                        # 目标执行体
    params: dict = {}
    priority: str = "normal"              # normal / urgent / critical
    context: dict | None = None
    timeout_sec: float | None = None
```

**Intent 参数规范** (来自设计文档 2.4.2):

| Intent | params 字段 |
|--------|------------|
| `navigation.move_to` | `{target_zone, target_position?, formation?, speed?}` |
| `perception.scan_zone` | `{zone_id, mode, coverage_pattern?}` |
| `manipulation.disarm` | `{target_id, approach_direction?}` |
| `command.approve` | `{approval_target, options[], deadline_sec?}` |
| `command.override` | `{target_entity, override_action}` |
| `system.halt` | `{reason?}` |

### 5.2 Command Resolver（指令解析器）

**位置**: `hmta-service/app/execution/command/command_resolver.py`

**处理流程**:
```
接收 Abstract Command
  → Schema Registry 查询 entity_type + extensions
  → Capability Registry 校验能力匹配
  → 检查实体状态 (offline? comm_lost?)
  → 从 py_trees Blackboard 读取环境上下文
  → 按 entity_type 分发到对应 Translator
  → 返回指令状态句柄
```

```python
class CommandResolver:
    def __init__(self, schema_registry, capability_registry, zenoh_bridge):
        self.schema_registry = schema_registry
        self.capability_registry = capability_registry
        self.zenoh = zenoh_bridge
        self.commands: dict[str, CommandStatus] = {}

    def resolve(self, command: AbstractCommand) -> ResolveResult:
        entity = self.schema_registry.get(command.entity_id)
        if not entity:
            return ResolveResult(error="ENTITY_NOT_FOUND")

        if not self.capability_registry.has_capability(command.entity_id, command.intent):
            return ResolveResult(error="CAPABILITY_MISMATCH")

        if entity.get("status") == "offline":
            return ResolveResult(error="ENTITY_OFFLINE")

        if entity.get("entity_type") == "robot":
            typed_cmd = self.robot_translator.translate(command, entity)
            self._dispatch_robot(typed_cmd)
        else:
            directive = self.human_translator.translate(command, entity)
            self._dispatch_human(directive)

        self.commands[command.command_id] = CommandStatus(
            command_id=command.command_id, state="dispatched"
        )
        return ResolveResult(command_id=command.command_id)

    def get_status(self, command_id: str) -> CommandStatus:
        return self.commands.get(command_id, CommandStatus(state="unknown"))

    def _dispatch_robot(self, robot_cmd):
        """L2 → L3: 通过 Zenoh 发布到设备"""
        self.zenoh.session.put(
            f"zho/command/{robot_cmd.entity_id}",
            robot_cmd.model_dump_json()
        )

    def _dispatch_human(self, directive):
        """L2 → L3: 通过 Zenoh 发布到前端"""
        self.zenoh.session.put(
            f"zho/directive/{directive.entity_id}",
            directive.model_dump_json()
        )
```

**错误处理**:
| 错误 | BT 影响 |
|------|--------|
| CAPABILITY_MISMATCH | CommandAction → FAILURE |
| ENTITY_OFFLINE | CommandAction → FAILURE → Selector fallback |
| COMM_LOST | CommandAction → FAILURE → Selector fallback |

### 5.3 Robot Command Translator（机器指令翻译器）

**位置**: `hmta-service/app/execution/command/robot_translator.py`

```python
class RobotTranslator:
    def translate(self, command: AbstractCommand, entity: dict) -> RobotCommand:
        extensions = entity.get("extensions", {})
        intent_map = {
            "navigation.move_to": self._translate_navigate,
            "perception.scan_zone": self._translate_scan,
            "manipulation.mark_target": self._translate_mark,
            "system.halt": self._translate_halt,
        }
        translator = intent_map.get(command.intent, self._translate_generic)
        return translator(command, extensions)

    def _translate_navigate(self, cmd, ext) -> RobotCommand:
        locomotion = ext.get("locomotion", {})
        return RobotCommand(
            command_id=cmd.command_id,
            entity_id=cmd.entity_id,
            command_type="NAVIGATE",
            execution_params={
                "target": cmd.params.get("target_position") or cmd.params.get("target_zone"),
                "speed": cmd.params.get("speed") or locomotion.get("max_speed", 1.0),
                "obstacle_avoidance": True,
                "terrain_mode": locomotion.get("terrain_capability", ["flat"])[0],
            },
            success_criteria={"position_tolerance": 0.5, "timeout_sec": cmd.timeout_sec or 60},
            abort_conditions=self._build_abort_conditions(ext),
            fallback_behavior="return_to_last_waypoint",
        )

    def _build_abort_conditions(self, ext) -> list[dict]:
        conditions = [
            {"type": "comm_lost", "timeout_sec": 10},
            {"type": "obstacle_stuck", "duration_sec": 15},
        ]
        battery = ext.get("battery", {})
        if battery:
            conditions.append({"type": "battery_low", "threshold": 0.15})
        return conditions
```

### 5.4 Human Command Translator（人员指示翻译器）

**位置**: `hmta-service/app/execution/command/human_translator.py`

```python
import py_trees

class HumanTranslator:
    def translate(self, command: AbstractCommand, entity: dict) -> HumanDirective:
        extensions = entity.get("extensions", {})
        bb = py_trees.blackboard.Client(name="human_translator")

        situation = self._build_situation_briefing(command, bb)
        options = self._build_decision_options(command, entity, extensions)
        authority = extensions.get("authority_level", "operator")
        options = self._filter_by_authority(options, authority)

        return HumanDirective(
            directive_id=command.command_id,
            entity_id=command.entity_id,
            directive_type=self._intent_to_directive_type(command.intent),
            task_description=self._generate_description(command),
            situation_briefing=situation,
            recommended_action=self._generate_recommendation(command, situation),
            decision_options=options,
            constraints_reminder=self._extract_constraints(command),
            urgency=command.priority,
            expected_response={"type": "decision_selection", "required_fields": ["selected_option"]},
        )

    def _build_situation_briefing(self, command, bb) -> dict:
        """从 py_trees Blackboard 聚合态势信息"""
        briefing = {}
        # 读取相关 zone 状态
        zone_id = command.params.get("zone_id") or command.params.get("target_zone")
        if zone_id:
            briefing["zone_status"] = bb.get(f"zones/{zone_id}", default={})
        # 读取其他实体位置
        # ... (从 Blackboard entities/* 中聚合)
        return briefing
```

### 5.5 Response Resolver（人员回复处理器）

**位置**: `hmta-service/app/execution/command/response_resolver.py`

```python
import py_trees

class ResponseResolver:
    def __init__(self, command_resolver: CommandResolver):
        self.command_resolver = command_resolver

    def handle_response(self, response: HumanResponse):
        """处理人员回复，更新 Blackboard 和指令状态"""
        bb = py_trees.blackboard.Client(name="response_resolver")

        option = response.selected_option
        if option in ("approve", "proceed"):
            bb.set("approval_result", "approved")
            self.command_resolver.update_status(response.response_id, "completed")
        elif option in ("reject", "abort"):
            bb.set("approval_result", "rejected")
            bb.set("rejection_reason", response.reason or "")
            self.command_resolver.update_status(response.response_id, "failed")
        elif option == "approve_with_conditions":
            bb.set("approval_result", "approved")
            bb.set("approval_conditions", response.conditions or "")
            self.command_resolver.update_status(response.response_id, "completed")
        elif option == "request_recheck":
            bb.set("recheck_requested", True)
            self.command_resolver.update_status(response.response_id, "failed")
```

### 5.6 Device Protocol Adapter (L3)

**位置**: `hmta-service/app/execution/command/device_adapter.py`

**职责**: 接收设备回调，触发 FSM 转移和 Blackboard 更新

```python
class DeviceAdapter:
    def __init__(self, zenoh_bridge, fsm_manager, command_resolver):
        self.zenoh = zenoh_bridge
        self.fsm = fsm_manager
        self.resolver = command_resolver

    def start(self):
        """订阅设备回调 topic"""
        self.zenoh.session.declare_subscriber(
            "zho/device/*/callback",
            lambda sample: self._handle_callback(sample)
        )

    def _handle_callback(self, sample):
        data = json.loads(sample.payload.to_string())
        entity_id = data["entity_id"]
        event = data["event"]
        bb = py_trees.blackboard.Client(name="device_adapter")

        # 触发 FSM 转移
        self.fsm.trigger(entity_id, event)

        # 更新 Blackboard
        EVENT_HANDLERS = {
            "waypoint_reached": lambda: bb.set(f"entities/{entity_id}/current_zone", data.get("zone")),
            "scan_complete_clear": lambda: (
                bb.set(f"zones/{data['zone']}/explored", True),
                bb.set(f"zones/{data['zone']}/cleared", True),
            ),
            "explosive_detected": lambda: bb.set(f"entities/{entity_id}/detection", data),
            "navigation_failed": lambda: bb.set(f"entities/{entity_id}/alerts", [data]),
            "comm_lost": lambda: bb.set(f"entities/{entity_id}/comm_status", "offline"),
            "stuck": lambda: bb.set(f"entities/{entity_id}/alerts", [{"type": "stuck", **data}]),
            "battery_low": lambda: bb.set(f"entities/{entity_id}/alerts", [{"type": "battery_low", **data}]),
        }
        handler = EVENT_HANDLERS.get(event)
        if handler:
            handler()

        # 更新指令状态 (如果有关联的 command_id)
        command_id = data.get("command_id")
        if command_id:
            if event in ("waypoint_reached", "scan_complete_clear", "disarm_complete"):
                self.resolver.update_status(command_id, "completed")
            elif event in ("navigation_failed", "comm_lost", "stuck"):
                self.resolver.update_status(command_id, "failed")
```

### 5.7 Human Response 接收 (Zenoh 订阅)

**位置**: `hmta-service/app/execution/command/human_adapter.py`

```python
class HumanAdapter:
    def __init__(self, zenoh_bridge, response_resolver):
        self.zenoh = zenoh_bridge
        self.resolver = response_resolver

    def start(self):
        """订阅前端通过 Theia 转发的人员回复"""
        self.zenoh.session.declare_subscriber(
            "zho/response/*",
            lambda sample: self._handle_response(sample)
        )

    def _handle_response(self, sample):
        data = json.loads(sample.payload.to_string())
        response = HumanResponse(**data)
        self.resolver.handle_response(response)
```

---

## Zenoh Topic 约定 (指令体系)

| Topic | 方向 | L层 | 用途 |
|-------|------|-----|------|
| `zho/command/{entity_id}` | HMTA → UE/设备 | L3 | 下发 Robot Command |
| `zho/directive/{entity_id}` | HMTA → Theia → 前端 | L3 | 下发 Human Directive |
| `zho/response/{directive_id}` | 前端 → Theia → HMTA | L3 | 人员回复 |
| `zho/device/*/callback` | UE/设备 → HMTA | L3 | 设备回调 (完成/失败/异常) |

## 整体集成链路

```
py_trees CommandAction.update()
  → 构造 AbstractCommand { intent, entity_id, params }
  → CommandResolver.resolve(command)
     → SchemaRegistry.get(entity_id) → entity_type
     → CapabilityRegistry.has_capability() → 校验
     → if robot: RobotTranslator.translate()
                  → Zenoh publish zho/command/{entity_id}
     → if human: HumanTranslator.translate()
                  → Zenoh publish zho/directive/{entity_id}
  → CommandAction 返回 RUNNING
  → 后续 tick: CommandResolver.get_status(command_id)
     → completed → SUCCESS / failed → FAILURE

设备回调: zho/device/*/callback → DeviceAdapter
  → FSM Manager.trigger() → Blackboard 更新 → ConditionNode 重评估

人员回复: zho/response/* → HumanAdapter → ResponseResolver
  → Blackboard 更新 → HumanGate.update() → SUCCESS/FAILURE
```

## 验收标准

- [ ] CommandAction 通过 CommandResolver 发出 Abstract Command
- [ ] CommandResolver 校验能力匹配、检查实体状态
- [ ] RobotTranslator 读取 extensions 生成精确控制指令 (L2)
- [ ] HumanTranslator 从 py_trees Blackboard 聚合态势生成人员指示 (L2)
- [ ] Robot Command 通过 Zenoh `zho/command/*` 下发到 UE
- [ ] Human Directive 通过 Zenoh `zho/directive/*` 下发到前端
- [ ] 设备回调通过 DeviceAdapter 触发 FSM 转移和 Blackboard 更新
- [ ] 人员回复通过 ResponseResolver 映射为 BT 状态
- [ ] 指令状态管理：dispatched → executing → completed/failed
- [ ] 错误处理：offline/comm_lost 正确触发 FAILURE
