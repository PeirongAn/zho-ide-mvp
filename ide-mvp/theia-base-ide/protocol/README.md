# ZHO 统一协议层（Unified Protocol Layer）

本目录是人机协同 IDE 的**协议规范源**（Protocol Single Source of Truth）。

---

## 目录结构

```
protocol/
  proto/
    zho.proto              # 入口文件（import 所有子领域）
    sub/
      common.proto         # 共享基础类型（GeoPoint, EntityCategory, EntityBaseProto）
      human.proto          # 人的描述（HumanProfile, HumanStateUpdate）
      machine.proto        # 机的描述（MachineProfile, MachineStateUpdate, MachineEvent）
      object.proto         # 物/环境描述（ObjectMeta, EnvironmentMeta, NavMeshData）
      task.proto           # 任务生命周期（TaskContextProto, AgentRequest, AllocationDecision）
      capability.proto     # 能力领域（StructuredCapability, CapabilityOntologyNode, UtilityWeights）
      command.proto        # 指令体系（AbstractCommand, RobotCommand, HumanDirective, HumanResponse）
      bt.proto             # 行为树（BehaviorTree, BTNode, BlackboardInit, ValidationReport）
      fsm.proto            # 有限状态机（FSMDefinition, FSMRuntimeSnapshot）
      allocation.proto     # 分配溯源（AllocationTrace, AllocationEntry, AllocationCandidate）
      build.proto          # 场景编译（BuildRequest, BuildProgress, BuildResult, ScenarioManifest）
      runtime.proto        # 运行时监控（RuntimeStatus, RuntimeAlert, HealthReport, IDECallbackRequest）
      intervention.proto   # 人工干预（InterventionRequest, BTEditRequest, BTEditAck）
  generated/
    ts/                    # 自动生成的 TypeScript 类型（由 generate.sh 生成）
    python/                # 自动生成的 Python 类型（由 generate.sh 生成）
  zenoh-topics.yaml        # Zenoh topic 注册表（所有 topic 的完整规范）
  DIFF-REPORT.md           # Proto vs 现有 TS/Python 类型对照分析
  generate.sh              # Linux/macOS 生成脚本
  generate.ps1             # Windows PowerShell 生成脚本
  README.md                # 本文件
```

---

## 架构设计

### 设计态 vs 运行态

通过 `ProtocolContext` 枚举区分：

```protobuf
enum ProtocolContext {
    DESIGN_TIME = 0;   // 场景编辑 / BT 构建阶段（IDE 中，可慢）
    RUNTIME = 1;       // 任务执行 / 实体在线阶段（边缘设备，必须快）
}
```

**设计态（DESIGN_TIME）**：LLM 多轮推理、超图能力建模、BT 生成与验证、人工审批、仿真验证  
**运行态（RUNTIME）**：确定性 BT 执行、规则重分配、零 LLM 调用、边缘部署

### 适配器层（Adaptor Layer）

```
外部协议数据（Protobuf/ROS2/MQTT）
  → EntitySourceAdaptor（接口）
    → ProtoEntityAdaptor（当前实现）
    → ROS2Adaptor（future）
    → MQTTAdaptor（future）
  → EntitySnapshot（统一内部格式）
  → ContextIndexer（缓存 + 广播）
```

适配器接口定义：`zho-core/src/adaptor/entity-source-adaptor.ts`  
当前 Protobuf 实现：`zho-core/src/adaptor/proto-entity-adaptor.ts`

---

## 如何新增 Proto 定义

### 步骤 1：在对应 sub/ 文件中新增消息或扩展现有消息

```protobuf
// 示例：在 capability.proto 中新增消息
message NewCapabilityMessage {
    string id = 1;
    // ...
}
```

### 步骤 2：在 zenoh-topics.yaml 中注册对应 topic（如有新 Zenoh 通信需求）

```yaml
- id: new_topic
  pattern: "zho/new/topic"
  direction: publish
  proto_type: "zho.NewCapabilityMessage"
  encoding: json
  context: design_time
  producer: "hmta-service"
  consumer:
    - "zho-core"
  description: "新增 topic 描述"
```

### 步骤 3：运行代码生成脚本（待完善）

```bash
# Linux/macOS
./protocol/generate.sh

# Windows PowerShell
./protocol/generate.ps1
```

### 步骤 4：更新 DIFF-REPORT.md

在 DIFF-REPORT.md 中补充新 Proto 消息与现有 TS/Python 类型的对照说明。

---

## 如何实现新的协议适配器

### 步骤 1：创建新适配器文件

