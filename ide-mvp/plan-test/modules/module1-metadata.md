# 能力 1：基础描述 / 元数据管理 详细设计

> 统一管理 K3 IDE 中所有外部实体（人/机/物）的元数据注册、发现、状态维护和上下文聚合。

---

## 1. 模块概述与边界

### 1.1 职责定义

| 做什么 | 不做什么 |
|---|---|
| 管理资源注册与注销（CentralRegistry） | 不负责资源的物理连接（由能力 4 承担） |
| 维护资源静态元数据（类型/能力/标签/约束） | 不做意图解析（由能力 3 承担） |
| 实时聚合设备上下文快照（ContextIndexer） | 不做任务规划（由能力 3 承担） |
| 提供节点面板 UI（NodePanelWidget） | 不做 3D 可视化（由能力 2 承担） |
| 心跳检测与在线状态维护 | 不计算绩效指标（由能力 5 承担） |
| 按类型/状态/能力/标签等多维度查询 | 不存储历史时序数据（未来由 InfluxDB 承担） |

### 1.2 模块间依赖关系

```
                     能力 4 (Zenoh Bus)
                         ▲
                         │ 依赖: ZenohClient
                         │
              ┌──────────┴──────────┐
              │   能力 1 (元数据)    │
              └──┬──────┬──────┬───┘
                 │      │      │
           ▼     ▼      ▼
         能力2  能力3  能力5
        (查询)  (查询) (查询)
```

- **上游依赖**：能力 4 → 使用 ZenohClient 订阅设备消息
- **下游消费者**：能力 2（查询设备位姿显示）、能力 3（查询上下文生成计划）、能力 5（查询状态计算绩效）

---

## 2. 内部架构

```
┌───────────────────── 能力 1: 元数据管理 ─────────────────────┐
│                                                               │
│  ┌───────────────────────┐    ┌────────────────────────────┐ │
│  │   CentralRegistry     │    │    ContextIndexer           │ │
│  │   (静态元数据)         │    │    (动态上下文)             │ │
│  │                       │    │                            │ │
│  │ • register()          │◄───│ • handleDeviceState()      │ │
│  │ • unregister()        │    │ • handleTelemetry()        │ │
│  │ • query(filter)       │    │ • getContext(entityIds)     │ │
│  │ • heartbeat()         │    │ • getAllContexts()          │ │
│  │ • getStats()          │    │ • setStaticConstraints()   │ │
│  │                       │    │                            │ │
│  │ Resource {            │    │ EntitySnapshot {           │ │
│  │   id, type, name,     │    │   entityId, entityType,   │ │
│  │   status, metadata,   │    │   pose, battery, state,   │ │
│  │   capabilities, tags  │    │   velocity, constraints,  │ │
│  │ }                     │    │   sensorStatus            │ │
│  └───────────┬───────────┘    │ }                          │ │
│              │                └──────────────┬─────────────┘ │
│              │                               │               │
│  ┌───────────▼───────────────────────────────▼─────────────┐ │
│  │              NodeRegistry (轻量兼容层)                     │ │
│  │              NodeInfo { nodeId, nodeType, online, ... }   │ │
│  └───────────────────────┬─────────────────────────────────┘ │
│                          │                                    │
│  ┌───────────────────────▼──────────────────────────────────┐│
│  │              NodePanelWidget (前端 UI)                     ││
│  │              React + Theia ReactWidget                     ││
│  └───────────────────────────────────────────────────────────┘│
└───────────────────────────────────────────────────────────────┘
```

**子模块职责**：

| 子模块 | 类型 | 职责 |
|---|---|---|
| `CentralRegistry` | 后端 | 统一资源注册表：资源 CRUD、多维查询、心跳管理 |
| `ContextIndexer` | 后端 | 实时上下文索引：订阅 Zenoh，聚合实体动态状态 |
| `NodeRegistry` | 后端 | 轻量节点注册：兼容心跳订阅的节点在线管理 |
| `NodePanelWidget` | 前端 | 节点面板：展示在线/离线节点列表及详情 |
| `NodePanelService` | 前端 | 前端服务：通过 RPC 访问后端获取节点数据 |

