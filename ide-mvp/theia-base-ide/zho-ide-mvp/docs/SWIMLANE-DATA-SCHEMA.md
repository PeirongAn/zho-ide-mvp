# SwimLane 视图数据结构说明

`SwimLaneView` 组件分为 **上半部分（实体卡片区）** 和 **下半部分（事件时间线）**，分别由 `entities: EntityMeta[]` 和 `entries: SwimLaneEntry[]` 驱动。

```
┌────────────────────────────────────────────────────────────┐
│  gantt-header:  时间  |  人  |  机  |  物                   │
├────────────────────────────────────────────────────────────┤
│  gantt-entity-row（上半部分：EntityCard 实体卡片）           │
│  ┌──────┬──────────────┬──────────────┬──────────────┐     │
│  │      │ EntityCard[] │ EntityCard[] │ EntityCard[] │     │
│  │      │   (human)    │  (machine)   │   (object)   │     │
│  └──────┴──────────────┴──────────────┴──────────────┘     │
├────────────────────────────────────────────────────────────┤
│  gantt-scroll（下半部分：TimeGroup 事件时间线）              │
│  ┌──────┬──────────────┬──────────────┬──────────────┐     │
│  │12:30 │ ● 已审批执行 │ ● 机器狗1    │              │     │
│  │  :05 │              │   待命→移动  │              │     │
│  ├──────┼──────────────┼──────────────┼──────────────┤     │
│  │12:31 │              │ ● 机器狗1    │              │     │
│  │  :22 │              │   位置更新   │              │     │
│  └──────┴──────────────┴──────────────┴──────────────┘     │
└────────────────────────────────────────────────────────────┘
```

---

## 一、上半部分 — `entities: EntityMeta[]`

由 `NodePanelWidget.render()` 构造，传入 `<SwimLaneView entities={entities} />`。

### 1.1 TypeScript 接口

```typescript
interface EntityMeta {
    id: string;
    name: string;
    category: "human" | "machine" | "object";
    position?: { x: number; y: number; z: number };
    state?: string;
    lastUpdated?: number;
    capabilities?: EntityCapabilityInfo[];
    objectMeta?: ObjectMeta;
    fsmState?: string;
    constraints?: {
        maxSpeed?: number;
        maxPayload?: number;
        maxRange?: number;
        maxClimb?: number;
        [key: string]: any;
    };
    owner?: string;
    deviceType?: string;
    devices?: EntityMeta[];   // 运行时由 SwimLaneView 填充（从属设备）
}
```

### 1.2 JSON 示例

```json
[
    {
        "id": "operator-01",
        "name": "操作员张三",
        "category": "human",
        "position": { "x": 50.0, "y": 80.0, "z": 0.0 },
        "state": "ELS_IDLE",
        "lastUpdated": 1741824512345,
        "fsmState": "reviewing",
        "capabilities": [
            {
                "id": "approve_plan",
                "name": "approve_plan",
                "enabled": true,
                "params": { "mode": "supervised", "proficiency": 0.9 }
            },
            {
                "id": "path_planning",
                "name": "path_planning",
                "enabled": true,
                "params": { "mode": "remote_control" }
            }
        ],
        "constraints": {
            "maxConcurrentTasks": 3
        },
        "devices": [
            {
                "id": "xr_01",
                "name": "XR 眼镜-01",
                "category": "object",
                "state": "online",
                "owner": "operator-01",
                "deviceType": "xr_glasses"
            },
            {
                "id": "ring_01",
                "name": "指环-01",
                "category": "object",
                "state": "online",
                "owner": "operator-01",
                "deviceType": "ring"
            }
        ]
    },
    {
        "id": "dog1",
        "name": "机器狗1",
        "category": "machine",
        "position": { "x": 1200.0, "y": 800.0, "z": 0.0 },
        "state": "MOVING",
        "lastUpdated": 1741824515000,
        "fsmState": "moving",
        "capabilities": [
            {
                "id": "follow_by_path",
                "name": "follow_by_path",
                "enabled": true,
                "params": { "mode": "autonomous", "proficiency": 1.0 }
            },
            {
                "id": "navigation",
                "name": "navigation",
                "enabled": true,
                "params": { "mode": "supervised" }
            }
        ],
        "constraints": {
            "maxSpeed": 200,
            "maxPayload": 10,
            "maxClimb": 30
        }
    },
    {
        "id": "dog2",
        "name": "机器狗2",
        "category": "machine",
        "position": { "x": 500.0, "y": 300.0, "z": 0.0 },
        "state": "IDLE",
        "lastUpdated": 1741824514000,
        "capabilities": [
            {
                "id": "patrol",
                "name": "patrol",
                "enabled": true,
                "params": { "mode": "autonomous" }
            }
        ]
    },
    {
        "id": "BakedStaticMesh_001",
        "name": "建筑物A",
        "category": "object",
        "position": { "x": 2000.0, "y": 1500.0, "z": 0.0 },
        "state": "IDLE",
        "objectMeta": {
            "objectType": "building",
            "extent": { "x": 500, "y": 400, "z": 300 },
            "isStatic": true,
            "traversable": false,
            "material": "concrete",
            "ueClass": "BakedStaticMeshActor_C"
        }
    }
]
```

