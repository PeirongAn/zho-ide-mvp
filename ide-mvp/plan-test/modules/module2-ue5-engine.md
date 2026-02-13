# 能力 2：UE5 推演引擎 / 数字孪生面板 详细设计

> 基于 Unreal Engine 5 提供 3D 场景渲染、影子推演、设备可视化与空间输入能力。

---

## 1. 模块概述与边界

### 1.1 职责定义

| 做什么 | 不做什么 |
|---|---|
| UE5 Pixel Streaming 嵌入 IDE（iframe） | 不运行 UE5 进程本身（UE5 作为 IDE 子进程独立运行） |
| UE5 Remote Control API 封装（REST） | 不做意图解析（由能力 3 承担） |
| 场景控制（天气/时间/Actor 管理） | 不做元数据持久化（由能力 1 承担） |
| 影子推演可视化（接收 Plan Mode 指令显示模拟路径） | 不做计划生成（由能力 3 承担） |
| 空间输入采集（UE5 → WebSocket → IDE） | 不做绩效计算（由能力 5 承担） |
| DeviceActor 移动指令下发 | 不管理 Zenoh 连接（由能力 4 承担） |

### 1.2 模块间依赖关系

```
              能力 4 (Zenoh Bus)
              ▲ WebSocket 服务器
              │
       ┌──────┴──────┐
       │ 能力 2 (UE5) │
       └──┬──────┬───┘
          │      │
    查询设备  空间打点 + 影子推演
    位姿渲染  指令下发
          │      │
        能力1  能力3
```

- **上游依赖**：能力 4 → WebSocket 服务器（UE5 连接）
- **上游依赖**：能力 1 → 查询设备列表/位姿
- **下游消费者**：能力 3 → 接收空间打点事件 + 触发影子推演
- **UE5 子进程**：通过 Remote Control API (HTTP) + WebSocket 双通道通信

---

## 2. 内部架构

```
┌────────────────────── 能力 2: UE5 推演引擎 ──────────────────────┐
│                                                                    │
│  ┌──────────────────────── 前端 (Browser) ──────────────────────┐ │
│  │                                                               │ │
│  │  ┌─────────────────────┐  ┌──────────────────────────────┐  │ │
│  │  │ UEViewportWidget    │  │ UERemoteControl              │  │ │
│  │  │ (ReactWidget)       │  │ (HTTP REST Client)           │  │ │
│  │  │                     │  │                              │  │ │
│  │  │ • Pixel Streaming   │  │ • getPresets()               │  │ │
│  │  │   iframe            │  │ • callFunction()             │  │ │
│  │  │ • 连接/断开控制     │  │ • setActorProperty()         │  │ │
│  │  │ • 场景控制按钮      │  │ • callActorMethod()          │  │ │
│  │  └─────────────────────┘  └──────────────────────────────┘  │ │
│  │                                                               │ │
│  │  ┌──────────────────────────────────────────────────────────┐│ │
│  │  │ UESceneController (高级场景控制)                          ││ │
│  │  │                                                          ││ │
│  │  │ • spawnActor()  • moveActor()  • destroyActor()         ││ │
│  │  │ • setWeather()  • setTimeOfDay() • focusActor()         ││ │
│  │  │ • getDeviceActors()                                      ││ │
│  │  └──────────────────────────────────────────────────────────┘│ │
│  └───────────────────────────────────────────────────────────────┘ │
│                                                                    │
│  ┌──────────────────────── 后端/UE5 进程 ───────────────────────┐ │
│  │                                                               │ │
│  │  ┌──────────────────┐  ┌────────────────────────────────┐   │ │
│  │  │ Pixel Streaming  │  │ Remote Control Plugin          │   │ │
│  │  │ Server           │  │ (UE5 内置)                      │   │ │
│  │  │ :8080            │  │ :30010                          │   │ │
│  │  └──────────────────┘  └────────────────────────────────┘   │ │
│  │                                                               │ │
│  │  ┌──────────────────────────────────────────────────────┐   │ │
│  │  │ UE5 C++ 模块                                         │   │ │
│  │  │                                                      │   │ │
│  │  │ • DeviceActor           — 设备 Actor 基类             │   │ │
│  │  │ • USpatialInputComponent — 空间输入组件                │   │ │
│  │  │ • UZhoWebSocket         — WebSocket 客户端组件        │   │ │
│  │  │ • ZhoGameMode           — 初始化与注册逻辑            │   │ │
│  │  └──────────────────────────────────────────────────────┘   │ │
│  └───────────────────────────────────────────────────────────────┘ │
└────────────────────────────────────────────────────────────────────┘
```