---

## 3. 前端设计

### 3.1 NodePanelWidget

**文件**: `packages/zho-node-panel/src/browser/node-panel-widget.tsx`

**注册位置**: Theia 左侧边栏 (LeftPanel)

**UI 结构**:

```
┌──────────────────────────┐
│ ▎ 在线节点                │
│    3/5 个节点              │
├──────────────────────────┤
│ ● dog-A       robot      │ ◄─ 在线 (绿色)
│   └ 电量: 87%  状态: IDLE  │
│ ● uav-001     uav        │ ◄─ 在线
│   └ 电量: 62%  状态: WORK  │
│ ● ue5-001     ue5        │ ◄─ 在线
│   └ WS 连接中              │
│ ○ sensor-03   sensor     │ ◄─ 离线 (灰色)
│   └ 最后心跳: 30s 前       │
│ ○ drone-02    uav        │ ◄─ 离线
│   └ 最后心跳: 2min 前      │
└──────────────────────────┘
```

**React 组件树**:

```
NodePanelWidget (ReactWidget)
├── Header
│   ├── 标题: "在线节点"
│   └── 统计: "N/M 个节点"
└── NodeList
    └── NodeItem × N
        ├── 状态指示灯 (●/○)
        ├── 节点 ID
        ├── 节点类型标签
        └── 展开详情 (电量/位姿/心跳)
```

**数据刷新策略**:
- 后端推送：通过 `NodePanelService.onNodesChanged` 事件实时更新
- 前端轮询：每 5s 刷新心跳时间显示
- 手动刷新：用户点击刷新按钮触发 `refreshNodes()`

### 3.2 前端 Service

**文件**: `packages/zho-node-panel/src/browser/node-panel-service.ts`

```typescript
@injectable()
export class NodePanelService {
    @inject(ZhoCoreServicePath)
    protected readonly backend: ZhoCoreBackendService;

    // 节点列表变化事件
    readonly onNodesChanged: Event<NodeInfo[]>;

    /** 获取所有节点 */
    async getAllNodes(): Promise<NodeInfo[]>;

    /** 获取单个节点详情 */
    async getNode(nodeId: string): Promise<NodeInfo | undefined>;

    /** 获取在线节点数量 */
    async getOnlineCount(): Promise<number>;
}
```

### 3.3 前端交互流程

```
用户打开节点面板
    │
    ├─ NodePanelWidget.init()
    │   ├─ 订阅 onNodesChanged 事件
    │   ├─ 调用 refreshNodes() 获取初始列表
    │   └─ 启动 5s 定时刷新
    │
    ├─ 收到节点变化事件
    │   ├─ 更新 this.nodes
    │   └─ 调用 this.update() 重新渲染
    │
    ├─ 用户点击节点
    │   ├─ 高亮选中节点
    │   └─ 展开节点详情 (未来: 联动 UE5 高亮)
    │
    └─ Widget 销毁
        └─ 清除定时器
```

---

## 4. 后端设计

### 4.1 CentralRegistry (中央资源注册表)

**文件**: `packages/zho-core/src/registry/central-registry.ts`

**核心接口**:

```typescript
interface ICentralRegistry {
    // 资源管理
    register(resource: Omit<Resource, 'registeredAt' | 'lastHeartbeat' | 'updatedAt'>): Promise<string>;
    unregister(resourceId: string): Promise<void>;
    update(resourceId: string, updates: Partial<Resource>): Promise<void>;
    heartbeat(resourceId: string): Promise<void>;

    // 多维查询
    getAll(): Resource[];
    getById(id: string): Resource | undefined;
    query(filter: ResourceFilter): Resource[];
    getByType(type: ResourceType): Resource[];
    getOnline(): Resource[];

    // 分类查询
    getDevices(): Resource[];
    getServices(): Resource[];
    getConnectors(): Resource[];

    // 统计
    getStats(): RegistryStats;

    // 事件
    readonly onResourceRegistered: Event<Resource>;
    readonly onResourceUnregistered: Event<string>;
    readonly onResourceUpdated: Event<ResourceEvent>;
    readonly onResourceStatusChanged: Event<StatusChangeEvent>;
}
```

