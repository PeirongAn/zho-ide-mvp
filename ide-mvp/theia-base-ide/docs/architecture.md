# ZHO 架构设计文档

> **ZHO** - Zero-latency Heterogeneous Orchestration  
> 零延迟异构编排系统

---

## 📌 快速导航

| 文档 | 说明 |
|------|------|
| [MVP 系统架构](mvp/architecture-mvp.md) | ✅ 已实现的 MVP 架构详图 |
| [通信协议](mvp/protocol.md) | 节点通信协议定义 |
| [UE5 集成方案](mvp/ue-integration.md) | Pixel Streaming 集成 |
| [Coze AI 集成](mvp/coze-integration.md) | AI Agent 集成方案 |
| [DevEco 集成](mvp/deveco-integration.md) | HarmonyOS CLI 集成 |

---

## 1. 项目愿景

构建一个**人机协同开发与指挥平台**，能够：

### 1.1 开发能力
- 统一调度多种开发工具（C#、鸿蒙、UE5 等）
- 提供 headless 语言服务，无需显示 IDE 界面
- 通过统一协议实现跨语言、跨平台通信

### 1.2 设备协同
- 接入交互设备（手柄、体感、VR/AR）
- 接入显示设备（多屏、大屏、HMD）
- 接入无人装备（无人机、机器人、AGV）

### 1.3 智能编排
- 集成 Coze AI 任务编排引擎
- 支持人机协同任务分配
- 动态能力边界分析

### 1.4 数据与分析
- 人、机、物元数据（Meta Data）管理
- 人机协同效率分析
- 任务完成绩效评估

---

## 2. 系统架构

### 2.1 整体架构图

```
┌─────────────────────────────────────────────────────────────────────────────────────┐
│                           ZHO 人机协同平台 (Theia-based)                             │
├─────────────────────────────────────────────────────────────────────────────────────┤
│  ┌────────────────────────────────────────────────────────────────────────────────┐ │
│  │                              前端 UI 层                                         │ │
│  │  ┌──────────┐ ┌──────────┐ ┌──────────┐ ┌──────────┐ ┌──────────────────────┐ │ │
│  │  │ Monaco   │ │ 态势感知  │ │ 设备监控  │ │ 任务编排  │ │ 绩效分析仪表盘       │ │ │
│  │  │ 编辑器   │ │ (地图)   │ │ (拓扑)   │ │ (工作流) │ │ (图表/报表)          │ │ │
│  │  └──────────┘ └──────────┘ └──────────┘ └──────────┘ └──────────────────────┘ │ │
│  └────────────────────────────────────────────────────────────────────────────────┘ │
│  ┌────────────────────────────────────────────────────────────────────────────────┐ │
│  │                              后端服务层 (Node.js)                               │ │
│  │  ┌────────────┐ ┌────────────┐ ┌────────────┐ ┌────────────┐ ┌──────────────┐ │ │
│  │  │ Zenoh      │ │ Meta Data  │ │ Coze 编排   │ │ 协同算法   │ │ 分析引擎     │ │ │
│  │  │ 通信总线   │ │ 元数据管理  │ │ AI 任务流   │ │ 人机分配   │ │ 绩效评估     │ │ │
│  │  └────────────┘ └────────────┘ └────────────┘ └────────────┘ └──────────────┘ │ │
│  │  ┌────────────┐ ┌────────────┐ ┌────────────┐                                 │ │
│  │  │ LSP 管理器  │ │ CLI 执行器  │ │ 设备驱动层  │                                 │ │
│  │  │ (语言服务) │ │ (编译/部署) │ │ (硬件抽象) │                                 │ │
│  │  └────────────┘ └────────────┘ └────────────┘                                 │ │
│  └────────────────────────────────────────────────────────────────────────────────┘ │
└─────────────────────────────────────────────────────────────────────────────────────┘
                                          │
                                    Zenoh (pub/sub)
                                          │
    ┌───────────────┬───────────────┬─────┴─────┬───────────────┬───────────────┐
    ▼               ▼               ▼           ▼               ▼               ▼
┌─────────┐   ┌─────────┐   ┌─────────┐   ┌─────────┐   ┌─────────┐   ┌─────────┐
│ 开发节点 │   │ 显示节点 │   │ 交互节点 │   │ 无人装备 │   │ AI 节点  │   │ 数据节点 │
│─────────│   │─────────│   │─────────│   │─────────│   │─────────│   │─────────│
│OmniSharp│   │ 大屏    │   │ VR/AR   │   │ 无人机   │   │ Coze    │   │ 数据库  │
│hvigorw  │   │ HMD     │   │ 手柄    │   │ 机器人   │   │ LLM     │   │ 时序DB  │
│UE5      │   │ 多屏    │   │ 体感    │   │ AGV     │   │ 视觉AI  │   │ 图数据库 │
└─────────┘   └─────────┘   └─────────┘   └─────────┘   └─────────┘   └─────────┘
```

