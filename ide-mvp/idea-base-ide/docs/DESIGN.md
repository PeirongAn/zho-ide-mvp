# IdeaBase IDE 技术架构设计文档

## 1. 项目概述

### 1.1 愿景
构建一个统一的 IDE 平台，不仅用于编写代码，更作为 **XR 设备、无人装备（无人机/机器人）及 IoT 设备的指挥控制中心**。

### 1.2 核心能力
| 能力 | 描述 |
|------|------|
| **全域互联** | 打通 Unreal Engine、DevEco（鸿蒙）、Coze Agent（AI）、硬件设备 |
| **即时响应** | 微秒级姿态同步与指令下发 |
| **可视化编排** | 拓扑图管理设备集群与部署流 |

### 1.3 技术选型
- **IDE 基座**: IntelliJ Platform (intellij-community)
- **通信层**: Zenoh（延迟 10-16µs，吞吐 67 Gbps）
- **数据层**: Protocol Buffers（序列化速度比 JSON 快 6x）
- **开发语言**: Kotlin + Java

---

## 2. 系统架构

### 2.1 整体架构图

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                            IdeaBase IDE                                      │
├─────────────────────────────────────────────────────────────────────────────┤
│  ┌─────────────┐  ┌─────────────┐  ┌─────────────┐  ┌─────────────┐         │
│  │   代码编辑   │  │  设备管理   │  │  可视化编排  │  │  AI 助手   │         │
│  │   Editor    │  │  DeviceHub  │  │  Orchestrator│  │  Coze Agent │         │
│  └──────┬──────┘  └──────┬──────┘  └──────┬──────┘  └──────┬──────┘         │
│         │                │                │                │                 │
│  ┌──────┴────────────────┴────────────────┴────────────────┴──────┐         │
│  │                    Plugin Framework Layer                       │         │
│  │              (IntelliJ Platform Extension Points)               │         │
│  └─────────────────────────────┬───────────────────────────────────┘         │
│                                │                                             │
│  ┌─────────────────────────────┴───────────────────────────────────┐         │
│  │                    Core Services Layer                           │         │
│  │  ┌───────────┐  ┌───────────┐  ┌───────────┐  ┌───────────┐     │         │
│  │  │  Zenoh    │  │ Protobuf  │  │  Device   │  │  Topology │     │         │
│  │  │ Transport │  │  Codec    │  │  Registry │  │  Manager  │     │         │
│  │  └───────────┘  └───────────┘  └───────────┘  └───────────┘     │         │
│  └─────────────────────────────────────────────────────────────────┘         │
└─────────────────────────────────────────────────────────────────────────────┘
                                    │
                                    │ Zenoh Protocol
                                    ▼
┌─────────────────────────────────────────────────────────────────────────────┐
│                           Device Network                                     │
│  ┌─────────┐  ┌─────────┐  ┌─────────┐  ┌─────────┐  ┌─────────┐           │
│  │ XR Head │  │  Drone  │  │  Robot  │  │  MCU    │  │ Android │           │
│  │   set   │  │  UAV    │  │  ROS2   │  │ Sensor  │  │  Device │           │
│  └─────────┘  └─────────┘  └─────────┘  └─────────┘  └─────────┘           │
└─────────────────────────────────────────────────────────────────────────────┘
```

### 2.2 模块分层

```
idea-base-ide/
├── platform/                      # 平台核心层
│   ├── core/                      # 核心服务
│   ├── zenoh/                     # Zenoh 通信封装
│   └── protobuf/                  # Protobuf 编解码
│
├── plugins/                       # 插件层
│   ├── device-hub/                # 设备管理插件
│   ├── topology-view/             # 拓扑可视化插件
│   ├── ue-bridge/                 # Unreal Engine 桥接
│   ├── deveco-bridge/             # 鸿蒙 DevEco 桥接
│   └── coze-agent/                # AI Agent 插件
│
├── protocols/                     # 协议定义
│   └── proto/                     # .proto 文件
│
└── samples/                       # 示例项目
```

---

## 3. 核心模块设计

### 3.1 Zenoh 通信层

#### 3.1.1 设计目标
- **延迟**: < 20µs（P2P 模式）
- **吞吐**: 支持 XR 90fps 姿态数据流
- **兼容**: ROS2、Zenoh-pico（MCU）

#### 3.1.2 架构设计

```kotlin
// 核心接口定义
interface ZenohTransport {
    // 会话管理
    suspend fun connect(config: ZenohConfig): ZenohSession
    suspend fun disconnect()
    