**数据模型**:

```typescript
type ResourceType = 'connector' | 'device' | 'service' | 'model' | 'scene';
type ResourceStatus = 'online' | 'offline' | 'error' | 'unknown';

interface Resource {
    id: string;
    type: ResourceType;
    name: string;
    description?: string;
    status: ResourceStatus;
    metadata: ResourceMetadata;
    registeredAt: number;
    lastHeartbeat: number;
    updatedAt: number;
    parentId?: string;
    childIds?: string[];
}

interface ResourceMetadata {
    version?: string;
    tags?: string[];
    location?: { x: number; y: number; z: number };
    capabilities?: string[];
    [key: string]: any;
}

interface ResourceFilter {
    type?: ResourceType | ResourceType[];
    status?: ResourceStatus | ResourceStatus[];
    tags?: string[];           // AND 匹配
    anyTags?: string[];        // OR 匹配
    capabilities?: string[];   // AND 匹配
    namePattern?: string;      // 正则模糊匹配
    parentId?: string;
    predicate?: (resource: Resource) => boolean;
}
```

**设计要点**:
- 支持父子资源关系（`parentId` / `childIds`），注销父资源时递归注销子资源
- 资源重复注册时自动变为 update 操作
- 心跳恢复时自动将 offline → online，触发 statusChanged 事件

### 4.2 ContextIndexer (上下文索引器)

**文件**: `packages/zho-core/src/context/context-indexer.ts`

```typescript
@injectable()
export class ContextIndexer {
    @inject(ZenohClient) @optional()
    protected zenohClient?: ZenohClient;

    // 快照缓存
    protected snapshots: Map<string, EntitySnapshot>;

    /** 启动：订阅 Zenoh 设备状态/遥测 */
    async start(): Promise<void>;

    /** 查询指定实体上下文 */
    getContext(entityIds: string[]): EntitySnapshot[];

    /** 获取所有实体上下文 */
    getAllContexts(): EntitySnapshot[];

    /** 按类型查询 */
    getContextsByType(entityType: string): EntitySnapshot[];

    /** 手动更新快照（供外部模块调用） */
    updateSnapshot(entityId: string, partial: Partial<EntitySnapshot>): void;

    /** 设置静态约束 */
    setStaticConstraints(entityId: string, constraints: EntityConstraints): void;

    // 事件
    readonly onContextUpdate: Event<ContextUpdateEvent>;
}
```

**EntitySnapshot 数据模型**:

```typescript
interface EntitySnapshot {
    entityId: string;
    entityType: string;
    pose: EntityPose;          // { x, y, z, yaw }
    battery: number;           // 0.0 ~ 1.0
    state: EntityState;        // 'IDLE' | 'WORKING' | 'ERROR' | 'CHARGING'
    velocity?: EntityVelocity; // { linearX, linearY, angularZ }
    capabilities: string[];
    constraints: EntityConstraints;
    sensorStatus: Map<string, 'OK' | 'WARN' | 'FAIL'>;
    lastUpdated: number;
}

interface EntityConstraints {
    maxSpeed: number;
    maxPayload: number;
    maxRange: number;
    maxClimb: number;
}
```

**Zenoh 订阅映射**:

| Zenoh Topic | 处理方法 | 更新字段 |
|---|---|---|
| `zho/device/*/state` | `handleDeviceState()` | pose, battery, state, capabilities |
| `zho/device/*/telemetry` | `handleTelemetry()` | pose, velocity, battery, sensorStatus |

**约束计算**:

