# 能力元数据注册与巡逻任务执行

> 本文档描述机器实体结构化能力元数据的注册、存储、LLM 消费，以及 Gantt 巡逻任务到 UE 执行的完整链路设计。

## 1. 问题背景

此前系统存在三个断点，导致 LLM 规划出的巡逻任务无法真正驱动 UE 中的机器狗移动：

| 断点 | 现象 | 根因 |
|------|------|------|
| 注册时丢弃 | UE 上报的 `structured_capabilities` 未存入后端 | `zho/entity/registry` 处理逻辑只保留 `capabilities: string[]` |
| LLM 看不到能力 | `MachineExecutorInfo.capabilities` 始终为空列表 | `CapabilitySerializer.machineCapabilities` Map 从未被填充 |
| 执行不通 | Gantt 任务触发后机器无反应 | 发到 `control/action`，UE 只监听 `control/path` |

### 1.1 改动前的数据流

```mermaid
flowchart LR
    UE["UE 注册\nstructured_capabilities"] -->|"zho/entity/registry"| Backend[后端]
    Backend -->|"丢弃 structured_capabilities"| Snapshot["EntitySnapshot\ncapabilities: string[]"]
    Snapshot --> Serializer["CapabilitySerializer\n转为 generic"]
    Serializer --> LLM["LLM 看到的:\ncapabilities: []"]
    LLM --> GanttTask["巡逻任务\naction=PATROL\nparams=空"]
    GanttTask -->|"control/action"| Void["UE 不监听"]
```

## 2. 目标架构

```mermaid
flowchart LR
    UE["UE 注册\nstructured_capabilities"] -->|"zho/entity/registry"| Backend[后端]
    Backend -->|"存储到 snapshot"| Snapshot["EntitySnapshot\n+ structuredCapabilities"]
    Backend -->|"注册到 serializer"| CapMap["machineCapabilities Map"]
    Snapshot --> Serializer["CapabilitySerializer"]
    CapMap --> Serializer
    Serializer --> LLM["LLM 看到:\npatrol: enabled, modes\nnavigation: enabled"]
    LLM --> GanttTask["巡逻任务\naction=PATROL\nparams.waypoints=[...]"]
    GanttTask --> SkillExec["SkillDispatcher"]
    SkillExec -->|"control/path"| UEExec["UE 执行移动"]
```

## 3. 核心数据结构

### 3.1 StructuredCapability

定义于 `packages/zho-core/src/context/entity-snapshot.ts`，与 Proto `EntityCapabilityDef` 对应：

```typescript
export interface StructuredCapability {
    id: string;          // "patrol", "navigation", "scan"
    type: string;        // "locomotion", "sensor", "actuator", "generic"
    name: string;        // 显示名
    enabled: boolean;
    params: Record<string, string>;  // 灵活参数，如 mode, maxWaypoints
}
```

### 3.2 EntitySnapshot 扩展

```typescript
export interface EntitySnapshot {
    // ... 原有字段 ...
    structuredCapabilities: StructuredCapability[];
    metadata: Record<string, string>;
}
```

- `structuredCapabilities`：覆盖式合并（新数据整体替换旧数据）
- `metadata`：浅合并（保留旧 key，新 key 覆盖）

## 4. 注册链路

### 4.1 UE 上报格式

UE Agent 通过 Zenoh `zho/entity/registry` 上报：

```json
{
    "entityId": "warhound-01",
    "action": "register",
    "category": "machine",
    "displayName": "战犬一号",
    "capabilities": ["patrol", "navigation"],
    "structured_capabilities": [
        {
            "id": "patrol",
            "type": "locomotion",
            "name": "自主巡逻",
            "enabled": true,
            "params": { "mode": "waypoint_sequence", "maxWaypoints": "20" }
        },
        {
            "id": "navigation",
            "type": "locomotion",
            "name": "自主导航",
            "enabled": true,
            "params": {}
        }
    ],
    "metadata": { "model": "Unitree Go2", "firmware": "v3.2" },
    "constraints": { "max_speed": 3, "max_payload": 10, "max_range": 4000, "max_climb": 0.5 }
}
```

### 4.2 后端处理流程

```mermaid
sequenceDiagram
    participant UE as UE Agent
    participant Zenoh
    participant Backend as ZhoCoreBackendService
    participant CI as ContextIndexer
    participant CS as CapabilitySerializer

    UE->>Zenoh: publish(zho/entity/registry, {...})
    Zenoh->>Backend: subscription callback
    Backend->>Backend: 解析 structured_capabilities / metadata
    Backend->>CI: updateSnapshot(entityId, { structuredCapabilities, metadata, ... })
    CI->>CI: 合并到 EntitySnapshot
    Backend->>CS: registerMachineCapabilities(entityId, caps)
    CS->>CS: 写入 machineCapabilities Map
    Backend->>Backend: wsServer.broadcast(entity_register)
```

关键代码（`zho-core-backend-service.ts`）：

```typescript
const rawCaps = msg.structured_capabilities || msg.structuredCapabilities || [];
if (rawCaps.length > 0) {
    regPartial.structuredCapabilities = rawCaps.map((c: any) => ({
        id: c.id || c.name || 'unknown',
        type: c.type || 'generic',
        name: c.name || c.id || 'unknown',
        enabled: c.enabled !== false,
        params: c.params || {},
    }));
}
```