    // 发布/订阅
    suspend fun publish(topic: String, payload: ByteArray)
    suspend fun subscribe(topic: String, handler: (ByteArray) -> Unit): Subscription
    
    // 请求/响应
    suspend fun request(topic: String, payload: ByteArray): ByteArray
    suspend fun serve(topic: String, handler: (ByteArray) -> ByteArray): Queryable
}

// Topic 命名规范
// device/{device_type}/{device_id}/{data_type}
// 示例: device/xr/headset-001/pose
//       device/drone/uav-alpha/telemetry
//       device/robot/ros2-arm/cmd_vel
```

#### 3.1.3 Topic 结构

| Topic Pattern | 说明 | 频率 |
|---------------|------|------|
| `device/{type}/{id}/status` | 设备状态 | 1 Hz |
| `device/{type}/{id}/telemetry` | 遥测数据 | 10-100 Hz |
| `device/{type}/{id}/pose` | 姿态数据 | 90 Hz (XR) |
| `device/{type}/{id}/cmd` | 控制指令 | 按需 |
| `device/{type}/{id}/video` | 视频流 | 30-60 fps |

### 3.2 Protobuf 数据层

#### 3.2.1 核心消息定义

```protobuf
syntax = "proto3";
package ideabase.device;

// 设备基础信息
message DeviceInfo {
    string device_id = 1;
    DeviceType device_type = 2;
    string name = 3;
    DeviceStatus status = 4;
    map<string, string> metadata = 5;
}

enum DeviceType {
    UNKNOWN = 0;
    XR_HEADSET = 1;
    DRONE_UAV = 2;
    ROBOT_ROS2 = 3;
    MCU_SENSOR = 4;
    ANDROID_DEVICE = 5;
}

enum DeviceStatus {
    OFFLINE = 0;
    ONLINE = 1;
    BUSY = 2;
    ERROR = 3;
}

// XR 姿态数据 (90Hz)
message PoseData {
    int64 timestamp_us = 1;  // 微秒级时间戳
    Vector3 position = 2;
    Quaternion rotation = 3;
    Vector3 velocity = 4;
    Vector3 angular_velocity = 5;
}

message Vector3 {
    float x = 1;
    float y = 2;
    float z = 3;
}

message Quaternion {
    float x = 1;
    float y = 2;
    float z = 3;
    float w = 4;
}

// 无人机遥测
message DroneTelemetry {
    int64 timestamp_us = 1;
    PoseData pose = 2;
    float battery_percent = 3;
    float altitude_m = 4;
    float speed_mps = 5;
    GPSCoordinate gps = 6;
}

message GPSCoordinate {
    double latitude = 1;
    double longitude = 2;
    double altitude = 3;
}
```

### 3.3 设备管理框架

#### 3.3.1 设备抽象

```kotlin
// 设备抽象基类
abstract class Device(
    val deviceId: String,
    val deviceType: DeviceType
) {
    abstract val status: StateFlow<DeviceStatus>
    
    abstract suspend fun connect()
    abstract suspend fun disconnect()
    abstract suspend fun sendCommand(cmd: DeviceCommand): CommandResult
}

// 设备注册中心
interface DeviceRegistry {
    fun register(device: Device)
    fun unregister(deviceId: String)
    fun getDevice(deviceId: String): Device?
    fun getAllDevices(): List<Device>
    fun observeDevices(): Flow<List<Device>>
}

// 设备发现服务
interface DeviceDiscovery {
    fun startDiscovery()
    fun stopDiscovery()
    val discoveredDevices: Flow<DiscoveredDevice>
}
```

#### 3.3.2 设备类型实现

| 设备类型 | 通信协议 | 数据格式 | 典型场景 |
|----------|----------|----------|----------|
| XR Headset | Zenoh P2P | Protobuf | 实时姿态同步 |
| Drone UAV | Zenoh + MAVLink | Protobuf | 任务规划与遥控 |
| Robot ROS2 | Zenoh-ROS Bridge | Protobuf | 运动控制 |
| MCU Sensor | Zenoh-pico | Protobuf | 传感器数据采集 |
| Android Device | Zenoh + ADB | Protobuf | 应用部署与调试 |

### 3.4 可视化编排系统

#### 3.4.1 拓扑视图

```kotlin
// 拓扑节点
data class TopologyNode(
    val id: String,
    val type: NodeType,
    val device: Device?,
    val position: Point2D,
    val connections: List<String>  // 连接的节点 ID
)