在 `zho-core/src/adaptor/` 目录下创建 `ros2-adaptor.ts`（或其他名称）：

```typescript
import { EntitySourceAdaptor, ParsedEntityUpdate, ParsedTelemetry } from './entity-source-adaptor';
import type { EntitySnapshot } from '../context/entity-snapshot';
import type { EntityBase } from '../common/entity-schema';

export class ROS2Adaptor implements EntitySourceAdaptor {
    readonly protocol = 'ros2';

    parseEntityState(raw: Uint8Array, keyexpr: string): ParsedEntityUpdate | null {
        // 解析 ROS2 消息格式
        // ...
    }

    parseDeviceState(raw: Uint8Array, keyexpr: string): ParsedEntityUpdate | null {
        // ROS2 可能无此 topic，直接返回 null
        return null;
    }

    parseTelemetry(raw: Uint8Array, keyexpr: string): ParsedTelemetry | null {
        // 解析 ROS2 遥测格式
        // ...
    }

    toEntityBase(snapshot: EntitySnapshot): EntityBase {
        // 将 EntitySnapshot 转换为 EntityBase
        // ...
    }

    extractEntityId(keyexpr: string): string | null {
        // 从 ROS2 topic 名提取实体 ID
        // ...
    }

    extractDeviceId(keyexpr: string): string | null {
        return null;
    }
}
```

### 步骤 2：在启动时注入适配器

```typescript
// 在 zho-core-backend-service.ts 或 DI 配置中
import { ROS2Adaptor } from './adaptor/ros2-adaptor';

// 方式一：直接设置
contextIndexer.setAdaptor(new ROS2Adaptor());

// 方式二：通过 AdaptorRegistry 管理多适配器
import { AdaptorRegistry } from './adaptor/entity-source-adaptor';

const registry = new AdaptorRegistry();
registry.register('protobuf', new ProtoEntityAdaptor(), true);  // 默认
registry.register('ros2', new ROS2Adaptor());
```

### 步骤 3：测试

在 `zho-core/src/adaptor/__tests__/` 下新建测试文件，验证新适配器对各类 raw 消息的解析结果。

---

## Zenoh Topic 规范

所有 Zenoh topic 定义集中在 `zenoh-topics.yaml`。字段说明：

| 字段          | 说明                                              |
|--------------|--------------------------------------------------|
| `id`         | topic 唯一标识（用于文档引用）                        |
| `pattern`    | Zenoh key expression（`{entityId}` 为变量）          |
| `direction`  | `publish`（生产）/ `subscribe`（消费）               |
| `proto_type` | 关联的 Proto message 全限定名                        |
| `encoding`   | `protobuf`（二进制）/ `json`（文本）/ `raw`          |
| `context`    | `design_time` / `runtime` / `both`               |
| `producer`   | 生产者模块                                          |
| `consumer`   | 消费者模块列表                                       |
| `description` | 用途描述                                           |

---

## 模块间数据流（设计态）

```
操作员终端（Theia/MR/平板）
  → Zenoh: zho/agent/request
  → hmta-service（Pipeline）
      ├── TaskPlanner（LLM）→ task_plan
      ├── Allocator（超图效用）→ allocation_trace
      │    └── Zenoh: zho/allocation/{taskId}/trace → zho-core → zho-task-panel
      ├── BTBuilder（LLM）→ behavior_tree
      │    └── Zenoh: zho/bt/generate/result → zho-core → right-workflow
      ├── Validator（规则）
      └── FSM_BB_Init（模板）→ fsm_defs + bb_init

hmta-service（Build Pipeline）
  → Zenoh: zho/build/progress → zho-core → zho-task-panel（进度条）
  → Zenoh: zho/build/result → zho-core → zho-task-panel（下载链接）
```

## 模块间数据流（运行态）

```
实体/设备（UE5/真实硬件）
  → Zenoh: zho/entity/{id}/state → zho-core（ContextIndexer via ProtoEntityAdaptor）
  → Zenoh: zho/runtime/status → zho-core → zho-performance-panel
  → Zenoh: zho/runtime/alert → zho-core → zho-log-panel

操作员终端 → Zenoh: zho/human/intervention/request → hmta-service
hmta-service → Zenoh: zho/human/intervention/ack → right-workflow
```

---

## 版本管理

- Proto 文件遵循向后兼容原则：只新增字段，不删除或重命名现有字段
- 重大变更通过 `schema_version` 字段在消息级别标注
- `DIFF-REPORT.md` 记录每次更新的差异说明
