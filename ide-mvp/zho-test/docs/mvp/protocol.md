# 通信协议设计

> ZHO 平台统一通信协议规范

## 1. 通信架构

```
┌──────────────────────────────────────────────────────────────────────────────┐
│                          ZHO 统一通信架构                                     │
├──────────────────────────────────────────────────────────────────────────────┤
│                                                                              │
│                           Zenoh Router (zenohd)                              │
│                    ┌─────────────────────────────────┐                       │
│                    │  • zenoh-plugin-remote-api      │                       │
│                    │  • zenoh-plugin-ros1bridge      │  ◄── ROS1 桥接        │
│                    │  • zenoh-plugin-rest            │                       │
│                    └─────────────────────────────────┘                       │
│                                    │                                         │
│              ┌─────────────────────┼─────────────────────┐                   │
│              │                     │                     │                   │
│              ▼                     ▼                     ▼                   │
│     ┌────────────────┐   ┌────────────────┐   ┌────────────────┐            │
│     │  Theia IDE     │   │   UE5 客户端   │   │  ROS1 设备     │            │
│     │  ───────────── │   │  ───────────── │   │  ───────────── │            │
│     │  zenoh-ts      │   │  zenoh-c/cpp   │   │  rosbridge     │            │
│     │  (WebSocket)   │   │  (原生协议)    │   │  (自动桥接)    │            │
│     │  Protobuf      │   │  Protobuf      │   │  ROS Messages  │            │
│     └────────────────┘   └────────────────┘   └────────────────┘            │
│                                                                              │
└──────────────────────────────────────────────────────────────────────────────┘
```

---

## 2. Zenoh Topic 规划

### 2.1 Topic 命名规范

```
{domain}/{category}/{id}/{action}
```

| 层级 | 说明 | 示例 |
|------|------|------|
| domain | 命名空间 | `zho`, `ros1` |
| category | 类别 | `device`, `node`, `task`, `ui` |
| id | 实例 ID | `uav-001`, `cli-dotnet` |
| action | 操作/数据类型 | `state`, `cmd`, `heartbeat` |

### 2.2 完整 Topic 列表

```
zho/
├── device/                        # 设备相关
│   ├── {device_id}/state         # 设备状态 (Protobuf: DeviceState)
│   ├── {device_id}/telemetry     # 设备遥测 (Protobuf: DeviceTelemetry)
│   └── {device_id}/cmd           # 设备指令 (Protobuf: DeviceCommand)
│
├── node/                          # 节点相关
│   ├── registry                  # 节点注册 (Protobuf: NodeStatus)
│   ├── {node_id}/register        # 节点注册请求
│   ├── {node_id}/heartbeat       # 心跳 (Protobuf: Heartbeat)
│   ├── {node_id}/cmd             # 节点指令
│   ├── {node_id}/log             # 节点日志
│   └── {node_id}/status          # 节点状态
│
├── task/                          # 任务相关
│   ├── request                   # 任务请求 (Protobuf: TaskRequest)
│   ├── {task_id}/status          # 任务状态 (Protobuf: TaskStatus)
│   └── {task_id}/result          # 任务结果
│
└── ui/                            # UI 通知
    └── notify                    # 通知消息 (Protobuf: UINotify)

ros1/                              # ROS1 桥接 (自动映射)
├── {robot_ns}/odom               # 里程计
├── {robot_ns}/cmd_vel            # 速度指令
├── {robot_ns}/scan               # 激光雷达
└── {robot_ns}/camera/image       # 相机图像
```

---

## 3. Protobuf 消息定义

### 3.1 基础消息

```protobuf
// proto/base.proto
syntax = "proto3";
package zho;

// 时间戳
message Timestamp {
    int64 seconds = 1;
    int32 nanos = 2;
}

// 3D 向量
message Vector3 {
    double x = 1;
    double y = 2;
    double z = 3;
}

// 四元数
message Quaternion {
    double x = 1;
    double y = 2;
    double z = 3;
    double w = 4;
}

// 位姿
message Pose {
    Vector3 position = 1;
    Quaternion orientation = 2;
}
```