### 2.2 分层架构

```
┌─────────────────────────────────────────────────────────────────┐
│                        应用层 (Application)                      │
│   态势感知 │ 任务编排 │ 绩效分析 │ 代码开发 │ 设备管理            │
├─────────────────────────────────────────────────────────────────┤
│                        服务层 (Service)                          │
│   Coze编排 │ 协同算法 │ 元数据管理 │ 分析引擎 │ LSP/CLI          │
├─────────────────────────────────────────────────────────────────┤
│                        通信层 (Communication)                    │
│                    Zenoh (pub/sub + query)                      │
├─────────────────────────────────────────────────────────────────┤
│                        适配层 (Adapter)                          │
│   设备驱动 │ 协议转换 │ 数据采集 │ 指令下发                       │
├─────────────────────────────────────────────────────────────────┤
│                        资源层 (Resource)                         │
│   人 (操作员) │ 机 (设备/装备) │ 物 (环境/目标)                  │
└─────────────────────────────────────────────────────────────────┘
```

### 2.3 核心组件总览

| 组件 | 职责 | 技术选型 |
|------|------|---------|
| **ZHO Core** | 调度中枢，消息路由 | Node.js + TypeScript |
| **通信层** | 跨进程/跨网络通信 | Zenoh (WebSocket + Native) |
| **协议层** | 消息序列化 | Protocol Buffers |
| **语言服务** | 代码智能 | LSP (OmniSharp, TS Server) |
| **构建服务** | 编译打包 | CLI (dotnet, hvigorw, npm) |
| **元数据服务** | 人机物数据管理 | PostgreSQL + Redis |
| **AI 编排** | 智能任务调度 | Coze API |
| **分析引擎** | 绩效评估 | ClickHouse + Grafana |
| **IDE 壳** | 用户界面 | Theia + Monaco |

---

## 3. 设备接入层

### 3.1 设备分类

```
┌─────────────────────────────────────────────────────────────────┐
│                         设备资源池                               │
├─────────────────┬─────────────────┬─────────────────────────────┤
│   交互设备       │   显示设备       │   无人装备                   │
├─────────────────┼─────────────────┼─────────────────────────────┤
│ • VR 头显       │ • 大屏显示器     │ • 无人机 (UAV)              │
│ • AR 眼镜       │ • 多屏阵列       │ • 无人车 (UGV)              │
│ • 手柄/摇杆     │ • HMD           │ • 机械臂                    │
│ • 体感设备      │ • 投影仪        │ • AGV                       │
│ • 触控屏        │ • LED 墙        │ • 水下机器人 (ROV)          │
│ • 语音输入      │ • 全息显示      │ • 协作机器人                 │
└─────────────────┴─────────────────┴─────────────────────────────┘
```

### 3.2 设备适配器架构

```
┌─────────────────────────────────────────────────────────────────┐
│                      设备适配层 (Device Adapter)                 │
├─────────────────────────────────────────────────────────────────┤
│  ┌─────────────────┐  ┌─────────────────┐  ┌─────────────────┐ │
│  │  SDK Wrapper    │  │  Protocol Bridge │  │  Driver Layer   │ │
│  │  ─────────────  │  │  ─────────────── │  │  ────────────── │ │
│  │  • DJI SDK      │  │  • MQTT → Zenoh  │  │  • USB/Serial   │ │
│  │  • SteamVR      │  │  • ROS → Zenoh   │  │  • Bluetooth    │ │
│  │  • OpenXR       │  │  • RTSP → Zenoh  │  │  • WiFi/5G      │ │
│  │  • Unity XR     │  │  • Modbus→ Zenoh │  │  • Ethernet     │ │
│  └─────────────────┘  └─────────────────┘  └─────────────────┘ │
│                              │                                  │
│                              ▼                                  │
│                    ┌─────────────────┐                         │
│                    │  Zenoh Adapter  │                         │
│                    │  统一设备抽象    │                         │
│                    └─────────────────┘                         │
└─────────────────────────────────────────────────────────────────┘
```