### 1.3 SwimLaneView 内部分组逻辑

```
entities[] ──→ 按 owner 字段分离设备 ──→ grouped:
    {
        human:   [ EntityMeta(operator-01, devices=[xr_01, ring_01]) ],
        machine: [ EntityMeta(dog1), EntityMeta(dog2) ],
        object:  [ EntityMeta(BakedStaticMesh_001) ]
    }
```

每个分组渲染为一列 `EntityCard` 组件。

---

## 二、下半部分 — `entries: SwimLaneEntry[]`

由 `NodePanelWidget` 的 `detectStateChanges()` 和 `handleEntityEvent()` 生成，传入 `<SwimLaneView entries={this.entries} />`。

### 2.1 TypeScript 接口

```typescript
interface SwimLaneEntry {
    id: string;
    entityId: string;
    category: "human" | "machine" | "object";
    timestamp: number;
    description: string;
    source: "system" | "path_planning" | "path_execute" | "manual" | "manual_waypoint" | "event" | "workflow";
    eventType?: string;
    approvalStatus?: "pending" | "approved" | "rejected" | "auto_approved";
    workflowExecutionId?: string;
}
```

### 2.2 JSON 示例

```json
[
    {
        "id": "reg-operator-01-1741824500000-0",
        "entityId": "operator-01",
        "category": "human",
        "timestamp": 1741824500000,
        "description": "操作员张三 上线 (待命) @ (50, 80, 0)",
        "source": "system",
        "eventType": "register"
    },
    {
        "id": "reg-dog1-1741824500100-1",
        "entityId": "dog1",
        "category": "machine",
        "timestamp": 1741824500100,
        "description": "机器狗1 上线 (待命) @ (0, 0, 0)",
        "source": "system",
        "eventType": "register"
    },
    {
        "id": "reg-dog2-1741824500200-2",
        "entityId": "dog2",
        "category": "machine",
        "timestamp": 1741824500200,
        "description": "机器狗2 上线 (待命) @ (0, 0, 0)",
        "source": "system",
        "eventType": "register"
    },
    {
        "id": "state-dog1-1741824510000-3",
        "entityId": "dog1",
        "category": "machine",
        "timestamp": 1741824510000,
        "description": "机器狗1: 待命 → 移动中 @ (100, 50, 0)",
        "source": "system",
        "eventType": "state_change"
    },
    {
        "id": "pos-dog1-1741824512000-4",
        "entityId": "dog1",
        "category": "machine",
        "timestamp": 1741824512000,
        "description": "机器狗1 位置更新 (600, 350, 0)",
        "source": "system",
        "eventType": "position"
    },
    {
        "id": "pos-dog1-1741824514000-5",
        "entityId": "dog1",
        "category": "machine",
        "timestamp": 1741824514000,
        "description": "机器狗1 位置更新 (1200, 800, 0)",
        "source": "system",
        "eventType": "position"
    },
    {
        "id": "state-dog1-1741824515000-6",
        "entityId": "dog1",
        "category": "machine",
        "timestamp": 1741824515000,
        "description": "机器狗1: 移动中 → 待命 @ (1200, 800, 0)",
        "source": "system",
        "eventType": "state_change"
    },
    {
        "id": "event-dog1-1741824511000-7",
        "entityId": "dog1",
        "category": "machine",
        "timestamp": 1741824511000,
        "description": "机器狗1 到达路径点 #2",
        "source": "event",
        "eventType": "waypoint_reached"
    },
    {
        "id": "action-operator-01-1741824508000-8",
        "entityId": "operator-01",
        "category": "human",
        "timestamp": 1741824508000,
        "description": "操作员张三 已审批执行",
        "source": "workflow",
        "eventType": "human_action",
        "approvalStatus": "approved"
    }
]
```