**子模块职责**：

| 子模块 | 类型 | 运行环境 | 职责 |
|---|---|---|---|
| `UEViewportWidget` | 前端 | Browser (Theia) | Pixel Streaming 嵌入、连接管理、场景控制 UI |
| `UERemoteControl` | 前端 | Browser (Theia) | UE5 Remote Control HTTP REST API 封装 |
| `UESceneController` | 前端 | Browser (Theia) | 高级场景控制（Spawn/Move/Destroy Actor） |
| `DeviceActor` | UE5 C++ | UE5 进程 | 设备 Actor 基类，支持 InterpTo 平滑移动 |
| `USpatialInputComponent` | UE5 C++ | UE5 进程 | 射线检测 + 空间打点采集 |
| `UZhoWebSocket` | UE5 C++ | UE5 进程 | WebSocket 客户端，连接 IDE 后端 |

---

## 3. 前端设计

### 3.1 UEViewportWidget

**文件**: `packages/zho-ue-panel/src/browser/ue-viewport-widget.tsx`

**注册位置**: Theia 主编辑区 (MainArea) 或右侧面板

**UI 结构**:

```
┌───────────────────────────────────────────────────┐
│ ┌────────────────────────────────────────────────┐│
│ │ [连接/断开]                     ● 已连接       ││ ← 工具栏
│ └────────────────────────────────────────────────┘│
│ ┌────────────────────────────────────────────────┐│
│ │                                                ││
│ │          UE5 Pixel Streaming                   ││ ← iframe 嵌入
│ │          (实时 3D 渲染)                         ││
│ │                                                ││
│ │     支持鼠标/键盘/指环交互                      ││
│ │                                                ││
│ └────────────────────────────────────────────────┘│
│ ┌────────────────────────────────────────────────┐│
│ │ 场景控制                                        ││ ← 控制面板
│ │ [☀️ 晴天] [🌧️ 下雨] [🌅 早晨] [🌆 傍晚] [🌙 夜晚]││
│ └────────────────────────────────────────────────┘│
└───────────────────────────────────────────────────┘
```

**React 组件树**:

```
UEViewportWidget (ReactWidget)
├── Toolbar
│   ├── ConnectButton / DisconnectButton
│   └── StatusIndicator (●/○ + 文字)
├── StreamContainer
│   ├── [connected] → <iframe src={pixelStreamingUrl} />
│   └── [disconnected] → Placeholder (图标 + 说明 + 提示)
└── ControlPanel (仅 connected 时显示)
    └── SceneActionButtons × N
```

**连接状态机**:

```
disconnected ──(handleConnect)──→ connecting ──(成功)──→ connected
     ▲                                         │
     │                                     (失败)
     │                                         ▼
     └────────(handleDisconnect)───── error
```

### 3.2 UERemoteControl

**文件**: `packages/zho-ue-panel/src/browser/ue-remote-control.ts`

```typescript
@injectable()
export class UERemoteControl {
    protected baseUrl: string = 'http://localhost:30010';
    protected timeout: number = 5000;

    /** 获取所有 Preset */
    async getPresets(): Promise<string[]>;

    /** 调用 Preset 中的函数 */
    async callFunction(preset: string, functionName: string, params?: object): Promise<unknown>;

    /** 设置 Actor 属性 */
    async setActorProperty(actorPath: string, property: string, value: unknown): Promise<void>;

    /** 获取 Actor 属性 */
    async getActorProperty(actorPath: string, property: string): Promise<unknown>;

    /** 调用 Actor 方法 */
    async callActorMethod(actorPath: string, method: string, params?: object): Promise<unknown>;

    /** 检查连接状态 */
    async checkConnection(): Promise<boolean>;
}
```

**Remote Control API 端点映射**:

| IDE 方法 | HTTP 方法 | UE5 端点 |
|---|---|---|
| `getPresets()` | GET | `/remote/presets` |
| `callFunction()` | PUT | `/remote/preset/{name}/function/{func}` |
| `setActorProperty()` | PUT | `/remote/object/property` |
| `getActorProperty()` | PUT | `/remote/object/property` (READ_ACCESS) |
| `callActorMethod()` | PUT | `/remote/object/call` |

