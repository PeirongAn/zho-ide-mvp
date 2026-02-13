# 能力 4：Zenoh Bus — IDE 通信骨干 详细设计

> K3 自研 IDE 的统一通信总线，同时承担 IDE 内部互联与外部实体（人/机/物）接入两个角色。

---

## 1. 模块概述与边界

### 1.1 职责定义

| 做什么 | 不做什么 |
|---|---|
| 管理 Zenoh 连接生命周期（connect / reconnect / disconnect） | 不解析消息的业务语义（由消费模块负责） |
| 提供 Pub/Sub/Query 原语 | 不做消息持久化（未来由 InfluxDB 承担） |
| 管理 WebSocket 服务器（供 UE5 等外部进程接入） | 不处理 UE5 场景逻辑（由能力 2 负责） |
| WebSocket ↔ Zenoh 消息桥接 | 不做任务调度/规划（由能力 3 负责） |
| Protobuf 编解码辅助 | 不定义业务数据结构（由各模块在 common/ 中定义） |
| 定义 Topic 命名规范 | 不强制消费者的订阅逻辑 |
| 外部连接器注册与管理（UE5/Ollama/Coze） | 不实现连接器的业务逻辑 |

### 1.2 模块间依赖关系

```
能力 4 (Zenoh Bus) — 被所有模块依赖
    ▲          ▲          ▲          ▲
    │          │          │          │
  能力 1     能力 2     能力 3     能力 5
  (元数据)   (UE5)    (Plan Mode) (绩效)
```

- **被依赖方**：能力 1/2/3/5 全部通过 Zenoh Bus 进行数据交换
- **无上游依赖**：本模块不依赖其他能力模块

---

## 2. 内部架构

```
┌─────────────────────── 能力 4: Zenoh Bus ───────────────────────┐
│                                                                  │
│  ┌─────────────────┐  ┌──────────────────┐  ┌────────────────┐ │
│  │  ZenohClient    │  │ ZhoWebSocket     │  │ ProtoHelper    │ │
│  │                 │  │ Server           │  │                │ │
│  │ • connect()     │  │ • start()        │  │ • encode()     │ │
│  │ • publish()     │  │ • sendToClient() │  │ • decode()     │ │
│  │ • subscribe()   │  │ • broadcast()    │  │ • getType()    │ │
│  │ • query()       │  │ • onMessage      │  │                │ │
│  │ • disconnect()  │  │ • onConnected    │  │                │ │
│  └────────┬────────┘  └────────┬─────────┘  └───────┬────────┘ │
│           │                    │                     │          │
│  ┌────────▼────────────────────▼─────────────────────▼────────┐ │
│  │              ZhoCoreBackendService (编排层)                  │ │
│  │                                                             │ │
│  │  • 初始化所有子组件                                           │ │
│  │  • WebSocket 消息 → Zenoh Topic 路由                        │ │
│  │  • Zenoh 事件 → WebSocket 广播                               │ │
│  │  • 节点注册 / 心跳 / 空间打点事件分发                          │ │
│  └─────────────────────────┬───────────────────────────────────┘ │
│                            │                                     │
│  ┌─────────────────────────▼───────────────────────────────────┐ │
│  │              ConnectorManager (连接器管理)                    │ │
│  │                                                             │ │
│  │  ┌──────────────┐ ┌──────────────┐ ┌──────────────────────┐│ │
│  │  │UE5Connector  │ │OllamaConnect.│ │ 可扩展 Connector...   ││ │
│  │  │(REST+WS)     │ │(HTTP)        │ │                      ││ │
│  │  └──────────────┘ └──────────────┘ └──────────────────────┘│ │
│  └─────────────────────────────────────────────────────────────┘ │
└──────────────────────────────────────────────────────────────────┘
```

**子模块职责**：

| 子模块 | 类型 | 职责 |
|---|---|---|
| `ZenohClient` | 后端 | Zenoh 协议封装（Pub/Sub/Query），连接管理 |
| `ZhoWebSocketServer` | 后端 | WebSocket 服务器，管理外部客户端连接 |
| `ProtoHelper` | 后端 | Protobuf schema 加载、编解码辅助 |
| `ZhoCoreBackendService` | 后端 | 编排层，组合上述子模块，处理消息路由 |
| `ConnectorManager` | 后端 | 外部系统连接器注册与管理 |