enum class NodeType {
    IDE_CENTER,      // IDE 控制中心
    DEVICE,          // 物理设备
    VIRTUAL_DEVICE,  // 虚拟设备（UE 中的）
    ROUTER,          // Zenoh 路由节点
    BRIDGE           // 协议桥接节点
}

// 拓扑管理器
interface TopologyManager {
    val topology: StateFlow<Topology>
    
    fun addNode(node: TopologyNode)
    fun removeNode(nodeId: String)
    fun connect(fromId: String, toId: String)
    fun disconnect(fromId: String, toId: String)
    
    fun exportTopology(): TopologyConfig
    fun importTopology(config: TopologyConfig)
}
```

#### 3.4.2 流程编排

```kotlin
// 编排节点类型
sealed class OrchestrationNode {
    data class Trigger(val event: EventType) : OrchestrationNode()
    data class Action(val command: DeviceCommand) : OrchestrationNode()
    data class Condition(val expression: String) : OrchestrationNode()
    data class Parallel(val branches: List<OrchestrationFlow>) : OrchestrationNode()
    data class Sequence(val steps: List<OrchestrationNode>) : OrchestrationNode()
}

// 流程定义
data class OrchestrationFlow(
    val id: String,
    val name: String,
    val trigger: Trigger,
    val nodes: List<OrchestrationNode>
)

// 流程引擎
interface OrchestrationEngine {
    fun deploy(flow: OrchestrationFlow)
    fun undeploy(flowId: String)
    fun execute(flowId: String, context: Map<String, Any>)
    val runningFlows: StateFlow<List<FlowExecution>>
}
```

---

## 4. IntelliJ Platform 集成

### 4.1 定制策略

基于 IntelliJ Community 进行定制，采用 **插件化架构** 最大化复用平台能力。

#### 4.1.1 复用的平台能力
- 代码编辑器（多语言支持）
- 项目管理系统
- VCS 集成
- 调试框架
- UI 框架（Swing/Compose）
- 插件系统

#### 4.1.2 新增的扩展点

```xml
<!-- plugin.xml 扩展点定义 -->
<extensionPoints>
    <!-- 设备类型扩展 -->
    <extensionPoint name="deviceType" 
                    interface="com.ideabase.device.DeviceTypeProvider"/>
    
    <!-- 协议适配器扩展 -->
    <extensionPoint name="protocolAdapter"
                    interface="com.ideabase.protocol.ProtocolAdapter"/>
    
    <!-- 拓扑视图节点渲染器 -->
    <extensionPoint name="topologyNodeRenderer"
                    interface="com.ideabase.topology.NodeRenderer"/>
    
    <!-- 编排节点类型 -->
    <extensionPoint name="orchestrationNodeType"
                    interface="com.ideabase.orchestration.NodeTypeProvider"/>
</extensionPoints>
```

### 4.2 核心插件

| 插件 | 功能 | 依赖 |
|------|------|------|
| `ideabase-core` | 核心服务（Zenoh, Protobuf, 设备注册） | - |
| `ideabase-device-hub` | 设备管理 UI、设备面板 | core |
| `ideabase-topology` | 拓扑可视化编辑器 | core |
| `ideabase-orchestration` | 流程编排引擎与编辑器 | core |
| `ideabase-ue-bridge` | Unreal Engine 集成 | core |
| `ideabase-deveco-bridge` | DevEco/鸿蒙集成 | core |
| `ideabase-coze-agent` | AI Agent 集成 | core |

### 4.3 工具窗口布局

```
┌─────────────────────────────────────────────────────────────────────┐
│  File  Edit  View  Device  Orchestration  Run  Tools  Help         │
├─────────────────────────────────────────────────────────────────────┤
│ ┌─────────┬───────────────────────────────────────┬──────────────┐ │
│ │         │                                       │              │ │
│ │ Project │          Editor / Topology            │   Device     │ │
│ │  Tree   │              View                     │    Hub       │ │
│ │         │                                       │              │ │
│ │         │                                       │  ┌────────┐  │ │
│ │         │                                       │  │ XR-001 │  │ │
│ │         │                                       │  │ ●Online│  │ │
│ │         │                                       │  └────────┘  │ │
│ │         │                                       │  ┌────────┐  │ │
│ │         │                                       │  │UAV-02  │  │ │
│ │         │                                       │  │ ●Busy  │  │ │
│ │         │                                       │  └────────┘  │ │
│ ├─────────┴───────────────────────────────────────┴──────────────┤ │
│ │  Console  │  Telemetry  │  Logs  │  AI Assistant               │ │
│ │                                                                 │ │
│ │  [XR-001] Pose: x=1.2 y=0.5 z=2.1 | 90fps | 12µs latency       │ │
│ └─────────────────────────────────────────────────────────────────┘ │
└─────────────────────────────────────────────────────────────────────┘
```

---

## 5. 构建与开发环境

### 5.1 前置要求
- JDK 21 (JetBrains Runtime)
- Kotlin 1.9+
- Gradle 8.5+
- IntelliJ IDEA 2024.1+

### 5.2 项目结构

```
idea-base-ide/
├── build.gradle.kts              # 根构建脚本
├── settings.gradle.kts           # 模块配置
├── gradle.properties             # Gradle 属性
│
├── platform/
│   ├── core/
│   │   ├── build.gradle.kts
│   │   └── src/main/kotlin/
│   │       └── com/ideabase/core/
│   │
│   ├── zenoh/
│   │   ├── build.gradle.kts
│   │   └── src/main/kotlin/
│   │       └── com/ideabase/zenoh/
│   │
│   └── protobuf/
│       ├── build.gradle.kts
│       └── src/main/kotlin/
│           └── com/ideabase/protobuf/
│
├── plugins/
│   ├── device-hub/
│   │   ├── build.gradle.kts
│   │   ├── src/main/kotlin/
│   │   └── src/main/resources/
│   │       └── META-INF/plugin.xml
│   │
│   └── topology-view/
│       └── ...
│
├── protocols/
│   └── proto/
│       ├── device.proto
│       ├── telemetry.proto
│       └── command.proto
│
└── docs/
    ├── DESIGN.md
    └── API.md