### 3.3 UESceneController

**文件**: `packages/zho-ue-panel/src/browser/ue-remote-control.ts`

```typescript
@injectable()
export class UESceneController {
    /** 创建 Actor */
    async spawnActor(className: string, location: Vector3, rotation?: Rotator): Promise<string>;

    /** 移动 Actor（通过 Preset 函数） */
    async moveActor(actorId: string, location: Vector3): Promise<void>;

    /** 旋转 Actor */
    async rotateActor(actorId: string, rotation: Rotator): Promise<void>;

    /** 删除 Actor */
    async destroyActor(actorId: string): Promise<void>;

    /** 聚焦摄像机到 Actor */
    async focusActor(actorId: string): Promise<void>;

    /** 设置天气 */
    async setWeather(weather: 'sunny' | 'cloudy' | 'rainy' | 'snowy'): Promise<void>;

    /** 设置时间 */
    async setTimeOfDay(hour: number): Promise<void>;

    /** 获取所有设备 Actor */
    async getDeviceActors(): Promise<string[]>;
}
```

---

## 4. 后端设计（UE5 C++ 模块）

### 4.1 DeviceActor

**文件**: `Source/ZhoGame/Public/DeviceActor.h`

```cpp
UCLASS()
class ADeviceActor : public AActor {
    GENERATED_BODY()

public:
    /** 设备 ID（对应 Zenoh entity_id） */
    UPROPERTY(EditAnywhere, BlueprintReadWrite)
    FString DeviceId;

    /** 设备类型 */
    UPROPERTY(EditAnywhere, BlueprintReadWrite)
    FString DeviceType;

    /** 设置目标位置（InterpTo 平滑移动） */
    UFUNCTION(BlueprintCallable)
    void SetTargetLocation(FVector Target);

    /** 设置移动速度 */
    UPROPERTY(EditAnywhere, BlueprintReadWrite)
    float MoveSpeed = 200.0f;

protected:
    FVector TargetLocation;
    bool bMoving = false;

    virtual void Tick(float DeltaTime) override;
};
```

**移动算法**:

```
每帧 Tick:
    if bMoving:
        CurrentPos = FMath::VInterpTo(CurrentPos, TargetLocation, DeltaTime, MoveSpeed)
        if Distance(CurrentPos, TargetLocation) < 1.0:
            bMoving = false
            OnMovementComplete.Broadcast()  // 触发完成事件
```

### 4.2 USpatialInputComponent

**文件**: `Source/ZhoGame/Public/SpatialInputComponent.h`

```cpp
UCLASS(ClassGroup=(ZHO), meta=(BlueprintSpawnableComponent))
class USpatialInputComponent : public UActorComponent {
    GENERATED_BODY()

public:
    /** 尝试通过射线检测放置打点 */
    UFUNCTION(BlueprintCallable)
    bool TryPlacePoint();

    /** 直接放置到指定位置 */
    UFUNCTION(BlueprintCallable)
    void PlacePointAtLocation(FVector Location);

    /** 打点完成事件 */
    DECLARE_DYNAMIC_MULTICAST_DELEGATE_OneParam(
        FOnSpatialPointPlaced, FVector, Location);
    
    UPROPERTY(BlueprintAssignable)
    FOnSpatialPointPlaced OnSpatialPointPlaced;

protected:
    /** 射线检测配置 */
    UPROPERTY(EditAnywhere)
    float TraceDistance = 100000.0f;

    UPROPERTY(EditAnywhere)
    TEnumAsByte<ECollisionChannel> TraceChannel = ECC_Visibility;
};
```

**射线检测流程**:

```
TryPlacePoint():
    StartLocation = 指环/控制器位置（或摄像机位置）
    Direction = 指环/控制器朝向
    
    LineTrace(StartLocation, StartLocation + Direction * TraceDistance)
    
    if Hit:
        HitLocation = HitResult.ImpactPoint
        HitActor = HitResult.GetActor()
        HitNormal = HitResult.ImpactNormal
        
        PlacePointAtLocation(HitLocation)
        OnSpatialPointPlaced.Broadcast(HitLocation)
        
        // 通过 WebSocket 发送到 IDE
        UZhoWebSocket::SendJson("spatial_point", {
            x: HitLocation.X,
            y: HitLocation.Y,
            z: HitLocation.Z,
            source: "ring",
            hitActor: HitActor->GetName(),
            hitNormalX: HitNormal.X,
            hitNormalY: HitNormal.Y,
            hitNormalZ: HitNormal.Z
        })
```