---

## 3. 前端设计

**能力 4 是纯后端基础设施模块，没有独立的前端面板。**

其他模块的前端通过 Theia RPC (JSON-RPC over WebSocket) 调用后端 Service 间接使用 Zenoh 能力：

```typescript
// 前端通过 Theia RPC 接口访问后端 Zenoh 能力（示例）
@injectable()
export class ZhoCoreService {
    @inject(ZhoCoreBackendServicePath)
    protected readonly backend: ZhoCoreBackendService;

    async getNodes(): Promise<NodeInfo[]> {
        return this.backend.getNodes();
    }

    async getStatus(): Promise<ServiceStatus> {
        return this.backend.getStatus();
    }
}
```

---

## 4. 后端设计

### 4.1 ZenohClient

**文件**: `packages/zho-core/src/zenoh/client.ts`

```typescript
export class ZenohClient {
    private session: any;
    private _isConnected: boolean;
    private subscribers: Map<string, any>;

    /** 连接到 Zenoh router */
    async connect(url: string = "ws://localhost:10000"): Promise<void>;

    /** 发布消息（支持 Uint8Array 和 string） */
    async publish(topic: string, data: Uint8Array | string): Promise<void>;

    /** 订阅主题（支持通配符 **） */
    async subscribe(
        topic: string,
        callback: (data: Uint8Array, keyexpr: string) => void
    ): Promise<any>;

    /** 查询数据（Get 操作） */
    async query(selector: string): Promise<Uint8Array[]>;

    /** 断开连接，取消所有订阅 */
    async disconnect(): Promise<void>;

    /** 检查连接状态 */
    isConnected(): boolean;
}
```

**设计要点**：
- 使用动态 import 加载 `@eclipse-zenoh/zenoh-ts`，绕过 Webpack 静态分析
- URL 格式自动转换：`ws://` → `ws/`（Zenoh SDK 要求）
- 订阅回调中自动处理 payload 类型差异（Uint8Array / ArrayBuffer / string）

### 4.2 ZhoWebSocketServer

**文件**: `packages/zho-core/src/websocket/server.ts`

```typescript
export interface WsMessage {
    type: string;
    data: any;
    timestamp?: number;
}

export interface ClientInfo {
    id: string;
    ws: WebSocket;
    connectedAt: number;
    lastActivity: number;
    metadata?: Record<string, any>;
}

export class ZhoWebSocketServer {
    /** 启动服务器 */
    start(port: number = 8081): void;

    /** 发送 JSON 消息给指定客户端 */
    sendToClient(clientId: string, message: WsMessage): boolean;

    /** 发送二进制数据给指定客户端 */
    sendBinaryToClient(clientId: string, data: Uint8Array): boolean;

    /** 广播 JSON 消息给所有客户端 */
    broadcast(message: WsMessage): number;

    /** 广播二进制数据给所有客户端 */
    broadcastBinary(data: Uint8Array): number;

    /** 获取所有客户端信息 */
    getClients(): ClientInfo[];

    // Theia 事件
    readonly onClientConnected: Event<ClientInfo>;
    readonly onClientDisconnected: Event<ClientInfo>;
    readonly onMessage: Event<{ client: ClientInfo; message: WsMessage }>;
    readonly onError: Event<Error>;
}
```

**设计要点**：
- 使用 Theia `Emitter<T>` / `Event<T>` 模式暴露事件
- 支持 JSON 和二进制（Protobuf）两种消息格式
- 自动分配客户端 ID（`client-N`），支持 metadata 关联

### 4.3 ProtoHelper

**文件**: `packages/zho-core/src/proto/proto-helper.ts`