```
综合约束 = computeDynamicConstraints(静态约束, 电量)

静态约束优先级:
  1. 为该实体配置的专有约束 → staticConstraints.get(entityId)
  2. 按类型的默认约束 → DEFAULT_ENTITY_CONSTRAINTS[entityType]
  3. 全局默认 → DEFAULT_ENTITY_CONSTRAINTS.default

动态调整:
  maxRange *= battery     // 续航随电量线性衰减
  maxSpeed *= min(1.0, battery * 1.5)  // 低电量限速
```

### 4.3 NodeRegistry (节点注册中心)

**文件**: `packages/zho-core/src/registry/node-registry.ts`

```typescript
export class NodeRegistry {
    /** 注册节点 */
    register(node: Omit<NodeInfo, 'online' | 'lastHeartbeat'>): NodeInfo;

    /** 更新心跳 */
    updateHeartbeat(nodeId: string): boolean;

    /** 获取所有节点 */
    getAllNodes(filter?: { online?: boolean; nodeType?: string }): NodeInfo[];

    /** 获取节点 */
    getNode(nodeId: string): NodeInfo | undefined;

    // 事件
    readonly onNodeRegistered: Event<NodeEvent>;
    readonly onNodeOffline: Event<NodeEvent>;
    readonly onNodeOnline: Event<NodeEvent>;
    readonly onHeartbeat: Event<NodeEvent>;
}
```

**心跳检测**:
- 默认超时: 10s（`heartbeatTimeout`）
- 检查频率: 每 3s 一次
- 超时行为: 标记 `online = false`，触发 `onNodeOffline` 事件
- 重新上线: 收到心跳或重新注册时，触发 `onNodeOnline` 事件

---

## 5. 算法块设计

### 5.1 快照过期清理

```
每 10s 执行:
    for each snapshot in snapshots:
        if (now - snapshot.lastUpdated > 30s) AND (snapshot.state != 'ERROR'):
            snapshot.state = 'ERROR'
            fire onContextUpdate({ changeType: 'state' })
```

### 5.2 Zenoh Key Expression 解析

```
输入: "zho/device/uav-001/state"
    ├─ split('/') → ["zho", "device", "uav-001", "state"]
    ├─ 校验: parts[0]=="zho" AND parts[1]=="device" AND parts.length>=4
    └─ 输出: entityId = parts[2] = "uav-001"
```

### 5.3 状态映射

```
输入状态字符串 → EntityState 枚举:
    "WORKING" | "RUNNING" | "BUSY" → WORKING
    "ERROR" | "FAULT"              → ERROR
    "CHARGING"                     → CHARGING
    其他                            → IDLE
```

---

## 6. 数据结构

### 6.1 完整数据模型关系

```
CentralRegistry                    ContextIndexer
┌────────────┐                    ┌──────────────────┐
│  Resource   │ ── 1:1 ──────►   │  EntitySnapshot   │
│             │ (同 entityId)     │                  │
│ id          │                   │ entityId         │
│ type        │◄── 类型映射 ──── │ entityType       │
│ name        │                   │ pose             │
│ status      │◄── 状态同步 ──── │ state            │
│ metadata    │                   │ battery          │
│   .tags     │                   │ velocity         │
│   .caps     │ ── 约束注入 ──►  │ constraints      │
│   .location │                   │ sensorStatus     │
│ lastHB      │                   │ lastUpdated      │
└────────────┘                    └──────────────────┘
        │                                 │
        │ 兼容映射                         │ 实时更新
        ▼                                 ▼
┌────────────┐              ┌──────────────────────┐
│  NodeInfo   │              │  ContextUpdateEvent  │
│ nodeId      │              │  entityId            │
│ nodeType    │              │  snapshot            │
│ online      │              │  changeType          │
│ lastHB      │              └──────────────────────┘
└────────────┘
```

### 6.2 Protobuf 消息定义

本模块使用的 Protobuf 消息（`proto/schema.proto`）：

