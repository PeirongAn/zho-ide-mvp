# 空间输入 — 指环打点控制机器狗 详细设计文档

> 在虚拟环境（UE5）中，操作员通过指环打点，让机器狗到达虚拟环境中的目标位置

---

## 1. 需求概述

### 1.1 场景描述

操作员佩戴指环（或使用 VR 手柄/鼠标）在 UE5 虚拟 3D 场景中标记一个目标位置，系统自动识别打点坐标并指挥机器狗（DeviceActor）平滑移动到该位置。

### 1.2 用户交互流程

```
操作员(指环) ──打点──→ UE5 场景(3D 坐标) ──WebSocket──→ IDE 后端 ──Plan Pipeline──→ 机器狗移动
```

### 1.3 核心目标

| 目标 | 说明 |
|---|---|
| **零文本输入** | 无需输入自然语言，直接通过空间交互触发移动指令 |
| **低延迟** | 打点到指令下发 < 200ms（不含物理移动时间） |
| **坐标精准** | UE5 ↔ 系统内部坐标转换误差 < 1cm |
| **自动目标匹配** | 未指定实体时，自动选择距离最近的同类型设备 |
| **与 Plan Mode 复用** | 复用现有的 PlanExecutor、Zenoh 通道、DeviceActor 基础设施 |

---

## 2. 架构概览

### 2.1 在系统架构中的位置

空间输入作为 **模块 3（Plan Mode）的第二输入通道**，与文本输入并列：

```
                    ┌────────────────────┐
                    │    操作员 (Human)    │
                    └──────┬──────┬──────┘
                           │      │
                  文本/语音  │      │  空间打点（指环/手柄）
                           │      │
                           ▼      ▼
                ┌──────────────────────────┐
                │   PlanModeOrchestrator    │
                │                          │
                │  processInput(string)    │ ← 文本入口（已有）
                │  processSpatialPoint()   │ ← 空间入口（新增）
                │                          │
                └─────────────┬────────────┘
                              │
                              ▼
                ┌──────────────────────────┐
                │       PlanExecutor        │
                │   ActionSignal → Zenoh    │
                └─────────────┬────────────┘
                              │
                              ▼
                ┌──────────────────────────┐
                │  DeviceActor (UE5)        │
                │  InterpToTarget 平滑移动  │
                └──────────────────────────┘
```

### 2.2 跨进程数据流

```
┌─────────────────────────────────────────────────────────────────────────┐
│  UE5 进程                                                                │
│                                                                         │
│  [指环SDK / 射线检测]                                                    │
│        │                                                                │
│        ▼                                                                │
│  USpatialInputComponent                                                 │
│        │ TryPlacePoint() / PlacePointAtLocation()                       │
│        │                                                                │
│        ├──→ OnSpatialPointPlaced (Blueprint Event)                      │
│        │                                                                │
│        ▼                                                                │
│  UZhoWebSocket::SendJson("spatial_point", {x, y, z, source, ...})      │
│                                                                         │
└────────────────────────────────┬────────────────────────────────────────┘
                                 │ WebSocket (ws://localhost:8081)
                                 ▼
┌─────────────────────────────────────────────────────────────────────────┐
│  IDE 后端 (Node.js / Theia)                                              │
│                                                                         │
│  ZhoWebSocketServer                                                     │
│        │ onMessage → handleWebSocketMessage()                           │
│        ▼                                                                │
│  ZhoCoreBackendService.handleSpatialPoint()                             │
│        │                                                                │
│        ├──→ onSpatialPoint 事件（Emitter）                               │
│        ├──→ Zenoh publish("zho/input/spatial/point")                    │
│        ▼                                                                │
│  PlanModeOrchestrator.processSpatialPoint()                             │
│        │                                                                │
│        ├──→ convertUE5ToInternal() — 坐标转换                           │
│        ├──→ resolveNearestEntity() — 目标匹配                           │
│        ├──→ 构建 MissionGoal                                            │
│        ▼                                                                │
│  PlanExecutor.execute()                                                 │
│        │                                                                │
│        └──→ Zenoh publish("zho/device/{entityId}/cmd")                  │
│                                                                         │
└────────────────────────────────┬────────────────────────────────────────┘
                                 │ Zenoh / WebSocket
                                 ▼
┌─────────────────────────────────────────────────────────────────────────┐
│  UE5 进程（接收端）                                                       │
│                                                                         │
│  ZhoDataManager → OnDeviceUpdated                                       │
│        │                                                                │
│        ▼                                                                │
│  DeviceActor.UpdateState(newPosition)                                   │
│        │                                                                │
│        ▼                                                                │
│  InterpToTarget() — 插值平滑移动到目标位置                                │
│                                                                         │
└─────────────────────────────────────────────────────────────────────────┘
```