### 3.3 设备能力描述

每个设备注册时需要上报能力描述：

```protobuf
message DeviceCapability {
    string device_id = 1;
    string device_type = 2;          // "uav", "ugv", "vr_hmd", "display"
    string manufacturer = 3;
    string model = 4;
    
    // 能力标签
    repeated string capabilities = 5; // ["fly", "camera", "lidar", "arm"]
    
    // 物理约束
    PhysicalConstraints constraints = 6;
    
    // 通信参数
    CommunicationParams comm = 7;
}

message PhysicalConstraints {
    float max_speed = 1;              // m/s
    float max_altitude = 2;           // m (仅飞行器)
    float battery_capacity = 3;       // mAh
    float payload_capacity = 4;       // kg
    float operation_radius = 5;       // m
}

message CommunicationParams {
    string protocol = 1;              // "zenoh", "mqtt", "ros2"
    int32 latency_ms = 2;
    float bandwidth_mbps = 3;
}
```

---

## 4. 元数据管理 (Meta Data)

### 4.1 元数据模型

```
┌─────────────────────────────────────────────────────────────────┐
│                      元数据管理系统                              │
├─────────────────┬─────────────────┬─────────────────────────────┤
│   人员元数据     │   设备元数据     │   环境/目标元数据            │
├─────────────────┼─────────────────┼─────────────────────────────┤
│ • 身份信息      │ • 设备档案      │ • 地理信息                  │
│ • 技能画像      │ • 能力参数      │ • 环境参数                  │
│ • 认证资质      │ • 维护记录      │ • 目标属性                  │
│ • 工作状态      │ • 实时状态      │ • 约束条件                  │
│ • 历史绩效      │ • 历史任务      │ • 关联关系                  │
└─────────────────┴─────────────────┴─────────────────────────────┘
```

### 4.2 人员元数据

```protobuf
message PersonMeta {
    string person_id = 1;
    string name = 2;
    string role = 3;                  // "operator", "supervisor", "commander"
    
    // 技能画像
    repeated Skill skills = 4;
    
    // 认证资质
    repeated Certification certifications = 5;
    
    // 当前状态
    PersonState state = 6;
    
    // 能力边界
    CapabilityBoundary capability = 7;
}

message Skill {
    string skill_name = 1;            // "uav_pilot", "robot_control", "coding"
    int32 proficiency_level = 2;      // 1-10
    int32 experience_hours = 3;
}

message Certification {
    string cert_name = 1;
    string cert_id = 2;
    int64 issue_date = 3;
    int64 expiry_date = 4;
}

message PersonState {
    bool is_online = 1;
    string current_task_id = 2;
    float workload = 3;               // 0.0 - 1.0
    float fatigue_level = 4;          // 0.0 - 1.0
    int64 last_active_time = 5;
}

message CapabilityBoundary {
    int32 max_concurrent_tasks = 1;
    repeated string operable_devices = 2;
    float reaction_time_ms = 3;
    float accuracy_rate = 4;
}
```

### 4.3 设备元数据

```protobuf
message DeviceMeta {
    string device_id = 1;
    string device_name = 2;
    string device_type = 3;
    
    // 设备档案
    DeviceProfile profile = 4;
    
    // 实时状态
    DeviceState state = 5;
    
    // 维护信息
    MaintenanceInfo maintenance = 6;
    
    // 能力参数
    DeviceCapability capability = 7;
}

message DeviceProfile {
    string manufacturer = 1;
    string model = 2;
    string serial_number = 3;
    int64 purchase_date = 4;
    string firmware_version = 5;
}

message DeviceState {
    bool is_online = 1;
    float battery_level = 2;          // 0.0 - 1.0
    float health_score = 3;           // 0.0 - 1.0
    GeoPosition position = 4;
    string current_task_id = 5;
    DeviceMode mode = 6;              // IDLE, WORKING, CHARGING, ERROR
    
    enum DeviceMode {
        IDLE = 0;
        WORKING = 1;
        CHARGING = 2;
        MAINTENANCE = 3;
        ERROR = 4;
    }
}

message GeoPosition {
    double latitude = 1;
    double longitude = 2;
    double altitude = 3;
    float heading = 4;                // 航向角
    float speed = 5;                  // m/s
}
```