### 2.3 事件类型总览

| `eventType` | `source` | 触发时机 | `description` 示例 |
|---|---|---|---|
| `register` | `system` | 实体首次出现（上线） | `机器狗1 上线 (待命) @ (0, 0, 0)` |
| `state_change` | `system` | 实体状态变化 | `机器狗1: 待命 → 移动中 @ (500, 200, 0)` |
| `position` | `system` | 位置移动超过 50 单位 | `机器狗1 位置更新 (1200, 800, 0)` |
| `waypoint_reached` | `event` | UE 上报到达路径点 | `机器狗1 到达路径点 #2` |
| `low_battery` | `event` | UE 上报低电量 | `机器狗1 电量低 (15%)` |
| `obstacle` | `event` | UE 上报遇到障碍 | `机器狗1 遇到障碍` |
| `human_action` | `workflow` | 操作员做出操作 | `操作员张三 已审批执行` |

### 2.4 SwimLaneView 内部分组逻辑

```
entries[] ──→ 按 timestamp 排序 ──→ 按 1000ms 阈值聚合为 TimeGroup[] ──→ 每组再按 category 分列

TimeGroup {
    timeLabel: "12:30:05",
    timestamp: 1741824605000,
    byCategory: {
        human:   [ SwimLaneEntry(操作员已审批) ],
        machine: [ SwimLaneEntry(机器狗1 待命→移动), SwimLaneEntry(机器狗2 待命→移动) ],
        object:  []
    },
    allEntries: [ ... 上述合并 ]
}
```

---

## 三、UE 原始消息格式（Zenoh JSON）

以下是 UE5 通过 Zenoh 发送的原始 JSON，**尚未经过 IDE 后端任何转换**。

### 3.1 实体注册 — Topic: `zho/entity/registry`

UE 启动时为每个实体发送一次注册消息。

#### 人类（ENTITY_HUMAN）

```json
{
    "entity_id": "operator-01",
    "display_name": "操作员张三",
    "category": "ENTITY_HUMAN",
    "human_role": "ROLE_OPERATOR",
    "action": "REG_REGISTER",
    "capabilities": [],
    "structured_capabilities": [],
    "metadata": {
        "profile": "operator-01"
    }
}
```

#### 机器（ENTITY_MACHINE）

```json
{
    "entity_id": "dog1",
    "display_name": "机器狗1",
    "category": "ENTITY_MACHINE",
    "action": "REG_REGISTER",
    "capabilities": ["follow_by_path", "navigation", "patrol"],
    "structured_capabilities": [
        {
            "id": "follow_by_path",
            "type": "locomotion",
            "name": "follow_by_path",
            "enabled": true,
            "params": { "mode": "autonomous" }
        },
        {
            "id": "navigation",
            "type": "locomotion",
            "name": "navigation",
            "enabled": true,
            "params": { "mode": "supervised" }
        },
        {
            "id": "patrol",
            "type": "locomotion",
            "name": "patrol",
            "enabled": true,
            "params": { "mode": "autonomous" }
        }
    ],
    "constraints": {
        "max_speed": 200,
        "max_payload": 10,
        "max_range": 5000,
        "max_climb": 30
    },
    "metadata": {}
}
```