---

## 3. 数据结构定义

### 3.1 SpatialPointEvent（UE5 → IDE 传输格式）

```typescript
/** 空间输入来源 */
type SpatialInputSource = 'ring' | 'controller' | 'mouse' | 'touch' | 'gaze';

/** 空间打点事件 */
interface SpatialPointEvent {
    source: SpatialInputSource;      // 输入来源
    point: GeoPoint;                 // 打点坐标（UE5 世界坐标，单位：厘米）
    hitActor?: string;               // 点击到的 Actor 名称
    hitNormal?: GeoPoint;            // 碰撞面法线方向
    targetEntity?: string;           // 指定目标实体 ID（如 "dog-01"）
    targetEntityType?: string;       // 指定目标实体类型（如 "robot"）
    timestamp: number;               // 时间戳
}
```

**设计决策**：
- `point` 使用 UE5 原始坐标（厘米），由 IDE 侧负责转换，避免 UE5 蓝图做数学运算
- `targetEntity` 可选：留空时由 `resolveNearestEntity()` 自动匹配最近的同类型设备
- `source` 区分不同输入设备，便于后续做设备特定的参数调整

### 3.2 SpatialInputResult（处理结果）

```typescript
interface SpatialInputResult {
    goal: MissionGoal;               // 构建的任务目标
    plan?: ProposedPlan;             // 如走 PLANNING 路径则有
    decision?: PlanDecision;         // 如经过审批则有
    executed?: boolean;              // 是否执行成功
}
```

### 3.3 WebSocket 消息格式（UE5 → IDE）

```json
{
    "type": "spatial_point",
    "data": {
        "source": "ring",
        "x": "15320.5",
        "y": "8740.2",
        "z": "100.0",
        "targetEntity": "dog-01",
        "targetEntityType": "robot",
        "hitActor": "Floor_01",
        "hitNormalX": "0.0",
        "hitNormalY": "0.0",
        "hitNormalZ": "1.0"
    },
    "timestamp": 1739088000000
}
```

> 注意：由于 UE5 `SendJson` 使用 `TMap<FString, FString>`，所有值为字符串。IDE 侧用 `parseFloat` 转换。

### 3.4 Zenoh Topic

| Topic | 方向 | 说明 |
|---|---|---|
| `zho/input/spatial/point` | UE5 → 全局 | 打点事件广播（IDE 中继） |
| `zho/device/{entityId}/cmd` | IDE → 设备 | MOVE 动作指令下发 |
| `zho/plan/{planId}/execution` | IDE → UI | 执行状态更新 |

---

## 4. 模块详细设计

### 4.1 UE5 侧：SpatialInputComponent

**文件位置**：`ue5-client/Source/ZhoClient/SpatialInputComponent.h/.cpp`

**类型**：UActorComponent（BlueprintSpawnableComponent）

#### 4.1.1 类图

```
USpatialInputComponent : UActorComponent
├── 配置属性
│   ├── InputSource: FString          // "ring" | "controller" | "mouse"
│   ├── TraceDistance: float           // 射线最大距离 (默认 50000cm = 500m)
│   ├── TraceChannel: ECollisionChannel
│   ├── TargetEntity: FString          // 目标设备 ID（可选）
│   ├── TargetEntityType: FString      // 目标设备类型（默认 "robot"）
│   ├── bAutoTrace: bool               // 持续追踪模式
│   ├── AutoTraceInterval: float       // 追踪间隔（秒）
│   ├── bDrawDebugPoint: bool          // 是否画调试标记
│   └── DebugPointDuration: float      // 调试标记持续时间
│
├── 公开方法 (BlueprintCallable)
│   ├── TryPlacePoint(): bool          // 射线检测 + 打点
│   ├── PlacePointAtLocation(FVector)  // 直接坐标打点
│   └── SetWebSocket(UZhoWebSocket*)   // 设置通信连接
│
├── 事件 (BlueprintAssignable)
│   └── OnSpatialPointPlaced(FVector, FHitResult)
│
└── 内部方法
    ├── PerformTrace(FHitResult&): bool  // 射线检测
    ├── SendPointToIDE(FVector, FHitResult*)  // WebSocket 发送
    └── DrawDebugMarker(FVector)         // 调试可视化
```