### 4.4 元数据存储架构

```
┌─────────────────────────────────────────────────────────────────┐
│                      元数据存储层                                │
├─────────────────┬─────────────────┬─────────────────────────────┤
│   PostgreSQL    │   Redis         │   Neo4j                     │
│   (结构化数据)   │   (实时状态)     │   (关系图谱)                 │
├─────────────────┼─────────────────┼─────────────────────────────┤
│ • 人员档案      │ • 在线状态      │ • 人-设备关系               │
│ • 设备档案      │ • 位置缓存      │ • 设备-任务关系             │
│ • 任务记录      │ • 心跳数据      │ • 技能-任务匹配             │
│ • 配置数据      │ • Session       │ • 协同网络                  │
└─────────────────┴─────────────────┴─────────────────────────────┘
```

---

## 5. Coze AI 任务编排

### 5.1 Coze 集成架构

```
┌─────────────────────────────────────────────────────────────────┐
│                      Coze 编排引擎集成                           │
├─────────────────────────────────────────────────────────────────┤
│                                                                 │
│   ┌─────────────────┐      ┌─────────────────┐                 │
│   │  ZHO 任务请求    │ ───► │  Coze Workflow  │                 │
│   │  (自然语言/结构) │      │  Bot/Agent      │                 │
│   └─────────────────┘      └────────┬────────┘                 │
│                                     │                          │
│                                     ▼                          │
│   ┌─────────────────────────────────────────────────────────┐  │
│   │                    Coze 工作流引擎                        │  │
│   │  ┌─────────┐  ┌─────────┐  ┌─────────┐  ┌─────────┐    │  │
│   │  │ 意图理解 │─►│ 任务分解 │─►│ 资源匹配 │─►│ 执行编排 │    │  │
│   │  └─────────┘  └─────────┘  └─────────┘  └─────────┘    │  │
│   └─────────────────────────────────────────────────────────┘  │
│                                     │                          │
│                                     ▼                          │
│   ┌─────────────────────────────────────────────────────────┐  │
│   │                    执行计划 (Execution Plan)              │  │
│   │  • 子任务列表                                             │  │
│   │  • 人机分配                                               │  │
│   │  • 时序约束                                               │  │
│   │  • 资源锁定                                               │  │
│   └─────────────────────────────────────────────────────────┘  │
│                                     │                          │
│                                     ▼                          │
│                            Zenoh 指令下发                       │
│                                                                 │
└─────────────────────────────────────────────────────────────────┘
```

### 5.2 Coze 工作流定义

```yaml
# coze-workflow-example.yaml
name: "巡检任务编排"
trigger:
  - type: command
    pattern: "执行{area}区域巡检"

steps:
  - id: parse_intent
    type: llm
    prompt: "解析用户意图，提取巡检区域和要求"
    
  - id: query_resources
    type: plugin
    plugin: zho_meta_query
    params:
      query: "可用无人机 AND 电量>50%"
      
  - id: generate_plan
    type: llm
    prompt: |
      根据以下信息生成巡检计划：
      - 区域: {{parse_intent.area}}
      - 可用设备: {{query_resources.devices}}
      - 人员: {{query_resources.operators}}
      
  - id: human_confirm
    type: interaction
    message: "确认执行以下计划？\n{{generate_plan.summary}}"
    
  - id: dispatch
    type: plugin
    plugin: zho_dispatcher
    params:
      plan: "{{generate_plan.plan}}"
```

### 5.3 Coze 插件开发

```typescript
// ZHO Coze Plugin: 元数据查询
interface ZhoMetaQueryPlugin {
    name: "zho_meta_query";
    
    // 输入参数
    input: {
        query: string;           // 查询条件
        resource_type?: string;  // "person" | "device" | "all"
    };
    
    // 输出结果
    output: {
        devices: DeviceMeta[];
        operators: PersonMeta[];
        total_count: number;
    };
}

// ZHO Coze Plugin: 任务分发
interface ZhoDispatcherPlugin {
    name: "zho_dispatcher";
    
    input: {
        plan: ExecutionPlan;
    };
    
    output: {
        task_id: string;
        status: "dispatched" | "failed";
        assigned_resources: ResourceAssignment[];
    };
}
```