### 4.3 UZhoWebSocket

**文件**: `Source/ZhoGame/Public/ZhoWebSocket.h`

```cpp
UCLASS()
class UZhoWebSocket : public UActorComponent {
    GENERATED_BODY()

public:
    /** 连接到 IDE WebSocket 服务器 */
    UFUNCTION(BlueprintCallable)
    void Connect(const FString& Url = TEXT("ws://localhost:8081"));

    /** 发送 JSON 消息 */
    UFUNCTION(BlueprintCallable)
    void SendJson(const FString& Type, const TMap<FString, FString>& Data);

    /** 消息接收事件 */
    DECLARE_DYNAMIC_MULTICAST_DELEGATE_TwoParams(
        FOnMessageReceived, const FString&, Type, const FString&, Data);
    
    UPROPERTY(BlueprintAssignable)
    FOnMessageReceived OnMessageReceived;

protected:
    TSharedPtr<IWebSocket> WebSocket;
    bool bAutoReconnect = true;
    float ReconnectInterval = 3.0f;
};
```

---

## 5. 影子推演 API 接口定义

### 5.0 ShadowSimService 完整接口

影子推演是 Plan Mode 生成计划后、提交审批前的关键验证步骤。IDE 后端通过 UE5 Remote Control API 调用 UE5 进行路径模拟。

#### 5.0.1 TypeScript 接口

**文件**: `packages/zho-ai/src/node/planner/shadow-proposer.ts`

```typescript
export interface ShadowSimRequest {
    /** 计划 ID */
    planId: string;
    /** 原子动作序列 */
    steps: AtomicAction[];
    /** 仿真速度倍率 (1.0 = 实时, 10.0 = 10 倍速) */
    simSpeed: number;
    /** 是否创建可视化影子 Actor（半透明） */
    visualize: boolean;
    /** 碰撞检测精度 */
    collisionPrecision: 'fast' | 'accurate';
}

export interface ShadowSimResponse {
    /** 仿真是否通过 */
    passed: boolean;
    /** 碰撞次数 */
    collisions: number;
    /** 碰撞详情 */
    collisionDetails: CollisionDetail[];
    /** 告警信息 */
    warnings: string[];
    /** 估算路径点序列 (IDE 坐标系, 米) */
    estimatedPath: GeoPoint[];
    /** 仿真耗时 (ms) */
    simDurationMs: number;
    /** 每步仿真结果 */
    stepResults: StepSimResult[];
}

export interface CollisionDetail {
    /** 碰撞发生在第几步 */
    stepSeq: number;
    /** 碰撞位置 */
    location: GeoPoint;
    /** 碰撞对象 */
    hitActor: string;
    /** 碰撞严重程度 */
    severity: 'minor' | 'major' | 'blocking';
}

export interface StepSimResult {
    stepSeq: number;
    /** 该步是否可行 */
    feasible: boolean;
    /** 实际路径长度 (m) */
    actualDistance: number;
    /** 预估耗时 (ms) */
    estimatedTime: number;
    /** 最大坡度 (度) */
    maxSlope: number;
}
```

#### 5.0.2 UE5 端实现 (Remote Control Preset)

UE5 侧通过 Blueprint Preset 暴露以下函数：

```cpp
// ZhoShadowSimPreset (Blueprint)

/** 启动影子推演 */
UFUNCTION(BlueprintCallable, meta=(RemoteControlPreset="ZhoPreset"))
FShadowSimResult RunShadowSim(
    const FString& PlanId,
    const TArray<FAtomicActionData>& Steps,
    float SimSpeed,
    bool bVisualize
);

/** 单步路径可行性检测 (NavMesh + 碰撞) */
UFUNCTION(BlueprintCallable, meta=(RemoteControlPreset="ZhoPreset"))
FStepFeasibility CheckStepFeasibility(
    FVector Start,
    FVector End,
    float AgentRadius,
    float AgentHeight
);

/** 清理影子推演产生的临时 Actor */
UFUNCTION(BlueprintCallable, meta=(RemoteControlPreset="ZhoPreset"))
void CleanupShadowSim(const FString& PlanId);
```