| 消息 | 用途 |
|---|---|
| `Heartbeat` | 节点心跳 |
| `NodeStatus` | 节点状态上报 |
| `RegisterRequest` / `RegisterResponse` | 节点注册交互 |
| `EntityContext` | 实体上下文快照（包含 Pose/Velocity/Constraints） |
| `NodeListRequest` / `NodeListResponse` | 批量节点查询 |

---

## 7. 接口契约

### 7.1 对外暴露接口

| 接口 | 消费模块 | 说明 |
|---|---|---|
| `CentralRegistry.query(filter)` | 能力 3 | Plan Mode 查询可用设备 |
| `CentralRegistry.getDevices()` | 能力 2 | UE5 面板获取设备列表 |
| `CentralRegistry.getStats()` | 能力 5 | 绩效面板统计在线率 |
| `CentralRegistry.onResourceStatusChanged` | 能力 2/3 | 设备上下线时联动更新 |
| `ContextIndexer.getContext(entityIds)` | 能力 3 | Plan Mode 获取实体上下文 |
| `ContextIndexer.getAllContexts()` | 能力 5 | 绩效面板获取全量状态 |
| `ContextIndexer.onContextUpdate` | 能力 2/3/5 | 实时上下文变化通知 |
| `NodeRegistry.getAllNodes()` | 前端面板 | 节点列表 |
| `NodeRegistry.onNodeRegistered` | 能力 4 | 新节点→WS广播 |
| `NodeRegistry.onNodeOffline` | 能力 4 | 节点离线→WS广播 |

### 7.2 依赖的上游接口

| 上游模块 | 接口 | 说明 |
|---|---|---|
| 能力 4 (ZenohClient) | `subscribe('zho/device/*/state')` | 订阅设备状态 |
| 能力 4 (ZenohClient) | `subscribe('zho/device/*/telemetry')` | 订阅遥测数据 |
| 能力 4 (ZenohClient) | `subscribe('zho/heartbeat/**')` | 订阅心跳 |
| 能力 4 (ZenohClient) | `subscribe('zho/register/**')` | 订阅注册请求 |

### 7.3 Theia RPC 接口

```typescript
/** 前后端 RPC 接口定义 */
export const ZhoCoreServicePath = '/services/zho-core';

export interface ZhoCoreService {
    getNodes(): Promise<NodeInfo[]>;
    getNode(nodeId: string): Promise<NodeInfo | undefined>;
    getOnlineNodeCount(): Promise<number>;
    getStatus(): Promise<ServiceStatus>;
}
```

---

## 8. 数据流转

### 8.1 设备注册与心跳流

```mermaid
sequenceDiagram
    participant Robot as 机器人
    participant Zenoh as Zenoh_Router
    participant CoreBackend as ZhoCoreBackend
    participant NodeReg as NodeRegistry
    participant CentralReg as CentralRegistry
    participant WS as WebSocket_Server
    participant Frontend as 节点面板

    Robot->>Zenoh: Pub zho/register/dog-A
    Zenoh->>CoreBackend: Sub callback
    CoreBackend->>NodeReg: register({nodeId:"dog-A", nodeType:"robot"})
    NodeReg->>NodeReg: fire onNodeRegistered
    CoreBackend->>WS: broadcast({type:"node_registered"})
    WS->>Frontend: 推送节点变化
    Frontend->>Frontend: 更新列表

    loop 每 5s
        Robot->>Zenoh: Pub zho/heartbeat/dog-A
        Zenoh->>CoreBackend: Sub callback
        CoreBackend->>NodeReg: updateHeartbeat("dog-A")
    end

    Note over NodeReg: 10s 无心跳
    NodeReg->>NodeReg: checkTimeouts → online=false
    NodeReg->>NodeReg: fire onNodeOffline
    CoreBackend->>WS: broadcast({type:"node_offline"})
    WS->>Frontend: 推送节点离线
```

### 8.2 实时上下文聚合流