#### 4.1.2 射线检测逻辑

```
TryPlacePoint()
    │
    ├─ 获取 PlayerController 的视角位置和朝向
    │   GetPlayerViewPoint(TraceStart, ViewRotation)
    │
    ├─ 计算射线终点
    │   TraceEnd = TraceStart + ViewRotation.Vector() * TraceDistance
    │
    ├─ 执行射线检测
    │   LineTraceSingleByChannel(HitResult, Start, End, Channel)
    │
    ├─ 命中？
    │   ├─ YES → OnSpatialPointPlaced.Broadcast(HitLocation, HitResult)
    │   │        SendPointToIDE(HitLocation, &HitResult)
    │   │        DrawDebugMarker(HitLocation)   // 可选
    │   │        return true
    │   │
    │   └─ NO  → return false
```

#### 4.1.3 两种打点模式

| 模式 | 触发方式 | 适用场景 |
|---|---|---|
| **手动打点** | 蓝图中调用 `TryPlacePoint()` | 指环按下、手柄扳机、鼠标点击 |
| **自动追踪** | 设置 `bAutoTrace = true` | 指环悬停追踪（按间隔持续发送） |
| **直接坐标** | 调用 `PlacePointAtLocation(FVector)` | 指环 SDK 直接返回世界坐标 |

#### 4.1.4 调试可视化

打点成功时在 UE5 场景中绘制：
- **青色球体**（半径 15cm）：标记打点位置
- **青色十字线**（60cm 跨度）：精确定位
- **绿色竖线**（5→100cm）：向上的指示线

持续时间由 `DebugPointDuration` 控制（默认 5 秒）。

#### 4.1.5 与 ZhoGameMode 的集成

`ZhoGameMode::StartPlay()` 自动创建 `SpatialInputComponent` 并连接 WebSocket：

```cpp
SpatialInput = NewObject<USpatialInputComponent>(this);
SpatialInput->RegisterComponent();
SpatialInput->SetWebSocket(DataManager->GetWebSocket());  // 共享连接
SpatialInput->OnSpatialPointPlaced.AddDynamic(this, &AZhoGameMode::OnSpatialPointPlaced);
```

---

### 4.2 IDE 侧：WebSocket 消息处理

**文件位置**：`zho-core/src/node/zho-core-backend-service.ts`

#### 4.2.1 消息路由

`handleWebSocketMessage` 新增两个 case：

```
WebSocket Message (type)
    │
    ├─ "spatial_point" → handleSpatialPoint()
    │   ├─ 解析坐标（兼容 string/number）
    │   ├─ 发射 onSpatialPoint 事件
    │   ├─ Zenoh 广播到 zho/input/spatial/point
    │   └─ 回复 spatial_point_ack
    │
    ├─ "register" → handleUE5Registration()
    │   ├─ 关联 WebSocket clientId 到 nodeId
    │   ├─ 注册到 NodeRegistry
    │   └─ 回复 register_ack
    │
    ├─ "get_nodes" → 返回节点列表
    └─ "ping" → 返回 pong
```

#### 4.2.2 SpatialPointMessage 解析

IDE 端的解析逻辑兼容 UE5 `SendJson` 的字符串值：

```typescript
interface SpatialPointMessage {
    source: string;              // 输入来源
    x: number;                   // UE5 X 坐标
    y: number;                   // UE5 Y 坐标
    z: number;                   // UE5 Z 坐标
    targetEntity?: string;       // 目标实体 ID
    targetEntityType?: string;   // 目标实体类型
    hitActor?: string;           // 碰撞 Actor
    hitNormalX?: number;         // 碰撞法线 X
    hitNormalY?: number;         // 碰撞法线 Y
    hitNormalZ?: number;         // 碰撞法线 Z
}
```

**字段兼容性**：同时支持 `x/X`、`targetEntity/target_entity` 等大小写和命名风格。

#### 4.2.3 事件分发

`ZhoCoreBackendService` 暴露 `onSpatialPoint` 事件，供外部模块订阅：

```typescript
// 外部订阅示例
coreService.onSpatialPoint(pointMsg => {
    const event: SpatialPointEvent = {
        source: pointMsg.source as SpatialInputSource,
        point: { x: pointMsg.x, y: pointMsg.y, z: pointMsg.z },
        targetEntity: pointMsg.targetEntity,
        // ...
        timestamp: Date.now(),
    };
    orchestrator.processSpatialPoint(event);
});
```