#### 5.0.3 请求-响应协议 (HTTP)

**发起推演**:
```http
PUT http://localhost:30010/remote/preset/ZhoPreset/function/RunShadowSim
Content-Type: application/json

{
    "Parameters": {
        "PlanId": "plan-xxx",
        "Steps": [
            {"Seq": 0, "Type": "MOVE", "TargetX": 1020.0, "TargetY": -510.0, "TargetZ": 0.0, "Entity": "dog-A"},
            {"Seq": 1, "Type": "SCAN", "Entity": "dog-A", "Duration": 5000}
        ],
        "SimSpeed": 10.0,
        "bVisualize": true
    }
}
```

**响应**:
```json
{
    "ReturnValue": {
        "Passed": true,
        "Collisions": 0,
        "CollisionDetails": [],
        "Warnings": ["Step 0: 坡度 12° 接近机器狗极限 15°"],
        "EstimatedPath": [
            {"X": 0, "Y": 0, "Z": 0},
            {"X": 500, "Y": -200, "Z": 0},
            {"X": 1020, "Y": -510, "Z": 0}
        ],
        "SimDurationMs": 1200,
        "StepResults": [
            {"StepSeq": 0, "Feasible": true, "ActualDistance": 11.4, "EstimatedTime": 7600, "MaxSlope": 12.0},
            {"StepSeq": 1, "Feasible": true, "ActualDistance": 0, "EstimatedTime": 5000, "MaxSlope": 0}
        ]
    }
}
```

#### 5.0.4 推演失败处理

| 失败类型 | 处理策略 |
|---|---|
| UE5 Remote Control 不可用 | 跳过推演，`ShadowSimResult.passed = true`（乐观策略），添加 warning |
| 碰撞检测到 blocking 级别碰撞 | `passed = false`，ConstraintSolver 标记 CRITICAL |
| NavMesh 无法寻路 | `StepSimResult.feasible = false`，尝试简化路径 |
| 推演超时 (>10s) | 终止推演，返回已完成步骤的部分结果 |

---

## 6. 算法块设计

### 6.1 UE5 ↔ IDE 坐标转换

```
UE5 坐标系: 左手坐标系 (X=前, Y=右, Z=上), 单位=cm
IDE 坐标系: 右手坐标系 (X=前, Y=左, Z=上), 单位=m

UE5 → IDE:
    ide.x = ue5.X / 100.0
    ide.y = -ue5.Y / 100.0   // Y 轴取反
    ide.z = ue5.Z / 100.0

IDE → UE5:
    ue5.X = ide.x * 100.0
    ue5.Y = -ide.y * 100.0   // Y 轴取反
    ue5.Z = ide.z * 100.0
```

### 6.2 影子推演可视化

```
接收到 ProposedPlan:
    for each step in plan.steps:
        if step.type == "MOVE":
            target = convertIDEToUE5(step.params.target)
            
            // 创建路径可视化
            SpawnPathMarker(target, step.seq)
            
            // 绘制路径线
            if previousStep:
                DrawDebugLine(prev.target, target, FColor::Blue)
    
    // 高亮目标位置
    SpawnTargetIndicator(plan.finalTarget)
```

### 6.3 分层延迟预算与精度保障（P1-4 补充）

#### 6.3.1 端到端延迟链路分析

从操作员空间打点到 UE5 中设备开始移动的完整延迟链路：

```
┌─────────────────────────────────────────────────────────────────────┐
│ UE5 射线检测 → WebSocket传输 → IDE Zenoh发布 → Plan处理 → UE5执行   │
│                                                                      │
│  T1: ~5ms      T2: ~2ms       T3: ~3ms       T4: ~1100ms  T5: ~5ms │
│  (UE5 Tick)    (本地WS)      (本地Zenoh)     (LLM推理)   (UE5执行) │
│                                                                      │
│  总延迟 (直达路径，无 LLM):  ~15ms                                   │
│  总延迟 (完整规划路径):      ~1115ms                                 │
└─────────────────────────────────────────────────────────────────────┘
```

#### 6.3.2 分层延迟预算