```typescript
export class ProtoHelper {
    /** 加载 proto/schema.proto */
    async load(): Promise<void>;

    /** 获取 Protobuf 消息类型 */
    getType(typeName: string): protobuf.Type;

    /** 编码消息（含 verify） */
    encode(typeName: string, message: any): Uint8Array;

    /** 解码消息（含类型转换） */
    decode(typeName: string, buffer: Uint8Array): any;

    /** 创建消息对象 */
    create(typeName: string, payload: any): any;
}

/** 获取单例 */
export async function getProtoHelper(): Promise<ProtoHelper>;

/** 消息类型常量 */
export const MessageTypes = {
    HEARTBEAT: 'zho.Heartbeat',
    NODE_STATUS: 'zho.NodeStatus',
    MISSION_GOAL: 'zho.MissionGoal',
    ENTITY_CONTEXT: 'zho.EntityContext',
    PROPOSED_PLAN: 'zho.ProposedPlan',
    PLAN_DECISION: 'zho.PlanDecision',
    ACTION_SIGNAL: 'zho.ActionSignal',
    FEEDBACK_REPORT: 'zho.FeedbackReport',
    // ...
} as const;
```

### 4.4 ZhoCoreBackendService（编排层）

**文件**: `packages/zho-core/src/node/zho-core-backend-service.ts`

```typescript
@injectable()
export class ZhoCoreBackendService implements BackendApplicationContribution {
    private zenohClient: ZenohClient;
    private nodeRegistry: NodeRegistry;
    private wsServer: ZhoWebSocketServer;

    // 对外暴露的事件
    readonly onSpatialPoint: Event<SpatialPointMessage>;

    /** 应用启动时初始化全部子组件 */
    async onStart(): Promise<void>;

    /** 获取所有已注册节点 */
    async getNodes(): Promise<NodeInfo[]>;

    /** 获取服务运行状态 */
    getStatus(): ServiceStatus;

    /** 获取 WebSocket 服务器实例（供能力 2 使用） */
    getWebSocketServer(): ZhoWebSocketServer;

    /** 获取 Zenoh 客户端实例（供能力 1/3/5 使用） */
    getZenohClient(): ZenohClient;
}
```

**初始化顺序**：
1. 启动 NodeRegistry（节点注册中心）
2. 启动 WebSocket 服务器（端口 8081）
3. 连接 Zenoh Router（`ws://localhost:10000`，失败不阻塞）
4. 设置 Zenoh 订阅（心跳、注册、日志）
5. 设置事件处理器（节点事件→WS广播，WS消息→路由分发）

**WebSocket 消息路由表**：

| 消息类型 | 来源 | 处理逻辑 |
|---|---|---|
| `get_nodes` | 任何客户端 | 返回节点列表 |
| `ping` | 任何客户端 | 返回 pong + 时间戳 |
| `register` | UE5 客户端 | 注册到 NodeRegistry，关联 WS metadata |
| `spatial_point` | UE5 客户端 | 解析坐标 → fire onSpatialPoint → Zenoh 广播 |
| `binary` | 任何客户端 | 尝试 Protobuf 解码 |

---

## 5. 算法块设计

本模块无复杂算法。关键技术点：

### 5.1 消息格式自动检测

```
收到消息
    │
    ├─ 尝试 JSON.parse()
    │    ├─ 成功 → JSON 消息，提取 type 字段路由
    │    └─ 失败 → 二进制消息
    │              ├─ 检查 Protobuf magic byte
    │              └─ 调用 ProtoHelper.decode()
    │
    └─ 路由到对应 handler
```

### 5.2 Zenoh 重连策略

```
连接失败
    │
    ├─ 第 1 次: 等待 1s 重试
    ├─ 第 2 次: 等待 2s 重试
    ├─ 第 3 次: 等待 4s 重试
    ├─ ...
    └─ 最大间隔: 30s（指数退避，上限 30s）
```

---

## 6. 数据结构

### 6.1 Protobuf 消息目录

完整 schema 定义在 `proto/schema.proto`，按实体来源分类：

| 分类 | 消息 | 用途 |
|---|---|---|
| **人的元数据** | `MissionGoal` | 人的文本/语音意图（经 IntentResolver 解析后） |
| **人的元数据** | *SpatialPointEvent (JSON)* | 人的空间打点坐标 |
| **机的元数据** | `EntityContext` | 机器人位姿、电量、状态 |
| **机的元数据** | `FeedbackReport` | 机器人执行反馈 |
| **基础设施** | `Heartbeat` | 心跳 |
| **基础设施** | `NodeStatus` | 节点状态 |
| **基础设施** | `RegisterRequest/Response` | 节点注册 |
| **基础设施** | `LogMessage` | 日志 |
| **IDE 内部** | `ProposedPlan` | 待审批计划 |
| **IDE 内部** | `PlanDecision` | 审批决策 |
| **IDE 内部** | `ActionSignal` | 执行指令 |
| **IDE 内部** | `ReplanRequest` | 重规划请求 |
| **IDE 内部** | *DashboardSpec (JSON)* | 动态仪表板配置（能力 5） |