```mermaid
sequenceDiagram
    participant Robot as 机器人
    participant Zenoh as Zenoh_Router
    participant CI as ContextIndexer
    participant PlanMode as 能力3

    Robot->>Zenoh: Pub zho/device/dog-A/state {pose, battery, state}
    Zenoh->>CI: handleDeviceState()
    CI->>CI: extractEntityId("zho/device/dog-A/state") → "dog-A"
    CI->>CI: computeConstraints(static + dynamic)
    CI->>CI: updateSnapshot("dog-A", ...)
    CI->>CI: fire onContextUpdate
    CI-->>PlanMode: 订阅 onContextUpdate 获取实时状态

    Robot->>Zenoh: Pub zho/device/dog-A/telemetry {velocity, sensors}
    Zenoh->>CI: handleTelemetry()
    CI->>CI: 合并到现有快照
    CI->>CI: fire onContextUpdate
```

---

## 9. 数据同步机制（P1-3 补充）

### 9.1 CentralRegistry ↔ ContextIndexer 同步策略

CentralRegistry 管理**静态元数据**（ID、类型、能力边界），ContextIndexer 管理**动态运行时数据**（位姿、电量、状态）。两者需要协调同步以提供完整的实体视图。

```
┌─────────────────────┐     ┌─────────────────────┐
│   CentralRegistry   │     │   ContextIndexer     │
│                     │     │                      │
│  静态元数据:         │     │  动态运行时数据:       │
│  - ID, Type, Tags   │     │  - Pose, Battery     │
│  - Capabilities     │     │  - State, Velocity   │
│  - Constraints      │     │  - Sensors           │
│  - Status (online)  │     │  - lastUpdated       │
│                     │     │                      │
│  数据源:            │     │  数据源:              │
│  - zho/register/**  │     │  - zho/device/*/state│
│  - 手动配置         │     │  - zho/device/*/tele │
└────────┬────────────┘     └──────────┬───────────┘
         │                             │
         │  ① 注册时同步               │
         │  ② 周期性静态约束刷新        │
         │  ③ 状态变更事件通知          │
         └──────────┬──────────────────┘
                    │
                    ▼
         ┌─────────────────┐
         │  统一查询接口    │
         │  getFullEntity() │
         └─────────────────┘
```

### 9.2 同步触发时机

| 触发时机 | 方向 | 操作 | 延迟要求 |
|---|---|---|---|
| **设备首次注册** | Registry → Indexer | Indexer 创建空快照，填入静态约束 | ≤ 100ms |
| **心跳超时/恢复** | Registry → Indexer | Indexer 标记快照为 stale/active | ≤ 3s |
| **状态消息到达** | Indexer → Registry | 更新 Registry 的 `status` 字段 | ≤ 50ms |
| **静态约束刷新** | Registry → Indexer | 定时拉取最新能力边界 | 60s 周期 |
| **设备注销** | Registry → Indexer | Indexer 清除快照 | ≤ 100ms |

### 9.3 同步实现

```typescript
// packages/zho-core/src/context/sync-coordinator.ts

@injectable()
export class SyncCoordinator {
    @inject(CentralRegistry) private registry: CentralRegistry;
    @inject(ContextIndexer) private indexer: ContextIndexer;

    /** 初始化同步监听 */
    async init(): Promise<void> {
        // ① 注册事件 → 通知 Indexer
        this.registry.onResourceRegistered((resource) => {
            this.indexer.initSnapshot(resource.id, {
                entityType: resource.type,
                constraints: this.extractConstraints(resource),
            });
        });

        // ② Indexer 状态变更 → 回写 Registry
        this.indexer.onContextUpdate((snapshot) => {
            this.registry.updateStatus(snapshot.entityId, {
                online: snapshot.lastUpdated > Date.now() - 10000,
                state: snapshot.state,
            });
        });

        // ③ 注销事件 → 清理 Indexer
        this.registry.onResourceUnregistered((resourceId) => {
            this.indexer.removeSnapshot(resourceId);
        });
    }

    /** 统一查询：合并静态 + 动态数据 */
    getFullEntity(entityId: string): FullEntityView | undefined {
        const staticData = this.registry.getResource(entityId);
        const dynamicData = this.indexer.getEntityContext(entityId);
        if (!staticData) return undefined;
        return {
            ...staticData,
            ...dynamicData,
            dataFreshness: dynamicData
                ? Date.now() - dynamicData.lastUpdated
                : Infinity,
        };
    }
}
```

