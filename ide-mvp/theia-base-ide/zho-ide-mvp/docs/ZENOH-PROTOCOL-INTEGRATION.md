# ZHO Zenoh 通信协议集成指南

本文档说明 IDE（zho-core）与外部实体节点（UE5、ROS1、真实设备等）之间的完整 Zenoh 消息协议，分为：

1. **上行消息**：实体节点 → IDE（状态上报）
2. **下行消息**：IDE → 实体节点（指令下发）
3. **ROS1 接入指南**：如何将 ROS1 机器人节点接入当前协议体系

> 编码格式：当前全部使用 **JSON over Zenoh**（UTF-8 字符串），未来可迁移为 Protobuf 二进制。
> Proto 规范定义见：`theia-base-ide/protocol/proto/sub/`

---

## 目录

- [1. 架构总览](#1-架构总览)
- [2. 上行消息（实体 → IDE）](#2-上行消息实体--ide)
  - [2.1 实体注册](#21-实体注册-zhoentityregistry)
  - [2.2 机器实体状态上报](#22-机器实体状态上报-zhoentityidstate)
  - [2.3 人类实体状态上报](#23-人类实体状态上报-zhoentityidstate)
  - [2.4 物体实体注册](#24-物体实体注册-zhoentityregistry)
  - [2.5 实体事件](#25-实体事件-zhoentityidevent)
  - [2.6 导航网格数据](#26-导航网格数据-zhoscenenavmesh)
- [3. 下行消息（IDE → 实体）](#3-下行消息ide--实体)
  - [3.1 传送指令](#31-传送指令-zhoentityidcontrolteleport)
  - [3.2 路径下发](#32-路径下发-zhoentityidcontrolpath)
  - [3.3 动作指令](#33-动作指令-zhoentityidcontrolaction)
  - [3.4 空间点输入](#34-空间点输入-zhoinputspatialpoint)
  - [3.5 人工指令（HumanDirective）](#35-人工指令-zhodirectiveid)
  - [3.6 BT 执行信号](#36-bt-执行信号-zhobtgeneraterequest)
- [4. ROS1 实体节点接入指南](#4-ros1-实体节点接入指南)
  - [4.1 接入架构](#41-接入架构)
  - [4.2 实现 ROS1EntityAdaptor](#42-实现-ros1entityadaptor)
  - [4.3 ROS1 ↔ ZHO 消息映射](#43-ros1--zho-消息映射)
  - [4.4 Bridge 节点实现](#44-bridge-节点实现)
  - [4.5 注入适配器](#45-注入适配器)
- [5. 字段枚举参考](#5-字段枚举参考)

---

## 1. 架构总览

```
实体节点（UE5 / ROS1 / 真实设备）
        │  上行：zho/entity/{id}/state
        │  下行：zho/entity/{id}/control/*
        ▼
    Zenoh 总线
        │
        ▼
  zho-core 后端（Node.js）
    ├── ContextIndexer
    │     └── ProtoEntityAdaptor（解析上行消息）
    ├── PathPlanningService（生成路径下行）
    ├── BT 执行引擎（触发动作下行）
    └── WebSocket → 前端面板
```

**适配器层**（`zho-core/src/adaptor/`）负责协议解析，新增协议只需实现 `EntitySourceAdaptor` 接口。

---

## 2. 上行消息（实体 → IDE）

### 2.1 实体注册（`zho/entity/registry`）

实体上线时发送，告知 IDE 自己的身份和能力。UE5 重启后需重新发送。

**机器实体示例（MachineRegistration）：**

```json
{
  "entity_id": "warhound-01",
  "display_name": "战猎犬-01",
  "category": "ENTITY_MACHINE",
  "machine_type": "MT_ROBOT",
  "action": "REG_REGISTER",
  "capabilities": ["navigation", "patrol", "scan"],
  "structured_capabilities": [
    {
      "id": "navigation",
      "name": "自主导航",
      "mode": "MODE_AUTONOMOUS",
      "proficiency": 0.9,
      "params": { "max_speed": "3.0" }
    },
    {
      "id": "patrol",
      "name": "区域巡逻",
      "mode": "MODE_AUTONOMOUS",
      "proficiency": 0.85,
      "params": {}
    },
    {
      "id": "scan",
      "name": "环境扫描",
      "mode": "MODE_SUPERVISED",
      "proficiency": 0.7,
      "params": { "range_m": "30" }
    }
  ],
  "metadata": {
    "firmware": "1.2.3",
    "serial": "WH-001"
  }
}
```

**注销示例：**

```json
{
  "entity_id": "warhound-01",
  "category": "ENTITY_MACHINE",
  "action": "REG_UNREGISTER"
}
```

**人类实体注册示例（HumanRegistration）：**

```json
{
  "entity_id": "operator-01",
  "display_name": "操作员张三",
  "category": "ENTITY_HUMAN",
  "role": "ROLE_OPERATOR",
  "action": "REG_REGISTER",
  "metadata": { "station": "control-room-A" }
}
```

---

### 2.2 机器实体状态上报（`zho/entity/{id}/state`）

高频上报（建议 10~20 Hz），包含当前位姿、状态、传感器信息。

```json
{
  "entity_id": "warhound-01",
  "name": "warhound-01",
  "category": "ENTITY_MACHINE",
  "entity_type": "robot",

  "pose": { "x": 1250.0, "y": -800.0, "z": 12.5 },
  "yaw": 1.57,

  "state": "ELS_MOVING",

  "battery": 0.78,

  "velocity": {
    "linear_x": 2.1,
    "linear_y": 0.0,
    "angular_z": 0.05
  },

  "constraints": {
    "max_speed": 3.0,
    "max_payload": 10.0,
    "max_range": 3120.0,
    "max_climb": 0.5
  },

  "sensor_status": {
    "lidar": "OK",
    "camera_front": "OK",
    "camera_rear": "WARN",
    "imu": "OK"
  },

  "capabilities": ["navigation", "patrol", "scan"],

  "structured_capabilities": [
    {
      "id": "navigation",
      "mode": "MODE_AUTONOMOUS",
      "proficiency": 0.9
    }
  ],

  "timestamp": 1741824512345
}
```

**`state` 枚举值说明：**

| 值 | 含义 |
|----|------|
| `ELS_IDLE` (或 `0`) | 空闲 |
| `ELS_MOVING` (或 `1`) | 移动中 |
| `ELS_WORKING` (或 `2`) | 作业中 |
| `ELS_STUCK` (或 `3`) | 卡住/受阻 |
| `ELS_ERROR` (或 `4`) | 故障 |
| `ELS_CHARGING` (或 `5`) | 充电中 |
| `ELS_DEAD` (或 `6`) | 停机 |
| `ELS_DESTROYED` (或 `7`) | 已摧毁 |
| `ELS_DISCONNECTED` (或 `8`) | 断联 |

---

### 2.3 人类实体状态上报（`zho/entity/{id}/state`）

```json
{
  "entity_id": "operator-01",
  "name": "operator-01",
  "category": "ENTITY_HUMAN",
  "entity_type": "human",

  "role": "ROLE_OPERATOR",
  "skill_level": "SKILL_EXPERT",

  "pose": { "x": 50.0, "y": 80.0, "z": 0.0 },
  "yaw": 0.0,
  "state": "ELS_IDLE",

  "cognitive_load": 0.3,
  "fatigue_level": 0.1,

  "timestamp": 1741824512345
}
```

---

### 2.4 物体实体注册（`zho/entity/registry`）

场景中的静态/动态物体（障碍物、设施、道具）。

```json
{
  "entity_id": "building-A",
  "display_name": "指挥楼A",
  "category": "ENTITY_OBJECT",
  "action": "REG_REGISTER",
  "meta": {
    "object_type": "building",
    "extent": { "x": 25.0, "y": 40.0, "z": 15.0 },
    "is_static": true,
    "traversable": false,
    "material": "concrete",
    "ue_class": "BP_CommandBuilding"
  },
  "position": { "x": 500.0, "y": 300.0, "z": 0.0 }
}
```

---

### 2.5 实体事件（`zho/entity/{id}/event`）

低频事件通知，不适合放在高频状态消息里的事件。

```json
{
  "entity_id": "warhound-01",
  "event_type": "waypoint_reached",
  "data": {
    "waypoint_index": "3",
    "position": "1250,800,12"
  },
  "timestamp": 1741824512345
}
```

**常见 `event_type` 值：**

| 值 | 含义 |
|----|------|
| `waypoint_reached` | 到达路径点 |
| `path_complete` | 路径执行完成（触发 BT 下一节点） |
| `collision` | 碰撞检测触发 |
| `battery_low` | 电量低警告 |
| `task_complete` | 当前任务完成 |
| `task_failed` | 当前任务失败 |

---

### 2.6 导航网格数据（`zho/scene/navmesh`）

场景加载时一次性发送，用于小地图渲染和路径规划。

```json
{
  "bounds": {
    "min_x": -5000.0, "min_y": -5000.0,
    "max_x": 5000.0,  "max_y": 5000.0
  },
  "vertices": [
    { "x": -5000.0, "y": -5000.0 },
    { "x": 5000.0,  "y": -5000.0 }
  ],
  "triangles": [
    { "v0": 0, "v1": 1, "v2": 2 }
  ],
  "obstacles": [
    {
      "id": "wall-01",
      "name": "北侧围墙",
      "type": "wall",
      "position": { "x": 0.0, "y": 4800.0, "z": 0.0 },
      "extent":   { "x": 5000.0, "y": 50.0, "z": 300.0 },
      "is_static": true,
      "traversable": false
    }
  ]
}
```

---

## 3. 下行消息（IDE → 实体）

### 3.1 传送指令（`zho/entity/{id}/control/teleport`）

瞬移实体到指定位置，用于初始化位置或调试。

**Topic：** `zho/entity/{entityId}/control/teleport`

```json
{
  "entityId": "warhound-01",
  "pose": { "x": 1000.0, "y": -500.0, "z": 0.0 },
  "yaw": 0.0,
  "timestamp": 1741824512345
}
```

**UE5 接收处理：**
- 订阅 `zho/entity/+/control/teleport`（`+` 为单段通配符）
- 解析 `entityId` 找到对应 Actor
- 调用 `SetActorLocation()` + `SetActorRotation()`

---

### 3.2 路径下发（`zho/entity/{id}/control/path`）

让实体沿路径点序列移动。

**Topic：** `zho/entity/{entityId}/control/path`

```json
{
  "entity_id": "warhound-01",
  "actor_id": 42,
  "seq": 7,
  "mode": 0,
  "speed": 200.0,
  "replace": true,
  "tolerance": 50.0,
  "waypoints": [
    { "x": 1000.0, "y": -500.0, "z": 0.0 },
    { "x": 1500.0, "y": -600.0, "z": 0.0 },
    { "x": 2000.0, "y": -500.0, "z": 0.0 }
  ]
}
```

**字段说明：**

| 字段 | 类型 | 说明 |
|------|------|------|
| `entity_id` | string | 实体稳定 ID |
| `actor_id` | int | UE5 Actor 数字 ID（UE5 专用，其他平台可忽略） |
| `seq` | int | 路径序号（用于去重、乱序处理） |
| `mode` | int | `0`=跟随路径点，`1`=循环巡逻 |
| `speed` | float | 移动速度（UE 单位，约等于 cm/s；200≈2m/s） |
| `replace` | bool | `true`=替换当前路径，`false`=追加 |
| `tolerance` | float | 到达判定半径（cm，默认 50） |
| `waypoints` | array | 路径点序列（UE 世界坐标，cm） |

**UE5 接收处理：**
- 订阅 `zho/entity/+/control/path`
- 调用 AI MoveTo 或 Spline 跟随组件

---

### 3.3 动作指令（`zho/entity/{id}/control/action`）

BT 节点触发时下发的具体动作。

**Topic：** `zho/entity/{entityId}/control/action`

```json
{
  "treeId": "tree-abc123",
  "nodeId": "action-node-01",
  "actionType": "SCAN",
  "params": {
    "range": "30",
    "duration_sec": "10",
    "direction": "360"
  },
  "timestamp": 1741824512345
}
```

**常见 `actionType` 值：**

| 值 | 含义 | 常用参数 |
|----|------|---------|
| `MOVE` | 移动到目标点 | `target_x`, `target_y`, `target_z` |
| `PATROL` | 在区域内巡逻 | `waypoints`（JSON 数组） |
| `SCAN` | 扫描环境 | `range`, `duration_sec`, `direction` |
| `WAIT` | 等待指定时间 | `duration_sec` |
| `PICK` | 拾取物体 | `target_entity_id` |
| `GUARD` | 守卫区域 | `center_x`, `center_y`, `radius` |
| `REPORT` | 上报状态 | `report_type` |

**UE5 接收处理：**
- 订阅 `zho/entity/+/control/action`
- 根据 `actionType` 分发到对应 Actor 的 Behavior 函数
- 动作完成后发布 `zho/entity/{id}/event` 事件（`task_complete` 或 `task_failed`）

---

### 3.4 空间点输入（`zho/input/spatial/point`）

操作员在地图上点击选点时广播，用于辅助选择目标位置。

**Topic：** `zho/input/spatial/point`

```json
{
  "x": 1500.0,
  "y": -600.0,
  "z": 0.0,
  "entityId": "warhound-01",
  "source": "minimap",
  "timestamp": 1741824512345
}
```

---

### 3.5 人工指令（`zho/directive/{id}`）

BT 中 HumanGate 节点触发时，发给操作员的审批请求。操作员通过终端响应。

**下行（IDE → 终端）：** `zho/directive/{directiveId}`

```json
{
  "directive_id": "dir-001",
  "task_id": "task-abc",
  "instruction_text": "检测到目标区域有障碍，请选择处理方式",
  "options": ["绕行北侧", "绕行南侧", "等待处理", "中止任务"],
  "requires_ack": true,
  "timeout_sec": 30,
  "issued_at": 1741824512345
}
```

**上行（终端 → IDE）：** `zho/response/{directiveId}`

```json
{
  "directive_id": "dir-001",
  "operator_id": "operator-01",
  "selected_option": "绕行北侧",
  "comment": "障碍物已确认，选择北侧较宽路线",
  "responded_at": 1741824520000,
  "latency_ms": 7655
}
```

---

### 3.6 BT 执行信号（`zho/bt/generate/request`）

触发多 Agent 生成管线生成行为树。

**Topic：** `zho/bt/generate/request`

```json
{
  "id": "req-001",
  "source": "SOURCE_UI",
  "natural_language": "让 warhound-01 巡逻 A 区域，同时 operator-01 监控",
  "intent": {
    "action": "patrol",
    "params": { "zone": "A", "duration": "30min" },
    "entity_id": "warhound-01"
  },
  "context": {
    "selected_entities": ["warhound-01", "operator-01"],
    "scene_state": {},
    "source": "task_panel"
  },
  "timestamp": 1741824512345
}
```

---

## 4. ROS1 实体节点接入指南

### 4.1 接入架构

ROS1 本身不支持 Zenoh，需要一个 **ROS1-Zenoh Bridge 节点** 在中间转发。

```
ROS1 机器人
    │
    │  ROS Topics (roscore)
    │  /robot/odom
    │  /robot/battery
    │  /cmd_vel
    ▼
ROS1-Zenoh Bridge（Python 节点）
    │
    │  Zenoh Topics
    │  zho/entity/{id}/state  ↑
    │  zho/entity/{id}/control/path  ↓
    │  zho/entity/{id}/control/action  ↓
    ▼
Zenoh 总线
    │
    ▼
zho-core（ContextIndexer via ROS1EntityAdaptor）
```

### 4.2 实现 ROS1EntityAdaptor

> 文件：`zho-core/src/adaptor/ros1-entity-adaptor.ts`

```typescript
import type { EntitySourceAdaptor, ParsedEntityUpdate, ParsedTelemetry } from './entity-source-adaptor';
import type { EntitySnapshot } from '../context/entity-snapshot';
import type { EntityBase } from '../common/entity-schema';

/**
 * ROS1 适配器
 *
 * ROS1 Bridge 将 ROS 消息转换为 JSON 后通过 Zenoh 发布，
 * 本适配器解析该 JSON，字段命名遵循 ROS 惯例。
 *
 * ROS → ZHO 字段映射见下方 parseEntityState()
 */
export class ROS1EntityAdaptor implements EntitySourceAdaptor {
    readonly protocol = 'ros1';

    parseEntityState(raw: Uint8Array, keyexpr: string): ParsedEntityUpdate | null {
        try {
            const msg = JSON.parse(new TextDecoder().decode(raw));
            const topicId = this.extractEntityId(keyexpr);
            if (!topicId) return null;

            // ROS Odometry → pose
            const pose = msg.pose?.pose?.position
                ? {
                    x: msg.pose.pose.position.x * 100,   // ROS 单位 m → UE5 cm
                    y: msg.pose.pose.position.y * 100,
                    z: msg.pose.pose.position.z * 100,
                    yaw: this.quaternionToYaw(msg.pose?.pose?.orientation),
                  }
                : { x: 0, y: 0, z: 0, yaw: 0 };

            // ROS Twist → velocity
            const velocity = msg.twist?.twist
                ? {
                    linearX: msg.twist.twist.linear.x,
                    linearY: msg.twist.twist.linear.y,
                    angularZ: msg.twist.twist.angular.z,
                  }
                : undefined;

            const partial: Partial<EntitySnapshot> = {
                entityType: msg.entity_type ?? 'robot',
                entitySubtype: msg.entity_subtype ?? 'ros1_robot',
                displayName: msg.robot_name ?? topicId,
                pose,
                velocity,
                battery: msg.battery_percentage != null
                    ? msg.battery_percentage / 100   // ROS 0~100 → ZHO 0.0~1.0
                    : undefined,
                state: this.mapROSState(msg.robot_state ?? msg.status),
                capabilities: msg.capabilities ?? [],
                commStatus: 'online',
            };

            return { entityId: topicId, topicId, partial };
        } catch (e) {
            console.warn('[ROS1Adaptor] Parse error:', e);
            return null;
        }
    }

    parseDeviceState(_raw: Uint8Array, _keyexpr: string): ParsedEntityUpdate | null {
        return null;   // ROS1 无此 topic，直接忽略
    }

    parseTelemetry(raw: Uint8Array, keyexpr: string): ParsedTelemetry | null {
        // ROS 遥测数据与状态合并发送，此处可直接复用 parseEntityState
        const update = this.parseEntityState(raw, keyexpr);
        if (!update) return null;
        return { entityId: update.entityId, partial: update.partial };
    }

    toEntityBase(snapshot: EntitySnapshot): EntityBase {
        return {
            schema_version: '1.0.0',
            id: snapshot.entityId,
            entity_type: snapshot.entityType,
            entity_subtype: snapshot.entitySubtype ?? 'ros1_robot',
            role: snapshot.role ?? 'executor',
            status: snapshot.state === 'IDLE' ? 'idle' : 'active',
            position: { x: snapshot.pose.x, y: snapshot.pose.y, z: snapshot.pose.z },
            capabilities: [...snapshot.capabilities],
            constraints: { ...snapshot.constraints },
            comm_status: snapshot.commStatus ?? 'online',
            metadata: { ...snapshot.metadata },
            extensions: { ...snapshot.extensions },
        };
    }

    extractEntityId(keyexpr: string): string | null {
        // 支持两种 topic 格式：
        //   zho/entity/{id}/state      ← 标准格式
        //   zho/ros1/{id}/odom         ← ROS bridge 自定义格式
        const parts = keyexpr.split('/');
        if (parts.length >= 4 && parts[0] === 'zho' &&
            (parts[1] === 'entity' || parts[1] === 'ros1')) {
            return parts[2];
        }
        return null;
    }

    extractDeviceId(_keyexpr: string): string | null {
        return null;
    }

    private mapROSState(status?: string): any {
        if (!status) return 'IDLE';
        const s = status.toUpperCase();
        if (s === 'NAVIGATING' || s === 'MOVING') return 'MOVING';
        if (s === 'EXECUTING' || s === 'BUSY')    return 'WORKING';
        if (s === 'ERROR' || s === 'FAULT')        return 'ERROR';
        if (s === 'CHARGING')                      return 'CHARGING';
        return 'IDLE';
    }

    private quaternionToYaw(q?: { x: number; y: number; z: number; w: number }): number {
        if (!q) return 0;
        return Math.atan2(2 * (q.w * q.z + q.x * q.y),
                          1 - 2 * (q.y * q.y + q.z * q.z));
    }
}
```

---

### 4.3 ROS1 ↔ ZHO 消息映射

#### 上行（ROS1 机器人 → Zenoh → IDE）

| ROS1 Topic | ROS1 消息类型 | 对应 Zenoh Topic | 转换要点 |
|-----------|-------------|-----------------|---------|
| `/robot/odom` | `nav_msgs/Odometry` | `zho/entity/{id}/state` | position 单位 m→cm，quaternion→yaw |
| `/robot/battery_state` | `sensor_msgs/BatteryState` | `zho/entity/{id}/state` | percentage 0~100 → 0.0~1.0 |
| `/robot/status` | `std_msgs/String` | `zho/entity/{id}/state` | 状态字符串映射 |
| `/scan` | `sensor_msgs/LaserScan` | （内部处理，不直接转发）| 用于障碍物检测 |
| `/diagnostics` | `diagnostic_msgs/DiagnosticArray` | `zho/entity/{id}/state` | sensor_status 字段 |

**Bridge 发布的 JSON 结构（`zho/entity/{id}/state`）：**

```json
{
  "entity_id": "ros-robot-01",
  "name": "ros-robot-01",
  "category": "ENTITY_MACHINE",
  "entity_type": "robot",

  "pose": {
    "x": 125000.0,
    "y": -80000.0,
    "z": 1250.0
  },
  "yaw": 1.57,

  "state": "ELS_MOVING",
  "battery": 0.78,

  "velocity": {
    "linear_x": 0.5,
    "linear_y": 0.0,
    "angular_z": 0.1
  },

  "sensor_status": {
    "lidar": "OK",
    "imu": "OK"
  },

  "capabilities": ["navigation", "patrol"],

  "timestamp": 1741824512345
}
```

#### 下行（IDE → Zenoh → ROS1 机器人）

| Zenoh Topic | 转换为 ROS1 | 说明 |
|------------|-----------|------|
| `zho/entity/{id}/control/path` | `/move_base_simple/goal` 或 `actionlib MoveBase` | waypoints 需逐个发送或转为 nav_msgs/Path |
| `zho/entity/{id}/control/action` | 自定义 ROS Service / ActionLib | 根据 `actionType` 分发 |
| `zho/entity/{id}/control/teleport` | `/initialpose` (AMCL 重定位) | 注意坐标系转换（cm → m） |

---

### 4.4 Bridge 节点实现

**Python Bridge 脚本（`ros1_zenoh_bridge.py`）：**

```python
#!/usr/bin/env python3
"""ROS1 ↔ Zenoh Bridge"""

import rospy
import json
import time
import zenoh
from nav_msgs.msg import Odometry
from sensor_msgs.msg import BatteryState
from geometry_msgs.msg import PoseStamped, Twist
from std_msgs.msg import String
import math

ROBOT_ID = rospy.get_param('~robot_id', 'ros-robot-01')
ROBOT_NAME = rospy.get_param('~robot_name', 'ROS机器人-01')


class ROS1ZenohBridge:
    def __init__(self):
        self.session = zenoh.open(zenoh.Config())
        self.state_publisher = self.session.declare_publisher(
            f'zho/entity/{ROBOT_ID}/state'
        )
        self.event_publisher = self.session.declare_publisher(
            f'zho/entity/{ROBOT_ID}/event'
        )

        # 状态缓存
        self._pose = {'x': 0.0, 'y': 0.0, 'z': 0.0}
        self._yaw = 0.0
        self._battery = 1.0
        self._state = 'ELS_IDLE'
        self._velocity = {'linear_x': 0.0, 'linear_y': 0.0, 'angular_z': 0.0}

        # ROS 订阅
        rospy.Subscriber('/odom', Odometry, self._on_odom)
        rospy.Subscriber('/battery_state', BatteryState, self._on_battery)
        rospy.Subscriber('/robot_status', String, self._on_status)

        # Zenoh 订阅（接收 IDE 下行指令）
        self.session.declare_subscriber(
            f'zho/entity/{ROBOT_ID}/control/path',
            self._on_path_command
        )
        self.session.declare_subscriber(
            f'zho/entity/{ROBOT_ID}/control/action',
            self._on_action_command
        )
        self.session.declare_subscriber(
            f'zho/entity/{ROBOT_ID}/control/teleport',
            self._on_teleport_command
        )

        # ROS Publishers（将 Zenoh 下行转发给 ROS）
        self._cmd_pub = rospy.Publisher('/cmd_vel', Twist, queue_size=10)
        self._goal_pub = rospy.Publisher(
            '/move_base_simple/goal', PoseStamped, queue_size=10
        )

        # 注册实体
        self._register()

        # 定时发布状态（10 Hz）
        rospy.Timer(rospy.Duration(0.1), self._publish_state)

    def _register(self):
        """向 IDE 注册实体"""
        pub = self.session.declare_publisher('zho/entity/registry')
        msg = {
            'entity_id': ROBOT_ID,
            'display_name': ROBOT_NAME,
            'category': 'ENTITY_MACHINE',
            'machine_type': 'MT_ROBOT',
            'action': 'REG_REGISTER',
            'capabilities': ['navigation', 'patrol'],
            'structured_capabilities': [
                {'id': 'navigation', 'name': '自主导航',
                 'mode': 'MODE_AUTONOMOUS', 'proficiency': 0.85},
            ],
        }
        pub.put(json.dumps(msg))
        rospy.loginfo(f'[Bridge] Registered entity: {ROBOT_ID}')

    def _on_odom(self, msg: Odometry):
        pos = msg.pose.pose.position
        # ROS 单位 m → UE/ZHO cm
        self._pose = {
            'x': pos.x * 100,
            'y': pos.y * 100,
            'z': pos.z * 100,
        }
        q = msg.pose.pose.orientation
        self._yaw = math.atan2(
            2 * (q.w * q.z + q.x * q.y),
            1 - 2 * (q.y * q.y + q.z * q.z)
        )
        twist = msg.twist.twist
        self._velocity = {
            'linear_x': twist.linear.x,
            'linear_y': twist.linear.y,
            'angular_z': twist.angular.z,
        }
        # 根据速度推断状态
        speed = abs(twist.linear.x) + abs(twist.linear.y)
        if speed > 0.05:
            self._state = 'ELS_MOVING'

    def _on_battery(self, msg: BatteryState):
        self._battery = msg.percentage / 100.0  # 0~100 → 0.0~1.0

    def _on_status(self, msg: String):
        status_map = {
            'idle': 'ELS_IDLE',
            'moving': 'ELS_MOVING',
            'working': 'ELS_WORKING',
            'error': 'ELS_ERROR',
            'charging': 'ELS_CHARGING',
        }
        self._state = status_map.get(msg.data.lower(), 'ELS_IDLE')

    def _publish_state(self, _event):
        payload = {
            'entity_id': ROBOT_ID,
            'name': ROBOT_ID,
            'category': 'ENTITY_MACHINE',
            'entity_type': 'robot',
            'pose': self._pose,
            'yaw': self._yaw,
            'state': self._state,
            'battery': self._battery,
            'velocity': self._velocity,
            'sensor_status': {'lidar': 'OK'},
            'capabilities': ['navigation', 'patrol'],
            'timestamp': int(time.time() * 1000),
        }
        self.state_publisher.put(json.dumps(payload))

    def _on_path_command(self, sample):
        """IDE 下发路径 → 转发给 ROS move_base"""
        cmd = json.loads(bytes(sample.payload).decode())
        waypoints = cmd.get('waypoints', [])
        if not waypoints:
            return

        # 发送第一个路径点作为目标（简单模式）
        # 复杂场景可用 nav_msgs/Path 发送完整路径
        wp = waypoints[0]
        goal = PoseStamped()
        goal.header.frame_id = 'map'
        goal.header.stamp = rospy.Time.now()
        goal.pose.position.x = wp['x'] / 100   # cm → m
        goal.pose.position.y = wp['y'] / 100
        goal.pose.position.z = wp['z'] / 100
        goal.pose.orientation.w = 1.0
        self._goal_pub.publish(goal)
        rospy.loginfo(f'[Bridge] Path command: {len(waypoints)} waypoints')

    def _on_action_command(self, sample):
        """IDE 下发动作指令"""
        cmd = json.loads(bytes(sample.payload).decode())
        action_type = cmd.get('actionType', '')
        rospy.loginfo(f'[Bridge] Action: {action_type}, params={cmd.get("params")}')
        # 根据 actionType 分发到对应 ROS Service/ActionLib
        # TODO: 按项目需求实现具体动作

    def _on_teleport_command(self, sample):
        """IDE 传送指令 → AMCL 初始位姿（重定位）"""
        cmd = json.loads(bytes(sample.payload).decode())
        pose = cmd.get('pose', {})
        # 发布初始位姿到 AMCL
        from geometry_msgs.msg import PoseWithCovarianceStamped
        init_pose = PoseWithCovarianceStamped()
        init_pose.header.frame_id = 'map'
        init_pose.header.stamp = rospy.Time.now()
        init_pose.pose.pose.position.x = pose.get('x', 0) / 100
        init_pose.pose.pose.position.y = pose.get('y', 0) / 100
        init_pose.pose.covariance[0] = 0.25
        init_pose.pose.covariance[7] = 0.25
        rospy.Publisher('/initialpose', PoseWithCovarianceStamped,
                        queue_size=1).publish(init_pose)
        rospy.loginfo(f'[Bridge] Teleport: {pose}')


if __name__ == '__main__':
    rospy.init_node('ros1_zenoh_bridge')
    bridge = ROS1ZenohBridge()
    rospy.spin()
```

**Launch 文件（`ros1_zenoh_bridge.launch`）：**

```xml
<launch>
  <node name="ros1_zenoh_bridge" pkg="zho_bridge" type="ros1_zenoh_bridge.py" output="screen">
    <param name="robot_id"   value="ros-robot-01" />
    <param name="robot_name" value="ROS机器人-01" />
  </node>
</launch>
```

---

### 4.5 注入适配器

Bridge 节点已将消息格式对齐为标准 ZHO JSON，默认的 `ProtoEntityAdaptor` 可以直接解析，**无需修改 ContextIndexer**。

但如果 ROS1 Bridge 发布的 JSON 字段命名与标准 ZHO 格式有差异（如使用 ROS 原生字段名），则注入 `ROS1EntityAdaptor`：

```typescript
// 在 zho-core-backend-service.ts 启动时
import { ROS1EntityAdaptor } from '../adaptor/ros1-entity-adaptor';

// 检测到 ROS 模式时切换适配器
if (process.env.ENTITY_PROTOCOL === 'ros1') {
    this.contextIndexer.setAdaptor(new ROS1EntityAdaptor());
    console.log('[ZhoCore] Using ROS1 entity adaptor');
}
```

或在 `zho-core` 后端的环境变量中配置：

```bash
# .env
ENTITY_PROTOCOL=ros1   # 可选: protobuf（默认）| ros1 | mqtt
```

---

## 5. 字段枚举参考

### EntityCategory

| 值 | 含义 |
|----|------|
| `ENTITY_HUMAN` | 人类实体（操作员/指挥员/NPC） |
| `ENTITY_MACHINE` | 机器实体（机器人/无人机/无人车） |
| `ENTITY_OBJECT` | 物体（障碍物/道具/设施） |

### MachineType

| 值 | 含义 |
|----|------|
| `MT_ROBOT` | 地面机器人（UGV） |
| `MT_UAV` | 无人机 |
| `MT_VEHICLE` | 无人车辆 |
| `MT_MECH` | 仿生机甲 |
| `MT_OTHER` | 其他 |

### HumanRole

| 值 | 含义 |
|----|------|
| `ROLE_OPERATOR` | 操作员（直接操控机器） |
| `ROLE_COMMANDER` | 指挥员（下达任务/审批计划） |
| `ROLE_OBSERVER` | 观察员（仅监控） |
| `ROLE_NPC` | 虚拟人员（仿真环境） |

### CapabilityMode

| 值 | 含义 |
|----|------|
| `MODE_AUTONOMOUS` | 全自主执行 |
| `MODE_SUPERVISED` | 人工监督下自主 |
| `MODE_REMOTE_CONTROL` | 人工遥控 |

### EntityLifecycleState

| 值 | 数字 | 含义 |
|----|------|------|
| `ELS_IDLE` | 0 | 空闲 |
| `ELS_MOVING` | 1 | 移动中 |
| `ELS_WORKING` | 2 | 作业中 |
| `ELS_STUCK` | 3 | 受阻 |
| `ELS_ERROR` | 4 | 故障 |
| `ELS_CHARGING` | 5 | 充电中 |
| `ELS_DEAD` | 6 | 停机 |
| `ELS_DESTROYED` | 7 | 已摧毁 |
| `ELS_DISCONNECTED` | 8 | 断联 |

---

## 相关文档

- [`theia-base-ide/protocol/README.md`](../../protocol/README.md) — 统一协议层使用指南
- [`theia-base-ide/protocol/zenoh-topics.yaml`](../../protocol/zenoh-topics.yaml) — 完整 topic 注册表
- [`theia-base-ide/protocol/DIFF-REPORT.md`](../../protocol/DIFF-REPORT.md) — Proto vs TS/Python 差异分析
- [`zho-core/src/adaptor/entity-source-adaptor.ts`](../packages/zho-core/src/adaptor/entity-source-adaptor.ts) — 适配器接口定义
- [`zho-core/src/adaptor/proto-entity-adaptor.ts`](../packages/zho-core/src/adaptor/proto-entity-adaptor.ts) — 当前 Protobuf 适配器实现