### 6.2 WebSocket 消息格式

```typescript
/** WebSocket JSON 消息 */
interface WsMessage {
    type: string;         // 消息类型标识
    data: any;            // 消息体
    timestamp?: number;   // 时间戳（自动填充）
}

/** 空间打点消息（从 UE5 接收） */
interface SpatialPointMessage {
    source: string;       // "ring" | "controller" | "mouse"
    x: number;
    y: number;
    z: number;
    targetEntity?: string;
    targetEntityType?: string;
    hitActor?: string;
    hitNormalX?: number;
    hitNormalY?: number;
    hitNormalZ?: number;
}

/** WebSocket 客户端信息 */
interface ClientInfo {
    id: string;
    ws: WebSocket;
    connectedAt: number;
    lastActivity: number;
    metadata?: Record<string, any>;  // 关联的 nodeId, nodeType 等
}
```

---

## 7. 接口契约

### 7.1 对外暴露接口（供其他模块调用）

| 接口 | 消费模块 | 说明 |
|---|---|---|
| `getZenohClient(): ZenohClient` | 能力 1/3/5 | 获取 Zenoh 客户端，用于 Pub/Sub |
| `getWebSocketServer(): ZhoWebSocketServer` | 能力 2 | 获取 WS 服务器，用于与 UE5 通信 |
| `getNodes(): NodeInfo[]` | 能力 1 | 获取所有注册节点 |
| `getStatus(): ServiceStatus` | 全部 | 获取通信骨干运行状态 |
| `onSpatialPoint: Event<SpatialPointMessage>` | 能力 3 | 空间打点事件订阅 |

### 7.2 依赖的外部接口

| 外部系统 | 协议 | 端口 | 说明 |
|---|---|---|---|
| Zenoh Router (zenohd) | WebSocket | 10000 | Zenoh 数据路由 |
| UE5 ZhoClient | WebSocket | 8081 | UE5 进程接入 |
| 外部机器人/传感器 | Zenoh | 10000 | 通过 Zenoh Router 透传 |

### 7.3 Zenoh Topic 命名规范

```
zho/                                    # 顶级命名空间
├── human/{operatorId}/                 # ── 人的元数据 ──
│   ├── intent                          #   文本/语音意图
│   ├── spatial/point                   #   空间打点坐标
│   └── gesture                         #   手势输入（预留）
│
├── device/{deviceId}/                  # ── 机的元数据 ──
│   ├── state                           #   设备状态（位姿/电量）
│   ├── telemetry                       #   遥测数据
│   ├── cmd                             #   IDE→机: 执行指令
│   └── feedback                        #   机→IDE: 执行反馈
│
├── env/                                # ── 物的元数据 ──
│   ├── map                             #   静态地图
│   ├── obstacles                       #   动态障碍物
│   └── constraints                     #   运行约束
│
├── plan/{planId}/                      # ── IDE 内部: Plan Mode ──
│   ├── proposed                        #   待审批计划
│   ├── decision                        #   审批决策
│   ├── execution                       #   执行状态
│   ├── shadow                          #   影子推演请求/结果
│   └── replan                          #   重规划请求
│
├── context/{entityId}/                 # ── IDE 内部: 上下文 ──
│   └── snapshot                        #   实体上下文快照
│
├── dashboard/                          # ── IDE 内部: 绩效 ──
│   └── config                          #   动态仪表板配置
│
├── meta/                               # ── IDE 内部: 元数据 ──
│   ├── capability/{entityId}           #   能力本体
│   └── env/{envId}                     #   环境元数据
│
├── input/                              # ── 快捷通道 ──
│   └── spatial/point                   #   空间打点（兼容旧路径）
│
├── heartbeat/{nodeId}                  # ── 基础设施 ──
├── register/{nodeId}                   #
└── log/{nodeId}                        #
```

