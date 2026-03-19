# Protocol DIFF Report
# Proto 定义 vs 现有 TS/Python 类型对照表

本文档记录 `protocol/proto/` 中的 Protobuf 定义与现有代码中 TypeScript（`entity-schema.ts`、`entity-snapshot.ts`）及 Python（`hmta-service/app/schemas/`）类型之间的字段映射关系与差异说明。

---

## 1. 实体模型（EntityBase / EntitySnapshot）

### 1.1 common.proto → EntityBaseProto vs TS EntityBase（entity-schema.ts）

| Proto 字段（EntityBaseProto） | TS 字段（EntityBase）       | 映射关系        | 差异说明                                          |
|------------------------------|---------------------------|---------------|------------------------------------------------|
| `entity_id`                  | `id`                      | 直接映射         | 命名不同，Adaptor 中已处理                              |
| `display_name`               | —                         | 新增            | TS 中无对应字段，在 `EntitySnapshot.displayName` 中有    |
| `category`                   | —                         | 新增            | TS 中通过 `entity_type` 区分人/机/物                   |
| `entity_type`                | `entity_type`             | 直接映射         | Proto 用 enum，TS 用 string                       |
| `schema_version`             | `schema_version`          | 直接映射         | ✅ 一致                                          |
| `lifecycle_state`            | `status`                  | 语义相同         | Proto 用 enum，TS 用 string ('idle'/'active'/'offline') |
| `pose`                       | `position`                | 部分映射         | Proto GeoPoint 无 yaw，TS EntityPosition 无 yaw（yaw 在 EntitySnapshot 中） |
| `last_updated_ms`            | —                         | 新增            | TS 中在 `EntitySnapshot.lastUpdated`             |
| `context`                    | —                         | 新增            | 设计态/运行态区分，TS 中无对应                             |
| `extensions`                 | `extensions`              | 直接映射         | ✅ 一致（Proto 用 Struct，TS 用 Record<string,any>）   |
| `metadata`                   | `metadata`                | 直接映射         | ✅ 一致                                          |

### 1.2 machine.proto → MachineStateUpdate vs TS EntitySnapshot（entity-snapshot.ts）

| Proto 字段（MachineStateUpdate） | TS 字段（EntitySnapshot）      | 映射关系    | 差异说明                                    |
|---------------------------------|-------------------------------|-----------|------------------------------------------|
| `entity_id`                     | `entityId`                    | 直接映射     | 命名风格不同（snake_case vs camelCase）         |
| `pose` (GeoPoint)               | `pose` (EntityPose)           | 部分映射     | EntityPose 含 yaw，GeoPoint 不含            |
| `yaw`                           | `pose.yaw`                    | 映射        | Proto 顶层字段，TS 在 pose 对象内              |
| `state` (EntityLifecycleState)  | `state` (EntityState)         | 需要映射     | Proto 用 9 个状态 enum，TS 用相同的 9 个字符串值  |
| `velocity` (EntityVelocityVec)  | `velocity` (EntityVelocity)   | 直接映射     | 字段命名稍有差异（linear_x vs linearX）         |
| `battery`                       | `battery`                     | 直接映射     | ✅ 一致（0.0~1.0 float）                     |
| `constraints` (EntityConstraints) | `constraints` (EntityConstraints) | 直接映射  | 字段命名风格不同（max_speed vs maxSpeed）        |
| `sensor_status` (map)           | `sensorStatus` (Map)          | 直接映射     | ✅ 语义一致，类型稍有差异（map<string,string> vs Map<string,'OK'/'WARN'/'FAIL'>） |
| `name`                          | `displayName`                 | 语义相同     | 命名不同                                    |
| `timestamp`                     | `lastUpdated`                 | 语义相同     | 单位需确认（Proto ms，TS Date.now() ms）       |

### 1.3 human.proto → HumanProfile vs TS HumanExtensions（entity-schema.ts）

| Proto 字段（HumanProfile）        | TS 字段（HumanExtensions）     | 映射关系    | 差异说明                                    |
|----------------------------------|------------------------------|-----------|------------------------------------------|
| `role` (HumanRole enum)         | `authority_level`             | 语义部分重叠  | Proto role 更细，TS authority_level 只有3级  |
| `skill_level` (SkillLevel enum) | `skill_level`                 | 直接映射     | ✅ novice/intermediate/expert 一致          |
| `cognitive_load`                | —                            | 新增        | TS HumanExtensions 无此字段（在 EntitySnapshot.constraints.cognitive_load 中） |
| `fatigue_level` (float)         | `fatigue_level`               | 类型不同     | Proto 是 float (0~1)，TS 是 string enum ('fresh'/'moderate'/'fatigued') |
| `avg_response_latency_ms`       | —                            | 新增        | TS 中无对应字段                               |
| `supervised_entities`           | —                            | 新增        | TS 中无对应字段                               |
| `capability_proficiency` (map)  | —                            | 新增        | TS 中无对应字段（超图能力建模新增）                    |
| `utility_weight`                | —                            | 新增        | TS 中无对应字段（分配算法参数）                      |
| —                               | `risk_tolerance`              | TS 独有     | Proto 中无对应                               |
| —                               | `certifications`              | TS 独有     | Proto 中无对应                               |
| —                               | `equipment`                  | TS 独有     | Proto 中无对应                               |
| —                               | `communication_preference`   | TS 独有     | Proto 中无对应                               |
| —                               | `decision_style`              | TS 独有     | Proto 中无对应                               |