| 路径类型 | 场景 | 延迟预算 | 备注 |
|---|---|---|---|
| **快速直达路径** | 空间打点 → MOVE 指令（无规划） | ≤ 50ms | 跳过 Coze/LLM，仅 WS+Zenoh |
| **标准规划路径** | 自然语言 → 完整规划 → 执行 | ≤ 3000ms | 包含 LLM 推理 + 审批延迟另计 |
| **影子推演路径** | 规划 → UE5 碰撞检测 → 可视化 | ≤ 5000ms | 10 倍速仿真 |
| **状态同步路径** | 设备实际移动 → UE5 Actor 更新 | ≤ 100ms | 实时位姿同步 |

#### 6.3.3 坐标精度分级策略

| 精度等级 | 精度 (m) | 适用场景 | 实现方式 |
|---|---|---|---|
| **L1 高精度** | ±0.01m | 精密操作（抓取、对接） | UE5 Double Precision + 物理仿真 |
| **L2 标准精度** | ±0.1m | 导航/巡检 | UE5 标准浮点 + NavMesh |
| **L3 粗略精度** | ±1.0m | 区域指示（"去3号仓库"） | 区域中心点 + 边界 |

```typescript
// packages/zho-ue-panel/src/common/coordinate-precision.ts
export function selectPrecisionLevel(action: AtomicAction): PrecisionLevel {
    switch (action.type) {
        case 'PICK': case 'DROP': case 'DOCK':
            return PrecisionLevel.L1;
        case 'MOVE': case 'SCAN':
            return PrecisionLevel.L2;
        case 'PATROL': case 'GOTO_AREA':
            return PrecisionLevel.L3;
        default:
            return PrecisionLevel.L2;
    }
}
```

#### 6.3.4 网络延迟补偿算法

当 WebSocket 传输延迟超出预算时的补偿策略：

```typescript
export class LatencyCompensator {
    private readonly RTT_SAMPLES = 10;
    private rttHistory: number[] = [];

    /** 记录往返延迟 */
    recordRTT(rttMs: number): void {
        this.rttHistory.push(rttMs);
        if (this.rttHistory.length > this.RTT_SAMPLES) this.rttHistory.shift();
    }

    /** 当前平均 RTT */
    get avgRTT(): number {
        return this.rttHistory.reduce((a, b) => a + b, 0) / this.rttHistory.length;
    }

    /** 坐标预测补偿: 基于速度向量外推 */
    compensatePosition(current: GeoPoint, velocity: Vector3, rttMs: number): GeoPoint {
        const dtSec = rttMs / 1000;
        return {
            x: current.x + velocity.x * dtSec,
            y: current.y + velocity.y * dtSec,
            z: current.z + velocity.z * dtSec,
        };
    }

    /** 降级决策: 当延迟过高时降低刷新率 */
    shouldThrottle(): boolean {
        return this.avgRTT > 100; // RTT > 100ms → 降级为 10Hz
    }
}
```

#### 6.3.5 精度与延迟冲突解决矩阵

| 冲突场景 | 冲突原因 | 解决策略 |
|---|---|---|
| L1 精度 + 高延迟 | 物理仿真需 60Hz 同步 | 降级为 L2，或暂停实时同步改批量更新 |
| 快速路径 + 拥堵 WS | 多设备同时打点 | 消息队列 + 优先级（快速路径优先） |
| 影子推演 + UE5 卡顿 | 复杂场景 GPU 负载高 | 降低推演精度 (`collisionPrecision: 'fast'`) |
| 实时同步 + Zenoh 抖动 | 网络不稳定 | 位姿插值 + 外推补偿 |

---

## 7. 数据结构

### 7.1 核心数据类型

```typescript
/** UE5 连接配置 */
interface UEConnectionConfig {
    streamUrl: string;           // 默认 "http://localhost:8080"
    remoteControlUrl: string;    // 默认 "http://localhost:30010"
}

/** 3D 向量 */
interface Vector3 {
    x: number;
    y: number;
    z: number;
}

/** 旋转 */
interface Rotator {
    pitch: number;
    yaw: number;
    roll: number;
}

/** UE5 Actor 信息 */
interface UEActorInfo {
    id: string;
    name: string;
    className: string;
    location: Vector3;
    rotation: Rotator;
}
```

### 7.2 WebSocket 消息格式（UE5 ↔ IDE）