---

### 4.3 编排器：processSpatialPoint

**文件位置**：`zho-ai/src/node/plan-mode-orchestrator.ts`

#### 4.3.1 处理流程

```
processSpatialPoint(event: SpatialPointEvent)
    │
    ├─ 1. 坐标转换
    │   convertUE5ToInternal(event.point)
    │   ├─ UE5 厘米 → 系统米 (÷ 100)
    │   └─ 比例系数与 DeviceActor.cpp 中的 Scale=100.0f 一致
    │
    ├─ 2. 目标实体解析
    │   ├─ 如果 event.targetEntity 已指定 → 直接使用
    │   └─ 否则 → resolveNearestEntity(location, entityType)
    │       ├─ 查询 ContextIndexer 获取所有同类型实体
    │       ├─ 按三维欧氏距离排序
    │       └─ 返回最近的实体 ID
    │
    ├─ 3. 构建 MissionGoal
    │   {
    │     type: 'IMMEDIATE',
    │     action: 'move',
    │     targets: [{ id: targetEntityId, type: 'robot' }],
    │     location: { x, y, z },   // 已转换为系统坐标
    │     confidence: 1.0,          // 空间输入置信度为 1
    │     params: { spatialInput: true, source: 'ring', ... }
    │   }
    │
    ├─ 4. 估算移动时间
    │   estimateMoveDuration(targetLocation, entityId)
    │   ├─ 如有 ContextIndexer → 计算实际距离 ÷ maxSpeed
    │   └─ 否则 → 默认 10000ms
    │
    └─ 5. 执行
        PlanExecutor.execute(planId, [{
            type: 'MOVE',
            targetEntity: entityId,
            params: { targetX, targetY, targetZ, source: 'spatial_point' }
        }])
        │
        └─ Zenoh publish "zho/device/{entityId}/cmd"
```

#### 4.3.2 与文本输入的路径对比

| 维度 | 文本输入 `processInput(string)` | 空间输入 `processSpatialPoint(event)` |
|---|---|---|
| 意图解析 | 三级解析链（Local → Ollama → Coze） | **跳过** — 直接构建 MissionGoal |
| 置信度 | 0.0~1.0（取决于解析质量） | **固定 1.0**（坐标是精确的） |
| 任务类型 | IMMEDIATE 或 PLANNING | **固定 IMMEDIATE** |
| 目标实体 | 从文本正则提取 | 事件指定 或 距离自动匹配 |
| 目标位置 | 从文本提取（可能模糊） | **精确 3D 坐标** |
| 审批流程 | PLANNING 类型需要审批 | 默认跳过（IMMEDIATE） |
| 延迟 | 较高（LLM 调用） | **极低**（无 LLM 参与） |

#### 4.3.3 坐标转换规则

```
UE5 世界坐标 (厘米, Z-up)
        │
        │  ÷ 100
        ▼
系统内部坐标 (米)
        │
        │  × 100 (DeviceActor.UpdateState)
        ▼
UE5 Actor 位置 (厘米)
```

转换因子 `UE5_SCALE = 100.0` 在以下位置保持一致：
- `DeviceActor.cpp:46` — `const float Scale = 100.0f;`
- `ZhoGameMode.cpp:92` — `const float Scale = 100.0f;`
- `plan-mode-orchestrator.ts` — `const UE5_SCALE = 100.0;`

---

## 5. WebSocket 消息协议

### 5.1 完整消息交互时序

```
UE5 Client                    IDE Backend                   Plan Pipeline
    │                              │                              │
    │──register──────────────────→ │                              │
    │                              │──register_ack──────────────→ │
    │                              │                              │
    │  (操作员指环打点)              │                              │
    │                              │                              │
    │──spatial_point─────────────→ │                              │
    │  {x,y,z,source,target}       │                              │
    │                              │──handleSpatialPoint()        │
    │                              │   ├─ onSpatialPoint.fire()   │
    │                              │   ├─ Zenoh广播               │
    │                              │   │                          │
    │  ←──spatial_point_ack────────│   │                          │
    │                              │   └──processSpatialPoint()──→│
    │                              │                              │
    │                              │      convertUE5ToInternal()  │
    │                              │      resolveNearestEntity()  │
    │                              │      buildMissionGoal()      │
    │                              │      PlanExecutor.execute()  │
    │                              │              │               │
    │                              │              │ Zenoh: zho/device/{id}/cmd
    │                              │              ▼               │
    │  (DeviceActor 收到新位置)     │                              │
    │  InterpToTarget → 平滑移动   │                              │
    │                              │                              │
```