**命名规则**：
- 第一层 `zho/` 为全局命名空间
- 第二层按**实体来源**分类：`human/` `device/` `env/` 或按**功能域**分类：`plan/` `context/` `dashboard/`
- 使用 `{id}` 占位符支持多实例
- 通配符订阅：`zho/device/+/state` 订阅所有设备状态，`zho/**` 订阅全部

---

## 8. 数据流转

### 8.1 外部实体接入流

```mermaid
sequenceDiagram
    participant Human as 操作员
    participant Robot as 机器人
    participant Env as 环境传感器
    participant ZenohRouter as Zenoh_Router
    participant CoreService as ZhoCoreBackend
    participant PlanMode as 能力3_PlanMode
    participant UE5 as 能力2_UE5

    Note over Human,Env: 人/机/物 通过 Zenoh + Protobuf 发布元数据

    Human->>ZenohRouter: Pub zho/human/op-001/intent
    Robot->>ZenohRouter: Pub zho/device/dog-A/state
    Env->>ZenohRouter: Pub zho/env/obstacles

    ZenohRouter->>CoreService: Sub zho/human/**/intent
    ZenohRouter->>CoreService: Sub zho/device/**/state
    ZenohRouter->>CoreService: Sub zho/heartbeat/**

    CoreService->>PlanMode: 转发人的意图元数据
    CoreService->>UE5: 转发设备状态更新
```

### 8.2 WebSocket-Zenoh 桥接流

```mermaid
sequenceDiagram
    participant UE5Client as UE5_C++
    participant WSServer as WebSocket_Server
    participant CoreService as ZhoCoreBackend
    participant ZenohClient as Zenoh_Client
    participant Subscriber as IDE内部订阅者

    UE5Client->>WSServer: WS connect (port 8081)
    WSServer->>CoreService: onClientConnected
    CoreService->>WSServer: sendToClient(welcome)

    UE5Client->>WSServer: {"type":"register","data":{nodeId:"ue5-001"}}
    WSServer->>CoreService: onMessage → handleUE5Registration
    CoreService->>CoreService: NodeRegistry.register()

    UE5Client->>WSServer: {"type":"spatial_point","data":{x,y,z}}
    WSServer->>CoreService: onMessage → handleSpatialPoint
    CoreService->>CoreService: fire onSpatialPoint
    CoreService->>ZenohClient: publish("zho/input/spatial/point")
    ZenohClient->>Subscriber: 订阅者收到空间打点
```

---

## 9. 配置与扩展点

### 9.1 配置项

| 配置 | 默认值 | 说明 |
|---|---|---|
| `zenoh.url` | `ws://localhost:10000` | Zenoh Router 地址 |
| `websocket.port` | `8081` | WebSocket 服务器端口 |
| `zenoh.reconnect.maxInterval` | `30000` (ms) | 最大重连间隔 |
| `zenoh.reconnect.enabled` | `true` | 是否启用自动重连 |
| `heartbeat.interval` | `10000` (ms) | 心跳检测间隔 |
| `heartbeat.timeout` | `30000` (ms) | 心跳超时判定 |

### 9.2 扩展点

#### Connector 注册机制

新增外部系统连接器只需实现 `IConnector` 接口并注册：

```typescript
interface IConnector {
    readonly id: string;
    readonly type: string;
    connect(): Promise<void>;
    disconnect(): Promise<void>;
    isConnected(): boolean;
    getStatus(): ConnectorStatus;
}

// 注册示例
connectorManager.register(new UE5Connector());
connectorManager.register(new OllamaConnector());
connectorManager.register(new ROS2BridgeConnector()); // 未来扩展
```

#### WebSocket 消息处理器扩展

新增 WebSocket 消息类型只需在 `handleWebSocketMessage` 的 switch 中增加 case，或使用注册模式：

```typescript
// 未来可改为注册式
interface WsMessageHandler {
    type: string;
    handle(clientId: string, data: any): Promise<void>;
}
```

#### Topic 订阅扩展

其他模块可通过 `getZenohClient()` 自行订阅感兴趣的 Topic，无需修改能力 4 代码：

```typescript
const zenoh = coreBacked.getZenohClient();
await zenoh.subscribe('zho/device/+/state', (data, key) => {
    // 自行处理
});
```

---

*文档版本: 1.0*
*所属: K3 自研 IDE 详细设计*
*关联: [system-overview-design.md](../system-overview-design.md) 第 3.4 节*