```

### 5.3 开发工作流

```bash
# 1. 克隆 IntelliJ Community (作为参考)
git clone --depth 1 https://github.com/JetBrains/intellij-community.git ../intellij-community

# 2. 构建项目
./gradlew build

# 3. 运行 IDE (开发模式)
./gradlew :plugins:device-hub:runIde

# 4. 生成 Protobuf
./gradlew :protocols:generateProto

# 5. 运行测试
./gradlew test
```

---

## 6. 开发路线图

### Phase 1: 基础设施 (MVP)
- [ ] 项目骨架搭建
- [ ] Zenoh Java/Kotlin 绑定集成
- [ ] Protobuf 消息定义
- [ ] 设备抽象框架
- [ ] 基础 IntelliJ 插件

### Phase 2: 设备管理
- [ ] 设备发现服务
- [ ] 设备管理 UI (Device Hub)
- [ ] 实时遥测面板
- [ ] XR 姿态数据接收

### Phase 3: 可视化编排
- [ ] 拓扑编辑器
- [ ] 流程编排引擎
- [ ] 可视化流程设计器

### Phase 4: 生态集成
- [ ] Unreal Engine 桥接
- [ ] DevEco 鸿蒙集成
- [ ] Coze Agent AI 集成
- [ ] ROS2 桥接

### Phase 5: 生产就绪
- [ ] 性能优化
- [ ] 安全加固
- [ ] 文档完善
- [ ] 社区建设

---

## 7. 关键技术挑战

### 7.1 Zenoh Java 绑定
Zenoh 官方提供 Rust/C/Python 实现，Java 绑定需通过 JNI 或 zenoh-jni 项目集成。

**方案**: 使用 zenoh-kotlin（通过 zenoh-jni）

### 7.2 高频数据处理
90Hz 姿态数据需要高效的数据管道，避免 GC 停顿。

**方案**: 
- 使用 Kotlin Coroutines Flow 处理
- 对象池复用 Protobuf 消息
- 异步 IO 隔离

### 7.3 跨平台支持
需支持 Windows/macOS/Linux。

**方案**: 
- 使用 Kotlin Multiplatform 抽象平台差异
- 条件编译 native 库加载

---

## 附录

### A. 参考资料
- [IntelliJ Platform SDK](https://plugins.jetbrains.com/docs/intellij/)
- [Zenoh Documentation](https://zenoh.io/docs/)
- [Protocol Buffers](https://protobuf.dev/)

### B. 术语表
| 术语 | 说明 |
|------|------|
| XR | Extended Reality (VR/AR/MR) |
| UAV | Unmanned Aerial Vehicle |
| ROS2 | Robot Operating System 2 |
| MCU | Microcontroller Unit |
| DevEco | HarmonyOS 开发工具 |
| Coze | 字节跳动 AI Agent 平台 |