### 5.2 消息类型清单

| type | 方向 | 说明 |
|---|---|---|
| `register` | UE5 → IDE | UE5 客户端注册 |
| `register_ack` | IDE → UE5 | 注册确认 |
| `spatial_point` | UE5 → IDE | 空间打点事件 |
| `spatial_point_ack` | IDE → UE5 | 打点接收确认 |
| `device_state` | IDE → UE5 | 设备状态推送（已有） |
| `device_removed` | IDE → UE5 | 设备移除（已有） |

---

## 6. 文件变更清单

### 6.1 修改文件

| 文件 | 包/模块 | 变更内容 |
|---|---|---|
| `src/common/plan-protocol.ts` | zho-ai | 新增 `SpatialPointEvent`、`SpatialInputResult`、`SpatialInputSource` 类型；`PlanTopics` 新增 `spatialPoint` |
| `src/node/plan-mode-orchestrator.ts` | zho-ai | 新增 `processSpatialPoint()`、`convertUE5ToInternal()`、`resolveNearestEntity()`、`estimateMoveDuration()`、`generateGoalId()` |
| `src/node/zho-core-backend-service.ts` | zho-core | 新增 `onSpatialPoint` 事件；`handleWebSocketMessage` 增加 `spatial_point`/`register` 处理；新增 `handleSpatialPoint()`、`handleUE5Registration()`；暴露 `getWebSocketServer()`、`getZenohClient()` |
| `Source/ZhoClient/ZhoGameMode.h` | ue5-client | 新增 `SpatialInput` 成员、`GetSpatialInput()`、`GetWebSocket()`、`OnSpatialPointPlaced()` |
| `Source/ZhoClient/ZhoGameMode.cpp` | ue5-client | `StartPlay()` 中创建并初始化 SpatialInputComponent |
| `Source/ZhoClient/ZhoDataManager.h` | ue5-client | 新增 `GetWebSocket()` 公开方法 |

### 6.2 新增文件

| 文件 | 包/模块 | 说明 |
|---|---|---|
| `Source/ZhoClient/SpatialInputComponent.h` | ue5-client | 空间输入组件头文件 |
| `Source/ZhoClient/SpatialInputComponent.cpp` | ue5-client | 空间输入组件实现 |

---

## 7. 与现有模块的依赖关系

```
┌─────────────────────────────────────────────┐
│          新增 / 修改的代码                     │
│                                             │
│  SpatialInputComponent (UE5 C++)            │
│        │                                    │
│        │ WebSocket                          │
│        ▼                                    │
│  ZhoCoreBackendService.handleSpatialPoint() │
│        │                                    │
│        │ onSpatialPoint Event               │
│        ▼                                    │
│  PlanModeOrchestrator.processSpatialPoint() │
│                                             │
└──────────────────┬──────────────────────────┘
                   │
          复用现有模块
                   │
    ┌──────────────┼──────────────────┐
    │              │                  │
    ▼              ▼                  ▼
┌─────────┐  ┌──────────┐   ┌──────────────┐
│ Context  │  │  Plan    │   │  DeviceActor │
│ Indexer  │  │ Executor │   │ InterpToTarget│
│(实体查询)│  │(Zenoh下发)│   │ (平滑移动)   │
└─────────┘  └──────────┘   └──────────────┘
                   │
                   ▼
           ┌──────────────┐
           │  ZenohClient  │
           │  WebSocket    │
           │  Server       │
           └──────────────┘
```

**复用的现有模块**：
- `ZhoWebSocketServer` — 双向通信基础设施
- `UZhoWebSocket` — UE5 WebSocket 客户端
- `ZhoDataManager` — 设备状态管理
- `DeviceActor` — 3D 场景中的设备 Actor（带 `InterpToTarget` 平滑移动）
- `PlanExecutor` — 计划执行引擎（Zenoh ActionSignal 下发）
- `ContextIndexer` — 实体上下文查询（用于自动目标匹配）
- `ZenohClient` — 消息总线
- `NodeRegistry` — 节点注册中心

---

## 8. 配置参数

### 8.1 UE5 侧 (SpatialInputComponent)