### 3.2 节点消息

```protobuf
// proto/node.proto
syntax = "proto3";
package zho;

import "base.proto";

// 心跳
message Heartbeat {
    string node_id = 1;
    int64 timestamp = 2;
}

// 节点状态
message NodeStatus {
    string node_id = 1;
    string node_type = 2;    // "device", "cli", "ai"
    bool online = 3;
    int64 last_heartbeat = 4;
    repeated string capabilities = 5;
}

// 节点注册表
message NodeRegistry {
    repeated NodeStatus nodes = 1;
}

// 日志条目
message LogEntry {
    string node_id = 1;
    int64 timestamp = 2;
    
    enum Level {
        DEBUG = 0;
        INFO = 1;
        WARN = 2;
        ERROR = 3;
    }
    Level level = 3;
    string message = 4;
}
```

### 3.3 设备消息

```protobuf
// proto/device.proto
syntax = "proto3";
package zho;

import "base.proto";

// 设备状态
message DeviceState {
    string device_id = 1;
    string device_type = 2;
    
    // 位姿
    message SimplePose {
        double x = 1;      // 米
        double y = 2;
        double z = 3;
        float roll = 4;    // 弧度
        float pitch = 5;
        float yaw = 6;
    }
    SimplePose pose = 3;
    
    // 速度
    message Velocity {
        float linear_x = 1;
        float linear_y = 2;
        float angular_z = 3;
    }
    Velocity velocity = 4;
    
    // 状态
    enum State {
        UNKNOWN = 0;
        IDLE = 1;
        WORKING = 2;
        ERROR = 3;
    }
    State state = 5;
    
    float battery = 6;      // 0.0 - 1.0
    int64 timestamp = 7;    // Unix ms
}

// 设备遥测
message DeviceTelemetry {
    string device_id = 1;
    int64 timestamp = 2;
    
    // 传感器数据 (按需扩展)
    map<string, double> sensors = 3;
}

// 设备指令
message DeviceCommand {
    string device_id = 1;
    string command = 2;     // "takeoff", "land", "move_to", "stop"
    
    // 移动参数
    message MoveParams {
        float target_x = 1;
        float target_y = 2;
        float target_z = 3;
        float speed = 4;    // m/s
    }
    MoveParams move_params = 3;
    
    // 通用参数
    map<string, string> params = 4;
}
```

### 3.4 任务消息

```protobuf
// proto/task.proto
syntax = "proto3";
package zho;

// 任务请求
message TaskRequest {
    string task_id = 1;
    string target_node = 2;
    string command = 3;
    map<string, string> params = 4;
    int64 created_at = 5;
}

// 任务状态
message TaskStatus {
    string task_id = 1;
    
    enum Status {
        PENDING = 0;
        RUNNING = 1;
        COMPLETED = 2;
        FAILED = 3;
        CANCELLED = 4;
    }
    Status status = 2;
    
    float progress = 3;     // 0.0 - 1.0
    string message = 4;
    int64 updated_at = 5;
}

// 任务结果
message TaskResult {
    string task_id = 1;
    bool success = 2;
    string message = 3;
    bytes data = 4;         // 可选的二进制数据
}
```

### 3.5 UI 消息

```protobuf
// proto/ui.proto
syntax = "proto3";
package zho;

// UI 通知
message UINotify {
    string msg = 1;
    
    enum Level {
        INFO = 0;
        SUCCESS = 1;
        WARNING = 2;
        ERROR = 3;
    }
    Level level = 2;
    
    int64 timestamp = 3;
    string source = 4;      // 来源节点
}
```

---

## 4. 代码生成

### 4.1 TypeScript (Node.js/Theia)

```bash
# 安装工具
npm install -D protobufjs-cli

# 生成代码
npx pbjs -t static-module -w es6 \
    -o packages/zho-core/src/proto/schema.js \
    proto/*.proto

npx pbts \
    -o packages/zho-core/src/proto/schema.d.ts \
    packages/zho-core/src/proto/schema.js
```

### 4.2 C++ (UE5)