#### 从属设备（ENTITY_OBJECT + metadata.owner）

```json
{
    "entity_id": "xr_01",
    "display_name": "XR 眼镜-01",
    "category": "ENTITY_OBJECT",
    "action": "REG_REGISTER",
    "capabilities": [],
    "structured_capabilities": [],
    "metadata": {
        "owner": "operator-01",
        "device_type": "xr_glasses"
    }
}
```

#### 注册字段说明

| 字段 | 类型 | 说明 |
|---|---|---|
| `entity_id` | string | 实体唯一 ID |
| `display_name` | string | 显示名称 |
| `category` | enum | `ENTITY_HUMAN` / `ENTITY_MACHINE` / `ENTITY_OBJECT` |
| `action` | enum | `REG_REGISTER` / `REG_UNREGISTER` |
| `human_role` | enum | 人类角色：`ROLE_OPERATOR` / `ROLE_COMMANDER` / `ROLE_OBSERVER` / `ROLE_NPC` |
| `capabilities` | string[] | 能力 ID 列表（简单形式） |
| `structured_capabilities` | object[] | 结构化能力（含 id, type, name, enabled, params） |
| `constraints` | object | 约束：`max_speed`, `max_payload`, `max_range`, `max_climb` |
| `metadata` | object | 自由扩展。设备通过 `owner` + `device_type` 表达从属关系 |

---

### 3.2 状态上报 — Topic: `zho/entity/{entity_id}/state`

UE 每隔约 3~10 秒周期性发送，包含位姿、状态、电量等实时数据。

#### 机器狗状态

```json
{
    "entity_id": "dog1",
    "name": "机器狗1",
    "category": "ENTITY_MACHINE",
    "entity_type": "machine",
    "pose": { "x": -323.0, "y": -966.0, "z": 108.0 },
    "yaw": 0.0,
    "state": "ELS_IDLE",
    "battery": 0.95,
    "sensor_status": {
        "lidar": "OK",
        "camera": "OK"
    },
    "timestamp": 1741824512345
}
```

#### 人类状态