---

## 6. 人机协同算法

### 6.1 协同模型

```
┌─────────────────────────────────────────────────────────────────┐
│                      人机协同决策模型                            │
├─────────────────────────────────────────────────────────────────┤
│                                                                 │
│   输入层                                                        │
│   ┌─────────────┐ ┌─────────────┐ ┌─────────────┐              │
│   │ 任务需求    │ │ 人员状态    │ │ 设备状态    │              │
│   └──────┬──────┘ └──────┬──────┘ └──────┬──────┘              │
│          │               │               │                      │
│          └───────────────┼───────────────┘                      │
│                          ▼                                      │
│   决策层                                                        │
│   ┌─────────────────────────────────────────────────────────┐  │
│   │                 人机协同优化器                            │  │
│   │  ┌──────────────┐  ┌──────────────┐  ┌──────────────┐   │  │
│   │  │ 能力匹配     │  │ 负载均衡     │  │ 风险评估     │   │  │
│   │  │ (技能→任务)  │  │ (人/机分配)  │  │ (疲劳/故障)  │   │  │
│   │  └──────────────┘  └──────────────┘  └──────────────┘   │  │
│   └─────────────────────────────────────────────────────────┘  │
│                          │                                      │
│                          ▼                                      │
│   输出层                                                        │
│   ┌─────────────────────────────────────────────────────────┐  │
│   │  分配方案 │ 协同策略 │ 备选预案 │ 风险预警              │  │
│   └─────────────────────────────────────────────────────────┘  │
│                                                                 │
└─────────────────────────────────────────────────────────────────┘
```

### 6.2 能力边界分析

```protobuf
message CapabilityAnalysis {
    string analysis_id = 1;
    int64 timestamp = 2;
    
    // 人的能力边界
    HumanCapability human = 3;
    
    // 机的能力边界
    MachineCapability machine = 4;
    
    // 协同增益
    SynergyGain synergy = 5;
    
    // 建议
    repeated Recommendation recommendations = 6;
}

message HumanCapability {
    float cognitive_load = 1;         // 认知负荷 0-1
    float physical_endurance = 2;     // 体力耐久 0-1
    float decision_accuracy = 3;      // 决策准确率
    float reaction_speed = 4;         // 反应速度 ms
    
    // 瓶颈分析
    repeated string bottlenecks = 5;  // ["fatigue", "multitasking_limit"]
}

message MachineCapability {
    float processing_capacity = 1;    // 处理能力利用率
    float sensor_coverage = 2;        // 感知覆盖率
    float action_precision = 3;       // 动作精度
    float reliability = 4;            // 可靠性
    
    // 限制因素
    repeated string limitations = 5;  // ["battery", "network_latency"]
}

message SynergyGain {
    float efficiency_boost = 1;       // 效率提升比例
    float error_reduction = 2;        // 错误减少比例
    float coverage_expansion = 3;     // 覆盖扩展比例
}

message Recommendation {
    string type = 1;                  // "workload_balance", "skill_training"
    string description = 2;
    float priority = 3;
}
```

### 6.3 协同策略引擎

```typescript
// 人机协同策略类型
enum CollaborationStrategy {
    HUMAN_LEAD = "human_lead",        // 人主导，机辅助
    MACHINE_LEAD = "machine_lead",    // 机主导，人监督
    PARALLEL = "parallel",            // 并行协作
    SEQUENTIAL = "sequential",        // 串行接力
    ADAPTIVE = "adaptive"             // 自适应切换
}

// 策略选择算法
interface StrategySelector {
    selectStrategy(
        task: Task,
        human: PersonMeta,
        machine: DeviceMeta
    ): CollaborationStrategy;
    
    evaluateEffectiveness(
        strategy: CollaborationStrategy,
        context: TaskContext
    ): EffectivenessScore;
}
```

---

## 7. 绩效分析引擎

### 7.1 指标体系

```
┌─────────────────────────────────────────────────────────────────┐
│                      绩效指标体系                                │
├─────────────────┬─────────────────┬─────────────────────────────┤
│   效率指标       │   质量指标       │   协同指标                   │
├─────────────────┼─────────────────┼─────────────────────────────┤
│ • 任务完成时间  │ • 任务成功率    │ • 人机切换次数              │
│ • 资源利用率    │ • 错误率        │ • 通信延迟                  │
│ • 响应时间      │ • 精度          │ • 协同等待时间              │
│ • 吞吐量        │ • 一致性        │ • 冲突解决时间              │
└─────────────────┴─────────────────┴─────────────────────────────┘
```