```bash
# 安装 protoc
# Windows: 下载 protoc-x.x.x-win64.zip

# 生成代码
protoc --cpp_out=ue5-client/Source/ZhoClient/Proto \
    proto/*.proto
```

### 4.3 C# (.NET)

```bash
# 安装工具
dotnet tool install --global dotnet-grpc

# 添加包引用
dotnet add package Google.Protobuf

# 生成代码 (在 .csproj 中配置)
<ItemGroup>
    <Protobuf Include="proto/*.proto" GrpcServices="None" />
</ItemGroup>
```

---

## 5. ROS1 消息转换

### 5.1 自动桥接配置

```json5
// zenoh-config.json5
{
  plugins: {
    ros1bridge: {
      ros_master_uri: "http://localhost:11311",
      subscriber_bridging_mode: "auto",
      publisher_bridging_mode: "auto"
    }
  }
}
```

### 5.2 Topic 映射

| ROS1 Topic | Zenoh Key | 说明 |
|------------|-----------|------|
| `/robot1/odom` | `ros1/robot1/odom` | 里程计 |
| `/robot1/cmd_vel` | `ros1/robot1/cmd_vel` | 速度指令 |
| `/robot1/scan` | `ros1/robot1/scan` | 激光雷达 |

### 5.3 消息转换 (Node.js)

ROS1 消息需要在 Node.js 中转换为统一 Protobuf 格式:

```typescript
// ROS nav_msgs/Odometry → ZHO DeviceState
zenohSession.declareSubscriber("ros1/robot1/odom", (sample) => {
    // 解析 ROS 消息 (CBOR 或自定义格式)
    const rosOdom = parseRosOdometry(sample.payload);
    
    // 转换为 DeviceState
    const deviceState = DeviceState.create({
        deviceId: "robot1",
        deviceType: "ground_robot",
        pose: {
            x: rosOdom.pose.pose.position.x,
            y: rosOdom.pose.pose.position.y,
            z: rosOdom.pose.pose.position.z,
            yaw: quaternionToYaw(rosOdom.pose.pose.orientation)
        },
        velocity: {
            linearX: rosOdom.twist.twist.linear.x,
            angularZ: rosOdom.twist.twist.angular.z
        },
        state: DeviceState.State.WORKING,
        timestamp: Date.now()
    });
    
    // 发布统一格式
    const buffer = DeviceState.encode(deviceState).finish();
    zenohSession.put("zho/device/robot1/state", buffer);
});
```

---

## 6. 数据流路径

```
ROS1 设备                    ZHO 中枢                    可视化
─────────                   ────────                   ────────

/robot1/odom ──┐
               │            ┌─────────────┐
/robot1/scan ──┼──► ros1/** │             │ zho/device/** ──► UE5 (zenoh-c)
               │            │   Node.js   │
/robot1/cmd ◄──┼──◄ ros1/** │   转换层    │ zho/node/** ───► Theia (zenoh-ts)
               │            │             │
模拟设备 ──────┘            └─────────────┘ zho/ui/** ────► Web (REST+SSE)
                                  │
                                  │ Coze API
                                  ▼
                            AI 任务编排
```

---

## 7. 最佳实践

### 7.1 消息大小

- 普通状态消息: < 1 KB
- 遥测数据: < 10 KB
- 图像/点云: 使用专用 Topic, 考虑压缩

### 7.2 发布频率

| 消息类型 | 推荐频率 | 说明 |
|----------|----------|------|
| 心跳 | 3s | 检测节点存活 |
| 设备状态 | 100ms | 位置更新 |
| 遥测数据 | 1s | 传感器数据 |
| 日志 | 实时 | 按需发送 |

### 7.3 错误处理

```typescript
// 消息编码
try {
    const buffer = DeviceState.encode(state).finish();
    await zenoh.put(topic, buffer);
} catch (e) {
    console.error("编码失败:", e);
}

// 消息解码
try {
    const state = DeviceState.decode(sample.payload);
    handleState(state);
} catch (e) {
    console.error("解码失败:", e);
}
```

---

*更新时间: 2026-01-30*