| 方向 | type | data 结构 | 说明 |
|---|---|---|---|
| IDE → UE5 | `welcome` | `{clientId, serverTime}` | 连接确认 |
| UE5 → IDE | `register` | `{nodeId, nodeType, capabilities}` | UE5 注册 |
| IDE → UE5 | `register_ack` | `{nodeId, status}` | 注册确认 |
| UE5 → IDE | `spatial_point` | `{x,y,z,source,hitActor,...}` | 空间打点 |
| IDE → UE5 | `spatial_point_ack` | `{received, timestamp}` | 打点确认 |
| UE5 → IDE | `ping` | `{timestamp}` | 心跳 |
| IDE → UE5 | `pong` | `{timestamp}` | 心跳回复 |
| IDE → UE5 | `node_registered` | `NodeInfo` | 新节点通知 |
| IDE → UE5 | `node_offline` | `NodeInfo` | 节点离线通知 |
| IDE → UE5 | `node_list` | `NodeInfo[]` | 全量节点列表 |

---

## 8. 接口契约

### 8.1 对外暴露接口

| 接口 | 消费模块 | 说明 |
|---|---|---|
| `ShadowSimService.runShadowSim()` | 能力 3 | 影子推演完整接口 |
| `ShadowSimService.checkStepFeasibility()` | 能力 3 | 单步可行性检测 |
| `UESceneController.moveActor()` | 能力 3 | Plan 执行时移动设备 Actor |
| `UESceneController.spawnActor()` | 能力 3 | 影子推演创建临时 Actor |
| `UESceneController.focusActor()` | 能力 1 | 节点面板点击联动 |
| `UESceneController.setWeather/TimeOfDay()` | 前端 UI | 场景控制 |
| `SpatialPointMessage` (事件) | 能力 3 | 空间打点坐标（经能力 4 转发） |

### 8.2 依赖的上游接口

| 上游 | 接口 | 说明 |
|---|---|---|
| 能力 4 (WebSocket) | `ZhoWebSocketServer.onMessage` | 接收 UE5 消息 |
| 能力 4 (WebSocket) | `ZhoWebSocketServer.sendToClient()` | 向 UE5 发送指令 |
| 能力 1 (Registry) | `CentralRegistry.getDevices()` | 获取设备列表以同步 Actor |
| UE5 进程 | Pixel Streaming (HTTP :8080) | 视频流 |
| UE5 进程 | Remote Control API (HTTP :30010) | REST 控制 |
| UE5 进程 | WebSocket (:8081) | 双向消息 |

### 8.3 UE5 Theia 命令

```typescript
const UEPanelCommands = {
    TOGGLE:       { id: 'zho.ue.toggle',     label: 'Toggle UE5 Viewport' },
    CONNECT:      { id: 'zho.ue.connect',    label: 'Connect to UE5' },
    DISCONNECT:   { id: 'zho.ue.disconnect', label: 'Disconnect from UE5' },
    FOCUS_ACTOR:  { id: 'zho.ue.focusActor', label: 'Focus Actor in UE5' },
};
```

---

## 9. 数据流转

### 9.1 Pixel Streaming 连接流

```mermaid
sequenceDiagram
    participant User as 操作员
    participant Widget as UEViewportWidget
    participant PS as Pixel_Streaming_Server
    participant RC as Remote_Control_API

    User->>Widget: 点击 "连接"
    Widget->>Widget: status = 'connecting'
    Widget->>PS: HEAD http://localhost:8080
    PS-->>Widget: 200 OK (or opaque response)
    Widget->>Widget: status = 'connected'
    Widget->>Widget: render <iframe src="http://localhost:8080" />
    
    opt Remote Control 可用
        Widget->>RC: GET /remote/presets
        RC-->>Widget: ["ZhoPreset"]
    end
```

### 8.2 空间打点完整流

