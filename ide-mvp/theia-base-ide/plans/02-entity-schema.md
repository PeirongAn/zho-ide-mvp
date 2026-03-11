# Plan 02: 实体 Schema 重构 — Base + Extensions 多态模型

> 优先级: P0 | 预估工期: 3-4 天 | 依赖: Plan 01 (Schema Registry)

## 目标

将当前基于 Protobuf (human.proto / machine.proto / object.proto) 的实体描述，升级为设计文档中的 **Base Schema + Extensions** 多态 JSON 模型。

## 当前系统分析

**现有 Schema 来源**:
- `proto/sub/human.proto` → HumanInfo (role, skill_level, fatigue 等)
- `proto/sub/machine.proto` → MachineInfo (machine_type, battery, sensors 等)
- `proto/sub/common.proto` → EntityPose, EntityState 等
- `context/entity-snapshot.ts` → EntitySnapshot (运行时快照)

**现有问题**:
- 人和机器的 Schema 完全独立，框架层需要用 `if (type === 'human')` 分流
- 新增实体类型需要改多个文件
- 没有统一的 capabilities 字段，能力散布在各处

## 任务分解

### 2.1 定义 Base Schema TypeScript 接口

**位置**: `packages/zho-core/src/common/entity-schema.ts`

```typescript
interface EntityBase {
  schema_version: string;
  id: string;
  entity_type: 'robot' | 'human' | string;
  entity_subtype: string;
  role: string;
  status: 'idle' | 'active' | 'offline' | string;
  position: { x: number; y: number; z: number; zone?: string };
  capabilities: string[];
  constraints: Record<string, any>;
  comm_status: 'online' | 'degraded' | 'offline';
  metadata?: Record<string, any>;
  extensions: Record<string, any>;
}
```

同文件中定义 `RobotExtensions` 和 `HumanExtensions` 接口。

### 2.2 定义环境元数据接口

**位置**: `packages/zho-core/src/common/environment-schema.ts`

包含 Zone、Obstacle、comm_conditions 等。

### 2.3 定义任务上下文接口

**位置**: 扩展现有 `packages/zho-core/src/common/task-context.ts`

新增 `doctrine`、`success_criteria`、`natural_language_intent` 等字段。
与现有 TaskContext 做字段合并，保持向后兼容。

### 2.4 适配 EntitySnapshot

**修改**: `packages/zho-core/src/context/entity-snapshot.ts`

- 新增 `extensions: Record<string, any>` 字段
- 新增 `capabilities: string[]` 统一字段（与现有 `structuredCapabilities` 并存）
- 新增 `entitySubtype: string` 字段

### 2.5 适配 ContextIndexer

**修改**: `packages/zho-core/src/context/context-indexer.ts`

- 实体注册时解析 metadata 填充新字段
- 调用 Schema Registry 注册
- 调用 Capability Registry 注册能力
- 保持 Zenoh 订阅逻辑不变

### 2.6 Protobuf 兼容层

**新建**: `packages/zho-core/src/registry/proto-adapter.ts`

将 Protobuf 解码后的 HumanInfo / MachineInfo 转换为 Base + Extensions 格式。
这样 UE 端不需要立即改协议，后端自动适配。

## 集成策略

```
UE 发送 Protobuf → Zenoh → ContextIndexer
                                ↓
                          proto-adapter.ts
                                ↓
                    EntityBase + Extensions (JSON)
                                ↓
                ┌───────────────┼───────────────┐
                ↓               ↓               ↓
        Schema Registry   Capability Reg   EntitySnapshot
```

## 验收标准

- [ ] 新 Schema 接口定义完整，覆盖设计文档 1.3.1 所有字段
- [ ] EntitySnapshot 新增 extensions / capabilities 字段
- [ ] ContextIndexer 注册实体时自动填充新字段
- [ ] proto-adapter 能将现有 Protobuf 数据转换为新 Schema
- [ ] 现有功能正常运行（capability-serializer 等消费方兼容）