```json
{
    "entity_id": "operator-01",
    "name": "操作员张三",
    "category": "ENTITY_HUMAN",
    "entity_type": "human",
    "role": "ROLE_OPERATOR",
    "skill_level": "SKILL_EXPERT",
    "pose": { "x": -64.0, "y": -2510.0, "z": 142.0 },
    "yaw": 0.0,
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

#### 从属设备状态

```json
{
    "entity_id": "xr_01",
    "name": "XR 眼镜-01",
    "category": "ENTITY_OBJECT",
    "entity_type": "object",
    "pose": { "x": 66.0, "y": -2175.0, "z": 148.0 },
    "yaw": 0.0,
    "state": "ELS_IDLE",
    "battery": 0.75,
    "timestamp": 1741824512345
}
```

#### 状态上报字段说明

| 字段 | 类型 | 说明 |
|---|---|---|
| `entity_id` | string | 实体唯一 ID（与注册时一致） |
| `name` | string | 显示名称 |
| `category` | enum | `ENTITY_HUMAN` / `ENTITY_MACHINE` / `ENTITY_OBJECT` |
| `entity_type` | string | 归一化类型：`human` / `machine` / `object` |
| `pose` | object | 位姿 `{ x, y, z }`（UE 世界坐标） |
| `yaw` | number | 朝向角度 |
| `state` | enum | 生命周期状态（见下表） |
| `battery` | number | 电量 0.0~1.0 |
| `role` | enum | 仅人类：`ROLE_OPERATOR` 等 |
| `skill_level` | enum | 仅人类：`SKILL_NOVICE` / `SKILL_INTERMEDIATE` / `SKILL_EXPERT` |
| `cognitive_load` | number | 仅人类：认知负荷 0.0~1.0 |
| `fatigue_level` | number | 仅人类：疲劳度 0.0~1.0 |
| `device_status` | array | 仅人类：从属设备状态摘要 |
| `sensor_status` | object | 仅机器：传感器状态 `{ "lidar": "OK" }` |
| `timestamp` | number | Unix 毫秒时间戳 |

#### `state` 枚举值映射

| UE 原始值 | IDE 归一化 | 中文 |
|---|---|---|
| `ELS_IDLE` | `IDLE` | 待命 |
| `ELS_MOVING` | `MOVING` | 移动中 |
| `ELS_WORKING` | `WORKING` | 工作中 |
| `ELS_STUCK` | `STUCK` | 受阻 |
| `ELS_ERROR` | `ERROR` | 异常 |
| `ELS_CHARGING` | `CHARGING` | 充电中 |
| `ELS_DEAD` | `DEAD` | 失效（终态） |
| `ELS_DESTROYED` | `DESTROYED` | 摧毁（终态） |
| `ELS_DISCONNECTED` | `DISCONNECTED` | 断连（终态） |

---

### 3.3 IDE 后端转换链路

```
UE 原始消息                    IDE 后端处理                    前端数据格式
─────────────                  ──────────                      ──────────
zho/entity/registry      →  ZhoCoreBackendService         →  NodeRegistry.register()
  category: ENTITY_HUMAN       normalizeEntityCategory()        category: "human"
  entity_id: "dog1"            extractOwner/DeviceType          nodeType: "machine"
  action: REG_REGISTER         contextIndexer.updateSnapshot()

zho/entity/{id}/state    →  ProtoEntityAdaptor             →  ContextIndexer.updateSnapshot()
  state: ELS_IDLE              mapLifecycleState()              state: "IDLE"
  category: ENTITY_MACHINE     normalizeCategory()              entityType: "machine"
  pose: {x,y,z}               extractPose()                    pose: {x,y,z,yaw}
                               运动推断 (pose delta)             state: "MOVING" (推断)
                               命令驱动 (lockState)              state: "MOVING" (覆写)

                           →  WebSocket broadcast            →  NodePanelService.mergeEntityUpdate()
                               type: "entity_update"             nodes Map → EntityMeta[]
                               data: { ...snapshot }             → SwimLaneView.entities

                           →  NodePanelWidget                →  SwimLaneView.entries
                               detectStateChanges()              register / state_change / position
```

---

## 四、数据来源链路

```
UE (Protobuf)
  │
  ▼ zho/entity/{id}/state
ContextIndexer (zho-core backend)
  │ 运动推断: pose 变化 → IDLE 覆写为 MOVING
  │ 命令驱动: lockState('MOVING') / unlockState
  │
  ▼ onContextUpdate 事件
ZhoCoreBackendService
  │
  ▼ WebSocket: { type: "entity_update", data: { ...snapshot, entityId, category, displayName } }
NodePanelService (frontend)
  │ mergeEntityUpdate() → 更新 nodes Map
  │ fireNodesChanged()
  │
  ▼ onNodesChanged 事件
NodePanelWidget
  │ detectStateChanges(nodes)
  │   ├─ 首次出现 → register entry (含位置)
  │   ├─ 状态变化 → state_change entry (含位置)
  │   └─ 位置变化 > 50 → position entry
  │
  │ render()
  │   ├─ entities = nodes → nodeToEntityMeta() → EntityMeta[]   ← 上半部分
  │   └─ entries = this.entries                                   ← 下半部分
  │
  ▼
SwimLaneView
  ├─ 上半部分: entities → grouped{human, machine, object} → EntityCard[]
  └─ 下半部分: entries → timeGroups[] → 按时间+类别 渲染事件行
```
