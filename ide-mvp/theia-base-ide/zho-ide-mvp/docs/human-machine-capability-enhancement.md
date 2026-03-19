# 人机能力建模增强 + 任务分配联合优化设计

> **文档版本**：v1.0  
> **定位**：设计记忆文档，记录人机协同任务分配系统的能力建模增强与分配优化的完整设计规划  
> **范围**：超图能力建模扩展、协议字段变更、分配器联合优化、BT 生成模式驱动

---

## 目录

- [1. 设计背景与动机](#1-设计背景与动机)
- [2. 三大设计概念](#2-三大设计概念)
- [3. 三种人机协作模式](#3-三种人机协作模式)
- [4. 超图能力建模扩展](#4-超图能力建模扩展)
- [5. 人类设备能力抽象：三层模型](#5-人类设备能力抽象三层模型)
- [6. 能力参数签名 param_defs](#6-能力参数签名-param_defs)
- [7. 协议字段变更](#7-协议字段变更)
- [8. 分配器联合优化](#8-分配器联合优化)
- [9. BT 生成模式驱动](#9-bt-生成模式驱动)
- [10. 实现清单与改动文件](#10-实现清单与改动文件)

---

## 1. 设计背景与动机

### 1.1 当前架构的断裂点

当前 HMTA 的 LangGraph 管线为：

```
task_planner (LLM) → allocator (超图打分) → bt_builder (LLM) → validator (规则)
```

存在以下问题：

| 问题 | 现象 | 根因 |
|------|------|------|
| CapabilityMode 是死数据 | `MODE_AUTONOMOUS / MODE_SUPERVISED / MODE_REMOTE_CONTROL` 存在于超图但不影响任何行为 | 分配器、BT 生成器均未读取 mode |
| 人和机器一视同仁 | 分配器逐子任务独立选最佳候选人，不考虑人类注意力全局预算 | 缺少注意力约束维度 |
| BT 结构靠 LLM 猜 | `humanGate` 节点何时插入由 LLM prompt 控制，不一致且不可靠 | 缺少模式驱动的 BT 模板 |
| 能力参数无人填充 | UE 的 `follow_by_path` 需要 `waypoints`，但 LLM 不知道坐标，链路中无人生成 | 缺少参数签名 `param_defs` 和参数解析管线 |
| 人类设备能力不透明 | 人类穿戴了什么设备、能支持什么交互，系统完全不知道 | 人类注册时无设备信息 |

### 1.2 目标架构

```
task_planner → allocator(联合优化) → bt_builder(模式驱动) → validator
                  ↓                       ↓
          输出不仅是"谁做什么"        根据协作模式生成不同BT结构
          还有"以什么模式合作"        而非LLM自己猜
          以及"人类注意力分配"
```

---

## 2. 三大设计概念

本次增强围绕三个核心设计概念：

1. **不同自主等级的机器人需要人介入的程度与形式是不同的**  
   - `MODE_AUTONOMOUS` 的 patrol 不需要人参与
   - `MODE_REMOTE_CONTROL` 的 follow_by_path 需要人画路径
   - 自主等级应驱动交互模式，而非被忽略

2. **人机合理分配，让各自的能力最大发挥**  
   - 机器人擅长重复性、高风险、持续性任务
   - 人类擅长判断、决策、创造性任务
   - 分配器应全局优化，而非独立逐任务打分

3. **人的精力放在更重要的事，同时可以辅助低自主等级的机器**  
   - 人类注意力是稀缺资源，需要预算化管理
   - 高优先级决策任务先锁定人类注意力
   - 剩余注意力用于辅助监督低自主机器

---

## 3. 三种人机协作模式

| 协作模式 | 定义 | 对应 CapabilityMode | 人类角色 | 人类注意力成本 |
|---------|------|-------------------|---------|------------|
| **任务式** | 人发指令，机器自主执行 | `MODE_AUTONOMOUS` | 无 / 事后通知 | **0.0** |
| **伙伴式** | 人机协同，互相补充 | `MODE_SUPERVISED` | 审核者 / 监督者 | **0.1 ~ 0.3** |
| **代理式** | 人通过机器行动 | `MODE_REMOTE_CONTROL` | 操控者 | **0.5 ~ 1.0** |

### 协作模式与设备需求

| 协作模式 | 最低通道需求 | 最低设备配置 |
|---------|-----------|-----------|
| 任务式 | `tap_command` | 指环 |
| 伙伴式 | `spatial_view` + `tap_command` | XR 眼镜 + 指环 |
| 代理式 | `spatial_view` + `gesture_control` + `force_feedback` | XR 眼镜 + 手套 |

---

## 4. 超图能力建模扩展

### 4.1 节点类型 (HNode.kind)

| kind | 含义 | 实例 | 关键属性 |
|------|------|------|---------|
| `entity` | 执行体（人或机器） | `robot_A`, `operator_1` | `entity_type`, `status`, `position`, `autonomy_level` |
| `device` | 人的穿戴设备 | `ring_01`, `xr_01`, `glove_01` | `device_type`, `status`, `battery` |
| `channel` | 交互通道 | `tap_command`, `spatial_view` | `direction` (input/output/both) |
| `capability` | 能力 | `navigation`, `patrol`, `approve` | `category`, `parent`, `param_defs` |
| `task` | 子任务 | `task_patrol_zone_a` | `priority`, `required_capabilities`, `termination` |

### 4.2 超边类型 (HEdge.kind)

| kind | 语义 | 连接的节点 | weight 含义 | 示例 |
|------|------|----------|-----------|------|
| `equips` | 人穿戴了设备 | {entity, device} | 1.0 | `{operator_1, xr_01}` |
| `provides` | 设备提供通道 | {device, channel} | 1.0 | `{xr_01, spatial_view}` |
| `enables` | 通道组合启用能力 | {channel₁, …, capability} | 1.0 | `{spatial_view, gesture_control, path_planning}` |
| `has_capability` | 实体拥有能力 | {entity, capability} | 熟练度 0~1 | `{robot_A, navigation}` w=0.9 |
| `requires` | 任务需要能力 | {task, capability₁, …} | 重要度 | `{task_侦察, navigation, detect}` |
| `collaborates` | 多实体协作 | {entity₁, …, task} | 协同增益 | `{robot_A, operator_1, task_巡逻}` |

### 4.3 关系总图

```
entity(人) ──equips──▶ device ──provides──▶ channel ─┐
                                                     ├─enables──▶ capability
                                                     │               │
entity(机器) ─────────has_capability─────────────────▶│          has_capability
                                                     │               │
                                                     │               ▼
                                           task ◀──requires── capability
                                            ▲
                                            │
                                       collaborates
                                            │
                                    {entity₁, entity₂, …}
```

### 4.4 核心设计点

- **机器人到能力是一跳**：`entity --[has_capability]--> capability`
- **人到能力是三跳**：`entity --[equips]--> device --[provides]--> channel`，然后 `{channels} --[enables]--> capability`，最后推算写入 `has_capability`
- **分配器只看 `has_capability` 和 `requires`**，不关心能力是怎么来的
- **`enables` 是真正的超边**——连接 N 个通道 + 1 个能力，表达"这些通道缺一不可"

### 4.5 设备离线自动降级

```
xr_01 掉线:
  1. 更新 device 节点 attrs.status = "offline"
  2. 移除 equips 边 (operator_1 → xr_01)
  3. xr_01 的 provides 边失效 → spatial_view 不再可用
  4. enables 边检查：path_planning 需要 {spatial_view, gesture_control}
     → spatial_view 缺失 → 条件不满足
  5. 移除 has_capability 边 (operator_1 → path_planning)
  6. operator_1 可用协作模式降级：代理式/伙伴式 → 仅任务式
  7. 若当前有活跃任务依赖 path_planning → 触发 replan
```

---

## 5. 人类设备能力抽象：三层模型

```
┌─────────────────────────────────────────────────┐
│  Layer 3: Effective Capabilities (有效能力)       │
│  ── 人的认知能力 × 设备提供的通道 = 实际可用能力    │
│  approve, path_planning, teleoperation, observe  │
├─────────────────────────────────────────────────┤
│  Layer 2: Interaction Channels (交互通道)          │
│  ── 每个设备提供一组通道                           │
│  tap_command, haptic_alert, spatial_view,         │
│  ar_marking, gesture_control, force_feedback      │
├─────────────────────────────────────────────────┤
│  Layer 1: Physical Devices (物理设备)              │
│  ── 人实际穿戴的硬件                              │
│  ring, xr_glasses, glove, headset                │
└─────────────────────────────────────────────────┘
```

### 5.1 设备 → 通道映射

| 设备 | 提供的交互通道 | 通道方向 |
|------|-------------|---------|
| 指环 (ring) | `tap_command`, `haptic_alert` | 输入 + 输出 |
| XR 眼镜 (xr_glasses) | `spatial_view`, `ar_marking`, `gaze_select`, `video_feed` | 主要输出 + 少量输入 |
| 数据手套 (glove) | `gesture_control`, `hand_tracking`, `force_feedback` | 输入 + 输出 |
| 语音耳麦 (headset) | `voice_command`, `audio_alert` | 输入 + 输出 |

### 5.2 通道组合 → 有效能力

| 有效能力 | 所需通道（最低） | 对应协作模式 |
|---------|---------------|------------|
| `approve` (审批) | `tap_command` | 任务式 |
| `quick_command` (快速指令) | `tap_command` 或 `voice_command` | 任务式 |
| `observe` (态势观察) | `spatial_view` | 伙伴式 |
| `ar_annotate` (AR 标注) | `spatial_view` + `gaze_select` | 伙伴式 |
| `path_planning` (路径规划) | `spatial_view` + `gesture_control` | 伙伴式 / 代理式 |
| `teleoperation` (远程操控) | `spatial_view` + `gesture_control` + `force_feedback` | 代理式 |

### 5.3 设备组合与可用模式

| 设备组合 | 可用通道 | 可支持的协作模式 |
|---------|--------|--------------|
| 指环 only | `tap_command`, `haptic_alert` | 任务式 |
| 指环 + XR 眼镜 | + `spatial_view`, `ar_marking`, `gaze_select` | 任务式 + 伙伴式 |
| 指环 + XR + 手套 | + `gesture_control`, `hand_tracking`, `force_feedback` | 任务式 + 伙伴式 + 代理式 |

---

## 6. 能力参数签名 param_defs

### 6.1 问题

UE 上传的 capabilities 本质上是**函数**，例如 `follow_by_path(waypoints, speed, loop)`。但当前协议中 `params` 只是静态配置元数据（`max_speed: "3.0"`），不描述"调用这个函数时需要传什么参数"。

### 6.2 参数来源分层

不同类型的参数由不同角色在不同阶段生成：

| 参数类型 | 生成者 | 阶段 | 示例 |
|---------|--------|------|------|
| 函数签名 | UE 声明 | 注册时 | `follow_by_path` 需要 `waypoints`, `speed` |
| 战略参数 | LLM | BT 生成时 | "巡逻 zone_alpha"、"速度中等" |
| 空间参数 | 人类操作员 | BT 执行前/中 | Minimap 选点生成 waypoints |
| 配置参数 | 能力自身元数据 | 注册时 | max_speed=3.0, sensor_range=50 |
| 运行时参数 | 实体状态 | 执行时 | 当前位置、电量 |

### 6.3 param_def 字段规范

| 字段 | 类型 | 必填 | 说明 |
|------|------|------|------|
| `name` | string | 是 | 参数名：`"waypoints"`, `"target"`, `"speed"` |
| `type` | string | 是 | 数据类型：`"vec3"`, `"array<vec3>"`, `"float"`, `"string"`, `"bool"` |
| `required` | bool | 是 | 调用时是否必填 |
| `source` | string | 是 | 来源优先级链：`"llm"`, `"human"`, `"runtime"`, `"config"`，`\|` 分隔 |
| `input_mode` | string | 是 | 人类交互方式：`"auto"`, `"point_pick"`, `"path_draw"`, `"region_select"`, `"text_input"`, `"select"` |
| `default_value` | string | 否 | 默认值 |
| `enum` | string[] | 否 | 可选值列表 |
| `description` | string | 否 | 参数说明 |

### 6.4 三种能力的参数对比

| 能力 | UE 期望收到 | `source` | `input_mode` | 人类交互 |
|------|-----------|----------|-------------|---------|
| `navigation.move_to` | 单个目标点 `{x,y,z}` | `llm\|human` | `point_pick` | LLM 能给就用，否则人选 |
| `patrol` | 区域+模式 `{zone, pattern}` | `llm` | `auto` | 不需要人参与 |
| `follow_by_path` | 路径点数组 `[{x,y,z},...]` | `human` | `path_draw` | 必须人画路径 |

### 6.5 ParamResolver 执行流程

```
BT node params (LLM 填的)
    ↓
ParamResolver.resolve(intent, entity_id, bt_params)
    ├── source="llm" 且值存在且类型匹配  → 直接使用
    ├── source="config"                  → 从 capability 注册配置取
    ├── source="runtime"                 → 从实体当前状态取
    ├── source="human" 或 LLM 值缺失     → 挂起 BT 节点，发 HumanDirective
    │                                       等待 HumanResponse → 合并
    └── 有 default_value                 → 使用默认值
    ↓
完整 execution_params → 下发 UE
```

---

## 7. 协议字段变更

### 7.1 机器实体注册 (`zho/entity/registry`)

在 `structured_capabilities` 的每个 capability 中新增 `param_defs` 数组：

```json
{
  "entity_id": "warhound-01",
  "category": "ENTITY_MACHINE",
  "action": "REG_REGISTER",
  "structured_capabilities": [
    {
      "id": "follow_by_path",
      "name": "路径跟随",
      "mode": "MODE_REMOTE_CONTROL",
      "proficiency": 1.0,
      "params": { "max_speed": "3.0" },
      "param_defs": [
        {
          "name": "waypoints",
          "type": "array<vec3>",
          "required": true,
          "source": "human",
          "input_mode": "path_draw",
          "description": "路径点序列，UE 严格跟随"
        },
        {
          "name": "speed",
          "type": "float",
          "required": false,
          "source": "llm",
          "input_mode": "auto",
          "default_value": "1.5"
        }
      ]
    }
  ]
}
```

**向后兼容**：无 `param_defs` 的老格式仍正常注册，走降级路径（所有参数由 LLM 或 generic 翻译器处理）。

### 7.2 人类实体注册 (`zho/entity/registry`)

新增 `devices`, `authority_level`, `cognitive_profile`：

```json
{
  "entity_id": "operator-01",
  "display_name": "操作员张三",
  "category": "ENTITY_HUMAN",
  "role": "ROLE_OPERATOR",
  "action": "REG_REGISTER",
  "authority_level": "operator",
  "devices": [
    {
      "device_id": "ring_01",
      "type": "ring",
      "status": "online",
      "channels": ["tap_command", "haptic_alert"],
      "constraints": { "battery": 0.95 }
    },
    {
      "device_id": "xr_01",
      "type": "xr_glasses",
      "status": "online",
      "channels": ["spatial_view", "ar_marking", "gaze_select", "video_feed"],
      "constraints": { "battery": 0.80 }
    },
    {
      "device_id": "glove_01",
      "type": "glove",
      "status": "online",
      "channels": ["gesture_control", "hand_tracking", "force_feedback"],
      "constraints": { "battery": 0.70 }
    }
  ],
  "cognitive_profile": {
    "max_concurrent_tasks": 3,
    "decision_accuracy": 0.85,
    "avg_response_sec": 8.0
  }
}
```

### 7.3 人类状态上报 (`zho/entity/{id}/state`)

新增 `device_status` 和 `current_task_count`：

```json
{
  "entity_id": "operator-01",
  "category": "ENTITY_HUMAN",
  "state": "ELS_IDLE",
  "cognitive_load": 0.3,
  "fatigue_level": 0.1,
  "current_task_count": 1,
  "device_status": [
    { "device_id": "ring_01",  "status": "online",  "battery": 0.90 },
    { "device_id": "xr_01",   "status": "online",  "battery": 0.75 },
    { "device_id": "glove_01", "status": "offline", "battery": 0.0  }
  ],
  "timestamp": 1741824512345
}
```

### 7.4 交互通道标准枚举

| 通道 ID | 方向 | 来源设备 | 说明 |
|---------|------|---------|------|
| `tap_command` | input | ring | 轻触指令 |
| `haptic_alert` | output | ring | 震动反馈 |
| `spatial_view` | output | xr_glasses | 3D 空间视图叠加 |
| `ar_marking` | both | xr_glasses | AR 标注 |
| `gaze_select` | input | xr_glasses | 注视选择 |
| `video_feed` | output | xr_glasses | 实时视频流 |
| `gesture_control` | input | glove | 手势操控 |
| `hand_tracking` | input | glove | 手部精确追踪 |
| `force_feedback` | output | glove | 力反馈 |
| `voice_command` | input | headset | 语音指令 |
| `audio_alert` | output | headset | 音频提醒 |

---

## 8. 分配器联合优化

### 8.1 当前问题

当前 `allocator_node` 逐子任务独立选最佳候选人，存在两个问题：

1. **不考虑全局人类注意力预算**：可能把人分配给多个需要高注意力的任务
2. **不考虑协作模式可行性**：不检查人类是否有设备支持所需的协作模式

### 8.2 新分配器输出

分配结果从仅包含 `assigned_entity_ids` 扩展为：

```python
subtask["assigned_entity_ids"] = ["robot_C"]
subtask["interaction"] = {
    "mode": "remote_control",           # 来自 capability 的 CapabilityMode
    "collaboration": "proxy",           # 任务式/伙伴式/代理式
    "human_supervisor": "operator_1",   # 分配的监督/操控者
    "attention_cost": 0.8,              # 消耗的注意力比例
    "bt_pattern": "human_plan_then_execute",  # 驱动 BT 结构
}
```

### 8.3 联合优化目标

```
输入:
  - N 个子任务，每个有 required_capabilities
  - M 个实体（机器人+人类），每个 capability 有 mode
  - 人类注意力预算 = 1.0

优化目标:
  maximize  Σ capability_match_score(task_i, entity_j)
  subject to:
    Σ attention_cost(assignment_k) ≤ human_attention_budget  (人类约束)
    entity_j has required capabilities                       (能力约束)
    human has required channels for collaboration mode       (设备约束)
    高优先级任务优先锁定人类注意力                               (优先级约束)
```

### 8.4 分配流程

```
1. 构建超图（含 device/channel 节点）
2. 为每个人类实体推算有效能力（EffectiveCapabilityResolver）
3. 按优先级排序子任务（高优先级先分配）
4. 对每个子任务:
   a. 找出能力匹配的候选机器人
   b. 对每个候选机器人，确定所需 capability 的 mode
   c. 根据 mode 确定协作模式和注意力成本
   d. 检查当前在线人类的可用设备是否支持该协作模式
   e. 检查人类剩余注意力预算是否充足
   f. 综合打分（能力匹配 + 注意力效率 + 协同增益）
   g. 选择最优 (机器人, 人类监督者) 配对
   h. 扣减人类注意力预算
5. 输出分配结果 + 协作模式 + BT 模板标识
```

### 8.5 注意力成本计算

| CapabilityMode | 协作模式 | 基础注意力成本 | 说明 |
|---|---|---|---|
| `MODE_AUTONOMOUS` | 任务式 | 0.0 | 无需人类参与 |
| `MODE_SUPERVISED` | 伙伴式 | 0.15 | 定期审核 |
| `MODE_REMOTE_CONTROL` | 代理式 | 0.8 | 持续操控 |

实际成本 = 基础成本 × 任务复杂度系数 × 持续时间系数

---

## 9. BT 生成模式驱动

### 9.1 当前问题

`bt_builder.md` 中 `humanGate` 的使用规则是模糊的文字描述（"仅用于危险/不可逆操作"），LLM 经常猜错何时需要人类介入。

### 9.2 模式驱动的 BT 结构模板

分配器输出的 `bt_pattern` 字段直接驱动 BT 结构：

| `bt_pattern` | 适用场景 | BT 结构 |
|---|---|---|
| `autonomous` | 全自主执行 | `action(intent, robot)` |
| `supervised_report` | 执行后汇报 | `sequence(action(intent, robot), action(report, human))` |
| `human_approve_execute` | 先审批再执行 | `sequence(humanGate(approve, human), action(intent, robot))` |
| `human_plan_execute` | 人规划路径 + 机器执行 | `sequence(humanGate(plan_path, human), action(follow_by_path, robot))` |
| `human_remote_control` | 人直接操控 | `humanGate(remote_operate, human, robot)` |

### 9.3 bt_builder.md 增强

在 prompt 中新增规则：

```
## Interaction Pattern Rules (from Allocator)
Each subtask in the Task Plan now includes an `interaction` object with:
- `collaboration`: "task_based" | "partner" | "proxy"
- `bt_pattern`: the BT structure template to use
- `human_supervisor`: the human entity assigned for supervision (if any)

You MUST follow the bt_pattern. Do NOT add humanGate nodes unless the pattern requires them.
Do NOT remove humanGate nodes when the pattern includes them.
```

### 9.4 协作模式与自主等级的对应

| 机器人自主等级 | 适配协作模式 | 人需要什么设备 | BT 模板 |
|-------------|-------------|-------------|---------|
| `fully_autonomous` | 任务式 | 指环即可 | `autonomous` |
| `semi_autonomous` | 伙伴式 | XR + 指环 | `supervised_report` 或 `human_approve_execute` |
| `teleoperated` | 代理式 | XR + 手套 + 指环 | `human_plan_execute` 或 `human_remote_control` |

---

## 10. 实现清单与改动文件

### 10.1 Phase 1: 超图扩展 + 协议

| 任务 | 文件 | 改动 |
|------|------|------|
| 扩展节点/超边类型 | `app/capability/hypergraph.py` | `HNode.kind` 加 `device`, `channel`；`HEdge.kind` 加 `equips`, `provides`, `enables` |
| 扩展本体 YAML | `configs/capability-ontology.yaml` | 新增 `channels`, `enables_rules`, `collaboration_modes` 段 |
| 扩展本体加载器 | `app/capability/ontology.py` | 加载新 YAML 段，暴露 `get_enables_rules()`, `get_collaboration_modes()` |
| 新建有效能力推算器 | `app/capability/effective_resolver.py` | `EffectiveCapabilityResolver`: device→channel→capability 推算链 |
| 扩展 Pydantic schemas | `app/schemas/entity.py`, `app/schemas/command.py` | 新增 `DeviceEntry`, `ParamDef`, `CognitiveProfile` |

### 10.2 Phase 2: 注册与推算

| 任务 | 文件 | 改动 |
|------|------|------|
| 增强 CapabilityRegistry | `app/capability/registry.py` | 支持 `register_human_with_devices()`，设备变更时自动重算 |
| 接入 main.py | `app/main.py` | 用 `CapabilityRegistry` 替换 plain dict，设备状态订阅 |
| 更新协议文档 | `docs/ZENOH-PROTOCOL-INTEGRATION.md` | 新增 `param_defs`, `devices`, `device_status`, `cognitive_profile` 字段 |

### 10.3 Phase 3: 分配器联合优化

| 任务 | 文件 | 改动 |
|------|------|------|
| 增强 allocator | `app/capability/allocator.py` | 联合优化 + 注意力预算 + 协作模式匹配，输出 `interaction` |
| 增强 utility | `app/capability/utility.py` | `compute_attention_cost()`，模式适配检查 |
| 扩展 GenerationState | `app/generation/graph/state.py` | `interaction_assignments` 字段 |

### 10.4 Phase 4: BT 生成模式驱动

| 任务 | 文件 | 改动 |
|------|------|------|
| 更新 BT Builder prompt | `app/generation/prompts/bt_builder.md` | 协作模式驱动规则 + bt_pattern 模板 |
| 更新 Task Planner prompt | `app/generation/prompts/task_planner.md` | 子任务输出 `required_collaboration_mode` |
| 增强 capability_check | `app/generation/validators/capability_check.py` | 校验 bt_pattern 合规性 |
