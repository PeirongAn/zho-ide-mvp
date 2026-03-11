# Plan 01: 基础设施 — Schema Registry + Capability Registry + Event Bus

> 优先级: P0 | 预估工期: 3-4 天 | 无外部依赖

## 目标

建立三个横切模块，为后续所有业务模块提供统一的实体管理、能力查询和事件分发能力。

## 与当前系统的关系

| 新模块 | 当前系统中的对应 | 集成策略 |
|--------|----------------|---------|
| Schema Registry | EntitySnapshot + ContextIndexer (隐式 schema) | 新建独立模块，ContextIndexer 注册实体时同步写入 Registry |
| Capability Registry | capability-serializer.ts 中硬编码的能力列表 | 新建独立模块，从 proto 定义和实体注册中自动填充 |
| Event Bus | WebSocket broadcast + Emitter (分散) | 新建统一模块，现有 WebSocket 消息逐步迁移为 Event Bus 事件 |

## 任务分解

### 1.1 Schema Registry

**位置**: `packages/zho-core/src/registry/schema-registry.ts`

**核心接口**:
- `register(entityId, schema)` — 注册实体 Schema (Base + Extensions)
- `get(entityId)` — 获取完整 Schema
- `getByType(entityType)` — 按类型查询
- `validate(entityId, data)` — 校验数据是否符合 Schema
- `getVersion()` — 返回当前 Schema 版本

**集成点**:
- ContextIndexer 收到 Zenoh 实体注册消息时，解析 metadata 并调用 `register()`
- 现有 `EntitySnapshot` 增加 `extensions` 字段（向后兼容）
- Command Resolver (Plan 05) 通过 Registry 查询 entity_type 和 extensions

**注意**: 第一阶段不需要严格的 JSON Schema 校验，用 TypeScript 接口约束即可

### 1.2 Capability Registry

**位置**: `packages/zho-core/src/registry/capability-registry.ts`

**核心接口**:
- `registerCapability(namespace, definition)` — 注册能力定义
- `hasCapability(entityId, capabilityId)` — 查询实体是否具备某能力
- `getEntityCapabilities(entityId)` — 获取实体全部能力
- `getEntitiesByCapability(capabilityId)` — 反查哪些实体有某能力
- `getIntentRequiredCapability(intent)` — Intent → Required Capability 映射

**集成点**:
- 从 `capability-serializer.ts` 中的 `machineCapabilities` Map 迁移
- ContextIndexer 实体注册时自动写入
- Constraint Validator (Plan 03) 和 Command Resolver (Plan 05) 消费

**Capability 命名空间** (来自设计文档附录 B):
```
navigation.move_to / navigation.follow_path
perception.scan_zone / perception.detect_check
manipulation.mark_target / manipulation.disarm
communication.notify
command.approve / command.override / command.abort
system.halt / system.report
```

### 1.3 Event Bus

**位置**: `packages/zho-core/src/infra/event-bus.ts`

**核心接口**:
- `publish(eventType, payload)` — 发布事件
- `subscribe(eventType, callback)` — 订阅事件
- `subscribePattern(pattern, callback)` — 模式匹配订阅
- `unsubscribe(subscriptionId)` — 取消订阅

**事件信封格式**:
```typescript
interface BusEvent {
  eventType: string;
  timestamp: number;
  source: string;
  payload: any;
}
```

**核心事件类型** (来自设计文档 2.5.1):
- `tick_complete` / `command_dispatched` / `robot_callback`
- `human_directive_sent` / `human_response_received`
- `fsm_transition` / `device_alert` / `replan_request`

**集成点**:
- 现有 WebSocket broadcast 逐步改为 Event Bus publish
- FSM Manager (Plan 06) 的状态转移通过 Event Bus 广播
- Trace Collector (Plan 07) 订阅所有事件做记录
- 不影响现有 WebSocket 到前端的通信（Event Bus 是后端内部总线）

## 验收标准

- [ ] Schema Registry 能注册、查询、按类型过滤实体
- [ ] Capability Registry 能注册能力、查询实体能力、反查实体
- [ ] Event Bus 能发布/订阅事件，支持多订阅者
- [ ] ContextIndexer 注册实体时自动同步到两个 Registry
- [ ] 现有功能不受影响（向后兼容）