### 7.2 绩效数据模型

```protobuf
message PerformanceMetrics {
    string task_id = 1;
    string session_id = 2;
    int64 start_time = 3;
    int64 end_time = 4;
    
    // 效率指标
    EfficiencyMetrics efficiency = 5;
    
    // 质量指标
    QualityMetrics quality = 6;
    
    // 协同指标
    CollaborationMetrics collaboration = 7;
    
    // 资源消耗
    ResourceConsumption resources = 8;
}

message EfficiencyMetrics {
    int64 total_duration_ms = 1;
    int64 active_duration_ms = 2;
    int64 idle_duration_ms = 3;
    float throughput = 4;              // 单位时间完成量
    float resource_utilization = 5;    // 资源利用率
}

message QualityMetrics {
    bool task_completed = 1;
    float success_rate = 2;
    int32 error_count = 3;
    float accuracy = 4;
    float consistency = 5;
}

message CollaborationMetrics {
    int32 handover_count = 1;          // 人机切换次数
    int64 avg_handover_time_ms = 2;    // 平均切换时间
    int32 conflict_count = 3;          // 冲突次数
    int64 avg_response_time_ms = 4;    // 平均响应时间
    float sync_score = 5;              // 同步得分
}

message ResourceConsumption {
    float human_workload_hours = 1;
    float machine_runtime_hours = 2;
    float energy_consumed_kwh = 3;
    float network_traffic_mb = 4;
}
```

### 7.3 分析报表

```
┌─────────────────────────────────────────────────────────────────┐
│                      绩效分析仪表盘                              │
├─────────────────────────────────────────────────────────────────┤
│                                                                 │
│   ┌──────────────────────────────────────────────────────────┐ │
│   │  任务完成趋势                                              │ │
│   │  ████████████████████ 95%                                │ │
│   │  ▲                                                        │ │
│   │  │    ╱\    /\                                           │ │
│   │  │   /  \  /  \   /\                                     │ │
│   │  │  /    \/    \_/  \                                    │ │
│   │  └──────────────────────────────────────► 时间           │ │
│   └──────────────────────────────────────────────────────────┘ │
│                                                                 │
│   ┌─────────────────┐  ┌─────────────────┐  ┌───────────────┐ │
│   │ 人员绩效 TOP5   │  │ 设备利用率      │  │ 协同效率       │ │
│   │ ────────────── │  │ ────────────── │  │ ───────────── │ │
│   │ 1. 张三 98.5%  │  │ UAV-01  87%    │  │ 切换: 12次    │ │
│   │ 2. 李四 96.2%  │  │ UAV-02  82%    │  │ 延迟: 45ms    │ │
│   │ 3. 王五 94.8%  │  │ Robot-A 76%    │  │ 同步: 94%     │ │
│   └─────────────────┘  └─────────────────┘  └───────────────┘ │
│                                                                 │
└─────────────────────────────────────────────────────────────────┘
```

---

## 8. 通信协议（完整版）

### 8.1 Zenoh Topic 设计

```
zho/
├── cmd/                          # 指令下发
│   ├── task/{task_id}           # 任务指令
│   ├── device/{device_id}       # 设备控制
│   └── person/{person_id}       # 人员通知
│
├── status/                       # 状态上报
│   ├── device/{device_id}       # 设备状态
│   ├── person/{person_id}       # 人员状态
│   └── task/{task_id}           # 任务状态
│
├── telemetry/                    # 遥测数据
│   ├── device/{device_id}       # 设备遥测
│   ├── position/{entity_id}     # 位置信息
│   └── sensor/{sensor_id}       # 传感器数据
│
├── meta/                         # 元数据同步
│   ├── person/                  # 人员元数据
│   ├── device/                  # 设备元数据
│   └── environment/             # 环境元数据
│
├── analysis/                     # 分析结果
│   ├── performance/             # 绩效分析
│   ├── capability/              # 能力分析
│   └── prediction/              # 预测分析
│
├── ai/                           # AI 服务
│   ├── coze/request             # Coze 请求
│   ├── coze/response            # Coze 响应
│   └── llm/                     # LLM 交互
│
└── ui/                           # UI 通知
    ├── notify                   # 用户提示
    ├── alert                    # 告警
    └── dashboard                # 仪表盘更新
```