---

## 2. 能力领域

### 2.1 capability.proto → StructuredCapability vs TS StructuredCapability（entity-snapshot.ts）

| Proto 字段（StructuredCapability） | TS 字段（StructuredCapability）  | 映射关系    | 差异说明                              |
|----------------------------------|--------------------------------|-----------|-------------------------------------|
| `id`                             | `id`                           | 直接映射     | ✅ 一致                               |
| `name`                           | `name`                         | 直接映射     | ✅ 一致                               |
| `mode` (CapabilityMode enum)     | —                              | 新增        | TS 中无此字段（超图能力建模新增）              |
| `proficiency` (float)            | `reliability` (float, optional) | 语义接近    | 命名不同，Proto 使用 proficiency 更标准     |
| `params` (map)                   | `params` (Record)              | 直接映射     | ✅ 一致                               |
| `ontology_node_id`               | —                              | 新增        | TS 中无此字段                          |
| —                                | `type`                         | TS 独有     | Proto 中无 type 字段（用 ontology 替代）   |
| —                                | `enabled`                      | TS 独有     | Proto 中无 enabled（可通过 proficiency=0 表示） |

---

## 3. 指令领域

### 3.1 command.proto → AbstractCommand/RobotCommand vs Python command.py

| Proto 消息         | Python 类         | 字段对比                                             | 差异说明                     |
|-------------------|------------------|---------------------------------------------------|--------------------------|
| `AbstractCommand` | `AbstractCommand` | action, params, required_capabilities, priority   | ✅ 基本一致，Proto 新增 deadline_ms |
| `RobotCommand`    | `RobotCommand`    | action_type, target_entity_id, status             | ✅ 基本一致                   |
| `HumanDirective`  | `HumanDirective`  | instruction_text, options, requires_ack, timeout  | ✅ 基本一致                   |
| `HumanResponse`   | `HumanResponse`   | selected_option, latency_ms                       | ✅ 基本一致                   |
| `CommandStatus`   | `CommandStatus`   | enum 值对齐                                        | ✅ 一致                      |

---

## 4. 行为树领域

### 4.1 bt.proto → BehaviorTree vs Python bt_schema.py

| Proto 消息           | Python 类           | 字段对比                                                    | 差异说明                                  |
|--------------------|--------------------|------------------------------------------------------------|----------------------------------------|
| `BTNode`            | `BTNode`            | node_id, node_type, name, parent_id, children_ids         | ✅ 基本一致                                |
| `BTNode`            | `BTNode`            | assigned_entity_id, capability_id, action, params          | ✅ 一致                                  |
| `BTNode`            | `BTNode`            | allocation_score, score_breakdown                          | Proto 新增（运行态分配标注，Python 无对应）        |
| `BTNode`            | `BTNode`            | runtime_status, paused/takeover 标记                       | Proto 新增（运行态状态，Python 无对应）           |
| `BehaviorTree`      | `BehaviorTree`      | tree_id, task_id, root_node_id, nodes, version             | ✅ 基本一致                                |
| `BlackboardInit`    | `BlackboardInit`    | string/float/bool values, entity_bindings                  | ✅ 基本一致                                |
| `ValidationReport`  | `ValidationReport`  | valid, issues                                              | ✅ 基本一致                                |
| `ValidationIssue`   | `ValidationIssue`   | node_id, field, message, severity                          | ✅ 基本一致                                |
| `BTGenerateResult`  | 直接 dict           | success + behavior_tree + blackboard_init + validation     | Python 输出 dict，Proto 给 Zenoh 消息定义    |
| `BTNodeType`        | Python str enum     | SEQUENCE/SELECTOR/PARALLEL/ACTION/CONDITION/DECORATOR/HUMAN_GATE/FALLBACK | ✅ 语义一致 |

---

## 5. FSM 领域

### 5.1 fsm.proto → FSMDefinition vs Python fsm_schema.py

| Proto 消息          | Python 类        | 字段对比                                   | 差异说明              |
|--------------------|----------------|------------------------------------------|---------------------|
| `FSMDefinition`     | `FSMDefinition` | fsm_id, task_id, states, transitions      | ✅ 基本一致            |
| `FSMState`          | `FSMState`      | state_id, name, is_initial, is_terminal   | ✅ 基本一致            |
| `FSMTransition`     | `FSMTransition` | from_state_id, to_state_id, trigger       | ✅ 基本一致            |
| `FSMRuntimeSnapshot` | —             | current_state, last_trigger, blackboard   | Proto 新增（运行态快照）  |
| `FSMBlackboardInit`  | 包含在 FSM 内   | string/float/bool values                  | Python 合并在 FSMDefinition |

