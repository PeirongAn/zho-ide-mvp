# Sprint 9: 架构升级 - IIDEConnector + Central Registry

> 状态：✅ 已完成  
> 开始日期：2026-02-03  
> 完成日期：2026-02-03

---

## 🎯 Sprint 目标

建立统一的 IDE 连接器接口和中央资源注册表，为多 IDE 协调奠定基础。

---

## 📋 任务列表

### 9.1 定义 IIDEConnector 接口

- [x] 创建 `packages/zho-core/src/connector/` 目录
- [x] 定义 `IIDEConnector` 接口
- [x] 定义 `Capability` 类型
- [x] 定义 `Task` 和 `TaskResult` 类型

### 9.2 实现 BaseConnector 抽象类

- [x] 实现连接状态管理
- [x] 实现事件发射器
- [x] 实现健康检查基础逻辑

### 9.3 实现 DevEco Connector

- [x] 封装 HarmonyOS CLI 为 Connector
- [x] 实现编译任务执行
- [x] 实现设备部署任务

### 9.4 实现 UE5 Connector

- [x] 封装 Remote Control API 为 Connector
- [x] 实现场景控制任务
- [x] 实现 Pixel Streaming 连接管理

### 9.5 实现 Central Registry

- [x] 创建 `packages/zho-core/src/registry/` 目录 (已存在，更新类型)
- [x] 实现资源注册/注销
- [x] 实现资源查询
- [x] 实现资源发现（广播 + 心跳）
- [x] 实现事件通知

### 9.6 集成测试

- [ ] Connector 连接测试
- [ ] Registry 注册/查询测试
- [ ] 多 Connector 协调测试

---

## 📐 接口设计

### IIDEConnector

```typescript
interface IIDEConnector {
  // 标识
  readonly id: string;
  readonly type: ConnectorType;
  readonly name: string;
  
  // 状态
  readonly status: ConnectorStatus;
  readonly capabilities: Capability[];
  
  // 生命周期
  connect(): Promise<void>;
  disconnect(): Promise<void>;
  healthCheck(): Promise<HealthCheckResult>;
  
  // 任务执行
  canExecute(task: Task): boolean;
  execute(task: Task): Promise<TaskResult>;
  cancel(taskId: string): Promise<void>;
  
  // 事件
  onStatusChange: Event<ConnectorStatus>;
  onTaskProgress: Event<TaskProgress>;
}

type ConnectorType = 'deveco' | 'ue5' | 'coze' | 'zenoh' | 'custom';

type ConnectorStatus = 'disconnected' | 'connecting' | 'connected' | 'error';

interface Capability {
  id: string;
  name: string;
  taskTypes: string[];  // 支持的任务类型
  priority: number;     // 执行优先级
}
```

### Central Registry

```typescript
interface ICentralRegistry {
  // 资源管理
  register(resource: Resource): Promise<string>;
  unregister(resourceId: string): Promise<void>;
  update(resourceId: string, updates: Partial<Resource>): Promise<void>;
  
  // 查询
  getAll(): Resource[];
  getById(id: string): Resource | undefined;
  query(filter: ResourceFilter): Resource[];
  
  // 分类查询
  getConnectors(): IIDEConnector[];
  getDevices(): Device[];
  getServices(): Service[];
  
  // 事件
  onResourceRegistered: Event<Resource>;
  onResourceUnregistered: Event<string>;
  onResourceUpdated: Event<Resource>;
}

interface Resource {
  id: string;
  type: ResourceType;
  name: string;
  status: ResourceStatus;
  metadata: Record<string, any>;
  registeredAt: number;
  lastHeartbeat: number;
}

type ResourceType = 'connector' | 'device' | 'service' | 'model';
type ResourceStatus = 'online' | 'offline' | 'error';
```

---

## 📁 文件结构

```
packages/zho-core/src/
├── connector/
│   ├── index.ts
│   ├── types.ts              # 类型定义
│   ├── base-connector.ts     # 抽象基类
│   ├── deveco-connector.ts   # DevEco 适配器
│   ├── ue5-connector.ts      # UE5 适配器
│   └── connector-manager.ts  # 连接器管理
├── registry/
│   ├── index.ts
│   ├── types.ts              # 类型定义
│   ├── central-registry.ts   # 中央注册表
│   └── resource-discovery.ts # 资源发现
└── ...
```

---

## ✅ 验收标准

1. 所有 Connector 实现 IIDEConnector 接口
2. Central Registry 能正确管理资源生命周期
3. 资源发现机制能自动检测新节点
4. 心跳超时能正确标记资源离线
5. 单元测试覆盖率 > 80%

---

## 📊 进度

| 任务 | 状态 | 完成时间 |
|------|:----:|----------|
| 9.1 IIDEConnector 接口 | ✅ | 2026-02-03 |
| 9.2 BaseConnector | ✅ | 2026-02-03 |
| 9.3 DevEco Connector | ✅ | 2026-02-03 |
| 9.4 UE5 Connector | ✅ | 2026-02-03 |
| 9.5 Central Registry | ✅ | 2026-02-03 |
| 9.6 集成测试 | ⬜ | 待验证 |

## 📁 新增文件

```
packages/zho-core/src/
├── connector/
│   ├── index.ts              # 模块导出
│   ├── types.ts              # 类型定义
│   ├── base-connector.ts     # 抽象基类
│   ├── connector-manager.ts  # 连接器管理器
│   ├── deveco-connector.ts   # DevEco 连接器
│   ├── ue5-connector.ts      # UE5 连接器
│   └── ollama-connector.ts   # Ollama 连接器
├── registry/
│   ├── index.ts              # 模块导出 (更新)
│   ├── types.ts              # 类型定义 (新增)
│   ├── node-registry.ts      # 节点注册表 (原有)
│   └── central-registry.ts   # 中央资源注册表 (新增)
```