### 9.4 一致性保证

| 场景 | 问题 | 解决方案 |
|---|---|---|
| **注册消息先于状态消息** | Indexer 收到 state 但无对应 Registry 记录 | Indexer 缓存 orphan 消息，延迟 5s 重试匹配 |
| **Registry 已注销但 Indexer 仍收到 state** | 过期快照残留 | Indexer 检查 Registry.has(id)，不存在则丢弃 |
| **并发更新** | Registry 和 Indexer 同时修改 status | 以 Zenoh 消息时间戳为准（Last-Write-Wins） |
| **网络分区恢复** | Zenoh 短暂断连后大量消息涌入 | 消息队列 + 批量处理，限流 100msg/s |
| **快照过期** | 设备长时间无状态更新 | TTL 机制（默认 30s），过期标记 `stale` |

### 9.5 冲突解决策略

```typescript
/**
 * Last-Write-Wins 冲突解决
 * 当 Registry 和 Indexer 对同一字段有不同值时，
 * 以时间戳更新的为准
 */
function resolveConflict<T>(
    registryValue: { value: T; updatedAt: number },
    indexerValue: { value: T; updatedAt: number }
): T {
    return registryValue.updatedAt > indexerValue.updatedAt
        ? registryValue.value
        : indexerValue.value;
}

/**
 * 分层权威源
 * - 静态属性（type, capabilities, tags）：Registry 为权威源
 * - 动态属性（pose, battery, state）：Indexer 为权威源
 * - 派生属性（online, constraints）：由 SyncCoordinator 计算
 */
```

---

## 10. 配置与扩展点

### 10.1 配置项

| 配置 | 默认值 | 说明 |
|---|---|---|
| `contextIndexer.snapshotTTL` | `30000` (ms) | 快照过期时间 |
| `contextIndexer.constraintRefreshInterval` | `60000` (ms) | 静态约束刷新间隔 |
| `nodeRegistry.heartbeatTimeout` | `10000` (ms) | 心跳超时判定 |
| `nodeRegistry.checkInterval` | `3000` (ms) | 心跳检查频率 |
| `centralRegistry.heartbeatTimeout` | `30000` (ms) | 资源心跳超时 |
| `centralRegistry.checkInterval` | `10000` (ms) | 资源心跳检查频率 |

### 10.2 扩展点

#### 新增资源类型

修改 `ResourceType` 联合类型：

```typescript
// 当前支持:
type ResourceType = 'connector' | 'device' | 'service' | 'model' | 'scene';

// 扩展示例: 增加 'human' 类型以支持操作员元数据
type ResourceType = 'connector' | 'device' | 'service' | 'model' | 'scene' | 'human';
```

#### 新增上下文数据源

在 ContextIndexer 中添加新的 Zenoh 订阅：

```typescript
// 示例：订阅环境传感器数据
await this.zenohClient.subscribe('zho/env/sensors/*', (data, keyexpr) => {
    this.handleEnvironmentSensor(data, keyexpr);
});
```

#### 自定义查询过滤器

`ResourceFilter.predicate` 支持任意自定义过滤逻辑：

```typescript
const highBatteryDevices = registry.query({
    type: 'device',
    status: 'online',
    predicate: (r) => {
        const ctx = contextIndexer.getEntityContext(r.id);
        return ctx ? ctx.battery > 0.5 : false;
    }
});
```

---

*文档版本: 1.0*
*所属: K3 自研 IDE 详细设计*
*关联: [system-overview-design.md](../system-overview-design.md) 第 3.1 节*