---

## 6. 分配领域

### 6.1 allocation.proto vs task.proto AllocationDecision vs Python 输出

| Proto 消息                    | 现有定义                     | 字段对比                                      | 差异说明                                     |
|------------------------------|------------------------------|---------------------------------------------|-------------------------------------------|
| `AllocationDecision`（task.proto） | Python dict             | overall_target, assignments, confidence      | ✅ 基本一致（旧版）                               |
| `AllocationTrace`（allocation.proto） | Python allocation_trace dict | entries, overall_confidence              | Proto 为新增的标准化定义                          |
| `AllocationEntry`             | Python dict                  | step_id, candidates, selected_entity_id      | ✅ 语义对齐                                   |
| `AllocationCandidate`         | Python dict                  | entity_id, utility_score, breakdown          | ✅ 语义对齐                                   |
| `AllocationScoreBreakdown`    | Python dict                  | proficiency/availability/latency/mode_match  | ✅ 语义对齐                                   |

---

## 7. Build/Runtime/干预领域

### 7.1 build.proto、runtime.proto、intervention.proto（全部为新增）

这三个 proto 文件在 `zho-ide-mvp/proto/` 中完全缺失。对应的功能已在以下位置实现：

| 领域        | Python 实现位置                                     | TS 实现位置                                      | Proto 状态  |
|------------|----------------------------------------------------|-------------------------------------------------|-----------|
| Build      | `hmta-service/app/build/compiler.py`               | `zho-task-panel/task-panel-widget.tsx`（UI 层）   | ✅ 已新增    |
| Runtime    | `hmta-service/app/runtime/health_monitor.py`       | `zho-performance-panel`（UI 层）                  | ✅ 已新增    |
| 干预        | `hmta-service/app/execution/human_interaction/`    | `right-workflow/bt-view.tsx`（UI 层）             | ✅ 已新增    |

---

## 8. 环境领域

### 8.1 object.proto → EnvironmentMeta vs Python entity.py EnvironmentMeta

| Proto 字段（EnvironmentMeta） | Python 字段（EnvironmentMeta） | 映射关系    | 差异说明              |
|-----------------------------|------------------------------|-----------|---------------------|
| `scene_id`                  | `scene_id`                   | 直接映射     | ✅ 一致               |
| `scene_name`                | `scene_name`                 | 直接映射     | ✅ 一致               |
| `zones` (repeated)          | `zones` (list)               | 直接映射     | ✅ 一致               |
| `weather` (WeatherCondition) | `weather` (dict)            | 直接映射     | ✅ 语义一致            |
| `bounds_min/max`            | —                            | 新增        | Python 中无边界框字段    |
| —                           | `obstacles`                  | Python 独有  | Proto 中移至 NavMeshData |

---

## 9. 总体差异摘要

| 差异类型                          | 数量  | 处理方式                                                      |
|----------------------------------|------|-------------------------------------------------------------|
| Proto 新增字段（TS/Python 无对应） | ~25  | Proto 为规范源，TS/Python 后续按需添加                           |
| TS/Python 独有字段（Proto 无对应） | ~15  | 保留在 TS/Python 实现中，未来版本迭代时补充到 Proto                 |
| 命名风格不同（snake_case vs camelCase） | ~30 | 由 ProtoEntityAdaptor 在解析时统一转换                        |
| 类型不同（enum vs string）         | ~10  | 由 ProtoEntityAdaptor 的 LIFECYCLE_STATE_MAP 等映射表处理      |
| 全新 Proto 文件（旧代码无对应）     | 8    | capability/command/bt/fsm/allocation/build/runtime/intervention |

---

## 10. Adaptor 映射总结

`ProtoEntityAdaptor` 处理的主要映射：

```
Proto MachineStateUpdate
  └─ entity_id / entityId          → EntitySnapshot.entityId
  └─ pose.{x,y,z} + yaw           → EntitySnapshot.pose.{x,y,z,yaw}
  └─ state (ELS_* enum)           → EntitySnapshot.state ('IDLE'/'MOVING'/...)
  └─ battery                      → EntitySnapshot.battery
  └─ constraints.max_speed        → EntitySnapshot.constraints.maxSpeed
  └─ sensor_status                → EntitySnapshot.sensorStatus (Map)
  └─ structured_capabilities      → EntitySnapshot.structuredCapabilities

Proto HumanStateUpdate
  └─ entity_id                    → EntitySnapshot.entityId
  └─ cognitive_load               → EntitySnapshot.constraints.cognitive_load
  └─ role (ROLE_* enum)          → EntitySnapshot.role / entity_subtype

Proto EntityBaseProto → EntityBase (TS)
  └─ entity_id                    → EntityBase.id
  └─ lifecycle_state              → EntityBase.status ('idle'/'active'/'offline')
  └─ extensions (Struct)          → EntityBase.extensions (Record)
```