### 8.2 完整 Protobuf 定义

见附录 A: `schema-full.proto`

---

## 9. 技术选型总结

| 层级 | 技术 | 理由 |
|------|------|------|
| IDE 框架 | Theia | 可定制、Node.js 后端、支持 VS Code 扩展 |
| 通信 | Zenoh | 高性能、支持多种传输、pub/sub + query |
| 序列化 | Protobuf | 跨语言、高效、强类型 |
| 关系数据库 | PostgreSQL | 元数据存储、事务支持 |
| 缓存 | Redis | 实时状态、Session |
| 图数据库 | Neo4j | 关系图谱、能力匹配 |
| 时序数据库 | ClickHouse | 遥测数据、绩效分析 |
| AI 编排 | Coze | 工作流引擎、LLM 集成 |
| 可视化 | ECharts/Grafana | 仪表盘、报表 |
| 地图 | Cesium/Mapbox | 态势感知、3D 可视化 |

---

## 10. 部署架构

### 10.1 单机部署（开发/小规模）

```
┌─────────────────────────────────────────────────────────────────┐
│                         单机部署                                 │
├─────────────────────────────────────────────────────────────────┤
│  ┌─────────────┐  ┌─────────────┐  ┌─────────────────────────┐ │
│  │ ZHO IDE     │  │ Zenoh       │  │ 数据库                  │ │
│  │ (Theia)     │  │ Router      │  │ PG + Redis + ClickHouse │ │
│  └─────────────┘  └─────────────┘  └─────────────────────────┘ │
└─────────────────────────────────────────────────────────────────┘
```

### 10.2 分布式部署（生产/大规模）

```
┌─────────────────────────────────────────────────────────────────┐
│                        云端 / 指挥中心                           │
│  ┌──────────┐  ┌──────────┐  ┌──────────┐  ┌──────────┐       │
│  │ ZHO Web  │  │ Coze     │  │ 分析引擎  │  │ 数据集群  │       │
│  │ (Theia)  │  │ Service  │  │ 绩效/AI  │  │ PG/CH    │       │
│  └──────────┘  └──────────┘  └──────────┘  └──────────┘       │
│                       │ Zenoh Cluster │                        │
└───────────────────────┼───────────────┼────────────────────────┘
                        │               │
          ┌─────────────┼───────────────┼─────────────┐
          │             │               │             │
┌─────────┴────┐ ┌──────┴─────┐ ┌───────┴────┐ ┌─────┴──────┐
│   边缘节点 A  │ │  边缘节点 B │ │ 边缘节点 C │ │ 移动节点   │
│   (现场)     │ │  (现场)    │ │  (现场)   │ │ (车载)     │
│  ┌────────┐  │ │ ┌────────┐ │ │ ┌────────┐│ │ ┌────────┐ │
│  │Zenoh   │  │ │ │Zenoh   │ │ │ │Zenoh   ││ │ │Zenoh   │ │
│  │Router  │  │ │ │Router  │ │ │ │Router  ││ │ │Router  │ │
│  └────────┘  │ │ └────────┘ │ │ └────────┘│ │ └────────┘ │
│  UAV│Robot  │ │ Display    │ │ VR/AR    │ │ 操作终端   │
└──────────────┘ └────────────┘ └──────────┘ └────────────┘
```

---

## 11. 安全设计

### 11.1 安全分层

| 层级 | 措施 |
|------|------|
| 网络层 | TLS 加密、VPN、防火墙 |
| 认证层 | OAuth 2.0、JWT、设备证书 |
| 授权层 | RBAC、Topic 级权限控制 |
| 审计层 | 操作日志、行为分析 |
| 数据层 | 加密存储、脱敏处理 |

### 11.2 设备安全

- 设备身份认证（证书/Token）
- 指令签名验证
- 异常行为检测
- 远程锁定/销毁能力

---

## 12. 附录

### 附录 A: 完整 Protobuf 定义

见文件: `docs/schema-full.proto`

### 附录 B: API 参考

见文件: `docs/api-reference.md`

### 附录 C: 部署指南

见文件: `docs/deployment-guide.md`

---

*文档版本: 2.0*  
*最后更新: 2026-01-29*