```mermaid
sequenceDiagram
    participant Ring as 指环/手柄
    participant UE5 as UE5_C++
    participant SIC as USpatialInput
    participant WS_C as UZhoWebSocket
    participant WS_S as IDE_WebSocket
    participant Core as ZhoCoreBackend
    participant Plan as PlanModeOrchestrator
    participant Zenoh as Zenoh_Bus

    Ring->>UE5: 按键触发
    UE5->>SIC: TryPlacePoint()
    SIC->>SIC: LineTrace → HitResult
    SIC->>SIC: OnSpatialPointPlaced.Broadcast()
    SIC->>WS_C: SendJson("spatial_point", {x,y,z,...})
    WS_C->>WS_S: WebSocket 消息
    WS_S->>Core: onMessage → handleSpatialPoint()
    Core->>Core: 解析 SpatialPointMessage
    Core->>Plan: fire onSpatialPoint
    Core->>Zenoh: publish("zho/input/spatial/point")
    Core->>WS_C: spatial_point_ack
    Plan->>Plan: processSpatialPoint()
    Plan->>Plan: 坐标转换 + 目标匹配
    Plan->>Plan: 生成 ActionSignal
```

### 8.3 影子推演流

```mermaid
sequenceDiagram
    participant Plan as 能力3_PlanMode
    participant SC as UESceneController
    participant RC as RemoteControl_API
    participant UE5 as UE5_场景

    Plan->>Plan: 生成 ProposedPlan
    Plan->>SC: spawnActor("GhostDog", path[0])
    SC->>RC: PUT /remote/preset/ZhoPreset/function/SpawnActor
    RC->>UE5: 创建影子 Actor（半透明）
    
    loop 每个路径点
        Plan->>SC: moveActor("ghost-dog", path[i])
        SC->>RC: PUT /remote/preset/ZhoPreset/function/MoveActor
        RC->>UE5: InterpTo 移动影子 Actor
    end

    Note over Plan,UE5: 影子推演完成，等待审批

    Plan->>SC: destroyActor("ghost-dog")
    SC->>RC: PUT /remote/preset/ZhoPreset/function/DestroyActor
    RC->>UE5: 删除影子 Actor
```

---

## 9. 配置与扩展点

### 9.1 配置项

| 配置 | 默认值 | 说明 |
|---|---|---|
| `ue5.streamUrl` | `http://localhost:8080` | Pixel Streaming 地址 |
| `ue5.remoteControlUrl` | `http://localhost:30010` | Remote Control API 地址 |
| `ue5.webSocketPort` | `8081` | IDE WebSocket 端口（共用能力 4） |
| `ue5.remoteControl.timeout` | `5000` (ms) | API 请求超时 |
| `ue5.deviceActor.moveSpeed` | `200.0` (cm/s) | 设备默认移动速度 |
| `ue5.spatialInput.traceDistance` | `100000.0` (cm) | 射线检测最大距离 |

### 9.2 扩展点

#### 新增 UE5 Preset 函数

在 UE5 端创建 Blueprint Preset，自动暴露为 Remote Control API：

```cpp
// 在 ZhoGameMode 或 Level Blueprint 中添加
UFUNCTION(BlueprintCallable, meta=(RemoteControlPreset="ZhoPreset"))
void MyCustomAction(const FString& Param);
```

IDE 端直接调用：

```typescript
await remoteControl.callFunction('ZhoPreset', 'MyCustomAction', { Param: 'value' });
```

#### 新增空间输入源

修改 `USpatialInputComponent` 的 `TryPlacePoint()` 以支持新输入设备：

```cpp
// 支持不同输入源
bool USpatialInputComponent::TryPlacePoint(EInputSource Source) {
    FVector Start, Direction;
    switch (Source) {
        case EInputSource::Ring:    GetRingRay(Start, Direction); break;
        case EInputSource::VRHand:  GetVRHandRay(Start, Direction); break;
        case EInputSource::Mouse:   GetMouseRay(Start, Direction); break;
        case EInputSource::Gaze:    GetGazeRay(Start, Direction); break;
    }
    // ... 射线检测
}
```

#### 新增 Actor 类型

继承 `ADeviceActor` 创建新设备类型：

```cpp
UCLASS()
class AUAVActor : public ADeviceActor {
    GENERATED_BODY()

    UPROPERTY()
    float MaxAltitude = 1000.0f;

    virtual void SetTargetLocation(FVector Target) override {
        Target.Z = FMath::Min(Target.Z, MaxAltitude);
        Super::SetTargetLocation(Target);
    }
};
```

---

*文档版本: 1.0*
*所属: K3 自研 IDE 详细设计*
*关联: [system-overview-design.md](../system-overview-design.md) 第 3.2 节*
*关联: [spatial-input-detailed-design.md](../spatial-input-detailed-design.md)*