### 4.3 Serializer 实例复用

引入 `getOrCreateSerializer()` 确保同一个 `CapabilitySerializer` 实例贯穿整个生命周期，注册时写入的 `machineCapabilities` 在后续规划时可读取。

## 5. LLM 消费能力数据

### 5.1 CapabilitySerializer.extractMachines 优先级

```
1. machineCapabilities Map (由注册时 registerMachineCapabilities 填入)
2. snapshot.structuredCapabilities (由 updateSnapshot 存入)
3. snapshot.capabilities: string[] (fallback，转为 generic 格式)
```

### 5.2 LLM 看到的上下文示例

```json
{
  "executors": {
    "machines": [
      {
        "entityId": "warhound-01",
        "machineType": "machine",
        "capabilities": [
          { "id": "patrol", "type": "locomotion", "name": "自主巡逻", "params": { "mode": "waypoint_sequence" } },
          { "id": "navigation", "type": "locomotion", "name": "自主导航", "params": {} }
        ],
        "constraints": { "maxSpeed": 3, "maxRange": 4000 }
      }
    ]
  }
}
```

### 5.3 Prompt 规则

在 `configs/gantt-planner-prompt.md` 中增加：

> 11. 当机器具有 navigation 或 patrol 能力时，PATROL / MOVE / NAVIGATE 任务的 `params` 中必须包含 `waypoints` 数组，每个元素格式为 `{x, y, z}`。
> 12. waypoints 应避开障碍物，在场景 bounds 范围内。

## 6. 巡逻任务执行（SkillDispatcher）

### 6.1 触发决策流程

```mermaid
flowchart TD
    Trigger["TriggerEvaluator\n触发任务"] --> Check{"task.action ∈\nPATROL/MOVE/NAVIGATE?"}
    Check -->|否| Generic["发送 control/action\n(通用动作)"]
    Check -->|是| WP{"params.waypoints\n存在?"}
    WP -->|是| Execute["PathPlanningService.executePath()\n→ control/path → UE 移动"]
    WP -->|否| Human["广播 gantt_human_task_triggered\n请人在 minimap 选点"]
    Human --> UserSelect["用户选点"] --> Execute
```

### 6.2 桥接到 PathPlanningService

当 action 为 `PATROL`/`MOVE`/`NAVIGATE` 且含有 `waypoints` 时：

```typescript
this.pathPlanningService.executePath(
    task.executorId,
    waypoints,          // [{x, y, z}, ...]
    { speed, replace: true }
);
```

`executePath` 内部调用 `publishPathToZenoh`，发送到 `zho/entity/{id}/control/path`，格式与 UE 的 `ZenohPathFollowerComponent` 兼容。

### 6.3 无 waypoints 的降级

若 LLM 未生成 waypoints（或为空），系统自动将任务降级为人类任务，广播 `gantt_human_task_triggered` 让操作员在 minimap 上选择路径点，选定后再回传执行。

## 7. 端到端数据流

```mermaid
sequenceDiagram
    participant UE as UE (Zenoh Agent)
    participant Backend as 后端服务
    participant LLM as Coze LLM
    participant Frontend as 前端 (Gantt/Task Panel)
    participant Trigger as TriggerEvaluator
    participant PPS as PathPlanningService

    UE->>Backend: zho/entity/registry { structured_capabilities }
    Backend->>Backend: 存入 snapshot + serializer

    Frontend->>Backend: 请求规划方案 (objective)
    Backend->>Backend: CapabilitySerializer.serializeForLLM()
    Backend->>LLM: 发送上下文 + prompt (含能力 + waypoints 规则)
    LLM->>Backend: GanttPlan JSON { PATROL, params.waypoints: [...] }
    Backend->>Frontend: gantt_plan_result

    Frontend->>Backend: gantt_plan_approve
    Backend->>Trigger: activatePlan()
    Trigger->>Backend: onTaskTriggered(PATROL, waypoints)
    Backend->>PPS: executePath(entityId, waypoints)
    PPS->>UE: zho/entity/{id}/control/path { waypoints }
    UE->>UE: 机器狗沿路径移动
```

## 8. 涉及文件清单

| 文件 | 变更 |
|------|------|
| `packages/zho-core/src/context/entity-snapshot.ts` | 新增 `StructuredCapability` 接口，`EntitySnapshot` 增加 2 字段 |
| `packages/zho-core/src/context/context-indexer.ts` | `updateSnapshot` 合并 `structuredCapabilities` 和 `metadata` |
| `packages/zho-core/src/node/zho-core-backend-service.ts` | 注册持久化、serializer 复用、SkillDispatcher 桥接 |
| `packages/zho-core/src/node/capability-serializer.ts` | `extractMachines` 三级优先级 |
| `configs/gantt-planner-prompt.md` | 增加 waypoints 输出规则 |

## 9. 未来扩展

- **绩效闭环**：执行结果自动反馈 + 人类评分 → 调整能力边界 → 下轮规划
- **AI 推荐巡逻点**：LLM 根据历史数据和场景分析推荐巡逻路线
- **能力边界探索**：能力假设 → LLM 规划 → 执行 → 绩效评估 → 调整能力边界 → 迭代