| 参数 | 类型 | 默认值 | 说明 |
|---|---|---|---|
| `InputSource` | FString | `"ring"` | 输入来源标识 |
| `TraceDistance` | float | `50000.0` | 射线检测最大距离（cm = 500m） |
| `TraceChannel` | ECollisionChannel | `ECC_Visibility` | 射线碰撞通道 |
| `TargetEntity` | FString | `""` | 指定目标设备 ID，留空则自动匹配 |
| `TargetEntityType` | FString | `"robot"` | 目标设备类型 |
| `bAutoTrace` | bool | `false` | 持续追踪模式 |
| `AutoTraceInterval` | float | `0.5` | 追踪间隔（秒） |
| `bDrawDebugPoint` | bool | `true` | 是否显示调试标记 |
| `DebugPointDuration` | float | `5.0` | 调试标记持续时间（秒） |

### 8.2 IDE 侧 (PlanModeOrchestrator)

| 参数 | 类型 | 默认值 | 说明 |
|---|---|---|---|
| `UE5_SCALE` | number | `100.0` | UE5 厘米到系统米的转换因子 |
| `DEFAULT_SPEED` | number | `1.5` | 机器狗默认速度（m/s） |
| `DEFAULT_DURATION` | number | `10000` | 默认移动时间估算（ms） |

---

## 9. 使用指南

### 9.1 蓝图集成（最简方式）

在 UE5 蓝图中绑定指环/手柄输入事件到 `TryPlacePoint()`：

```
Event InputAction (Ring Press)
    │
    └──→ Get Game Mode → Get SpatialInput
              │
              └──→ TryPlacePoint()
                      │
                      └──→ (自动发送到 IDE，机器狗开始移动)
```

### 9.2 直接坐标打点

如果指环 SDK 直接返回世界坐标（无需射线检测）：

```
Event Ring SDK Callback (FVector WorldPos)
    │
    └──→ Get Game Mode → Get SpatialInput
              │
              └──→ PlacePointAtLocation(WorldPos)
```

### 9.3 指定目标设备

```
// 在蓝图中设置目标设备
SpatialInput->TargetEntity = "dog-02";
SpatialInput->TryPlacePoint();
```

---

## 10. 错误处理

| 场景 | 处理方式 |
|---|---|
| WebSocket 未连接 | `SendPointToIDE` 打印警告日志，不发送 |
| 射线检测未命中 | `TryPlacePoint` 返回 false，不发送事件 |
| 坐标解析失败 | `handleSpatialPoint` 打印警告，不触发事件 |
| 无 ContextIndexer | `resolveNearestEntity` fallback 到 `{type}-01` |
| 无 PlanExecutor | 返回 `executed: true`，状态标记为 COMPLETED |
| Zenoh 广播失败 | catch 错误，打印警告，不影响主流程 |

---

## 11. 性能指标

| 指标 | 目标值 | 说明 |
|---|---|---|
| 打点到 IDE 收到消息 | < 10ms | WebSocket 本地通信延迟 |
| 坐标转换 + Goal 构建 | < 1ms | 纯内存计算 |
| PlanExecutor 下发 | < 5ms | Zenoh publish |
| 端到端（打点到指令下发） | < 50ms | 不含物理移动 |
| DeviceActor 开始移动 | < 100ms | 包含 WebSocket/Zenoh 传输 |
| 坐标转换精度 | < 1cm | UE5↔系统转换 |

---

## 12. 未来扩展

| 扩展方向 | 说明 | 优先级 |
|---|---|---|
| **NavMesh 导航** | UE5 机器狗使用 AI Navigation 路径规划而非直线插值 | 高 |
| **多点路径** | 支持连续打多个点形成路径（Waypoint 序列） | 中 |
| **拖拽移动** | 按住指环拖拽实时更新目标位置 | 中 |
| **区域选择** | 框选区域执行巡检/搜索任务（进入 PLANNING 路径） | 中 |
| **手势识别** | 指环特定手势触发不同动作（如画圈 = 巡逻） | 低 |
| **多设备协同** | 一次打点同时指挥多个机器狗（Formation Move） | 低 |
| **打点可视化 UI** | IDE 侧面板实时展示打点历史和设备移动轨迹 | 低 |

---

*文档版本: 1.0*
*最后更新: 2026-02-09*
*关联文档: [module3-detailed-design.md](./module3-detailed-design.md) · [architecture.md](./architecture.md)*
