# 反恐巡逻规划：能力关联 + 行为树动态更新（计划迭代）

> 在 [综合开发计划 hmta+IDE](./development-plan-hmta-ide.md) 及此前「反恐巡逻 / 找炸弹」讨论基础上扩展：**patrol / navigation / follow_by_path 的关联建模**，以及 **BT 运行时动态变更与是否触发 LangGraph 重建** 的决策框架。  
> 适用：`hmta-service` + `zho-ide-mvp`。

---

## 0. 分阶段目标总览（第一阶段聚焦）

### 0.1 阶段划分（建议）

| 阶段 | 用户可感知目标 | 与 [development-plan-hmta-ide.md](./development-plan-hmta-ide.md) 的对应关系 |
|------|----------------|------------------------------------------------------------------------------|
| **第一阶段** | 能**指挥机器狗在场景内执行「找炸弹」类任务**（搜索 → 感知/抵近 → 发现威胁），并在 IDE + 后端可观测地**体现「核心人机任务分配」**（谁执行哪段子任务、为何如此分） | 对齐 Sprint 0～1 的「分配正确 + 超图/任务可视 + 找炸弹贯穿」，**不强制**动态重分配、学习器、完整三策略 A/B 仪表盘 |
| **第二阶段** | 运行中条件变化时 **L3 重分配**、操作员 **pause/resume/接管**、分配质量指标与实验计划 API | 对齐 Sprint 2（动态重分配 v1、实验覆写、metrics） |
| **第三阶段** | **边界求解 / `optimal_x`、学习权重参与分配、演示仪表盘与多策略量化对比** | 对齐 Sprint 3～4 |

第一阶段刻意 **收窄**：先证明 **「规划 → 分配 → 下发 → UE 执行 → 发现炸弹（或等价位闭环）」** 与 **分配结果的解释性**，再叠运行时演化与学习。

### 0.2 第一阶段：两条主线

**主线 A — 场景与执行闭环**

- **输入**：操作员在 IDE 发起与 [bomb-search-demo-scenario.md](./bomb-search-demo-scenario.md) 一致的使命叙述或结构化任务（至少覆盖：**区域搜索** + **可疑物相关感知/抵近**，真炸弹在场景中存在且可被检测链路触及）。
- **执行**：HMTA `task_planner` 分解子任务 → `allocator` 为子任务绑定 **人 / 狗**（及能力实例）→ `bt_builder` 出可执行 BT → 经 Zenoh/`runtime_main` 驱动 UE 侧机器狗。
- **可验证**：在场景中 **可见狗按分配执行**；**真炸弹被「发现」**（检测事件 + 世界模型/泳道「物」列或等价 UI 可看到威胁实体，与 **§7** 数据源一致）。

**主线 B — 「核心人机任务分配算法」如何体现（第一阶段最小集）**

「核心」指 **生成阶段** 的加权分配逻辑（超图 + 子任务特征 + 实体能力/负荷），而非一上来就做完整 **运行时重分配** 或 **学习最优介入度**。

建议在第一阶段同时满足下列 **可观测项**（满足即算「体现算法」）：

1. **分配结果可解释**：每个子任务有明确 **assigned_entity**（或等价字段）；IDE **任务面板 / 超图面板** 能展示「子任务 → 执行体」边或列表（与 [task-allocation-architecture.md](../theia-base-ide/hmta-service/docs/task-allocation-architecture.md) 管线一致）。
2. **人机分工可见**：至少一类子任务归 **机器**、至少一类涉及 **人**（如审批/确认/规划），与 [bomb-search-demo-scenario.md](./bomb-search-demo-scenario.md) 中「可疑物初判」等步骤对应；泳道 **人 / 机 / 物** 时间线能反映关键事件（**§7** 保证「物」不空）。
3. **（强烈建议）对照实验雏形**：通过 **不同操作员 proficiency** 或 **CapabilityMode（自主/监督）** 配置，**同一任务叙述** 下分配结果 **可重复地不同**（例如高 `approve` 能力者更易被分到审批类子任务），用于说明算法 **不是固定脚本**。第二阶段再收口为正式「策略 A/B/C」与 CSV 对比（见开发计划 §7.1.4）。

### 0.3 第一阶段明确不做（避免范围膨胀）

- 不强制要求 **30s 内自动重分配**、**handler 全量接入**（可作为 Phase 1.5 若资源允许）。
- 不强制要求 **learner / GP / optimal_x 闭环**。
- 不强制要求 **完整 Demo 仪表盘与三策略量化看板**（保留为第二阶段起）。

### 0.4 端到端核对清单（第一阶段验收用）

- [ ] UE：2 狗 + 1 操作员注册，能力与 ontology / `structured_capabilities` 对齐（巡逻/导航/扫描等见本文 §1）。
- [ ] HMTA：`/generate`（或等价）产出子任务 + **allocator 输出可追溯**（日志或 API 响应中的分配字段）。
- [ ] 执行：BT 下发后狗能 **运动 + 感知** 至炸弹可被检出。
- [ ] IDE：任务结构 + 分配关系可见；泳道 **物** 列有关键事件或威胁实体（§7）。
- [ ] 演示：能向评审说明 **至少一条** 分配决策依据（负荷、能力匹配、风险/模糊度等中的哪一种已在 hypergraph/allocator 中建模）。

### 0.5 与本文其余章节的关系

- **§1 能力关联 / 替换**：第一阶段必须保证 **规划名与 UE 可执行名一致**（否则「指挥狗找炸弹」会卡在技能映射）。
- **§2 BT 动态更新**：第一阶段以 **L1 参数修正** 为主即可；L3/L4 作为后续阶段能力预留在实验设计里记录即可。
- **§7 泳道物列**：找炸弹的 **威胁实体与事件** 是第一阶段 **观感与验收** 的关键一环。

---

## 1. 能力关联关系（不仅是三个独立 intent）

### 1.1 本体层（已有线索）

[`capability-ontology.yaml`](../theia-base-ide/hmta-service/configs/capability-ontology.yaml) 中三者同属 `locomotion.move` 下：

- `move`（导航）：单目标 `end`（vec3 / point_pick）
- `patrol`：`waypoints` + `zone_id` + `pattern`（区域语义 + 路径序列）
- `follow_by_path`：显式 `waypoints` 序列（常与人机协同路径规划绑定）

**含义**：在**类型系统**上它们是**同一运动族**的不同**参数化形态**，不是三个无关 API。

### 1.2 执行语义上的包含 / 细化关系（建议在规划层显式建模）

| 抽象目标 | 典型分解 | 映射到能力（按实体可用性择优） |
|----------|-----------|----------------------------------|
| **点到点** | 单段运动 | `move` / `navigation` |
| **沿已知折线运动** | 有序路标 | `follow_by_path`（waypoints 来自人/规划/zone 边界采样） |
| **区域覆盖/巡逻** | 覆盖策略 + 路径实例化 | `patrol`（若 UE 支持单指令 PATROL）**或** `repeat` + 多段 `move` **或** `follow_by_path`（覆盖路径离散化后） |

**关键设计点**：

1. **规划器应先选「运动模式」再选「具体技能」**：  
   「全覆盖巡逻」→ 模式 = *区域覆盖* → 再查实体具备 `patrol` / `follow_by_path` / 仅 `move` 中的哪一种，做**能力替换（capability substitution）**。
2. **同一 BT 节点语义可对应多技能实现**（与 allocator 一致）：例如子任务「沿外环巡逻」在狗 A 上为 `patrol(zone_id)`，在狗 B 上为 `sequence(move→move→…)` 或 `follow_by_path`。
3. **ontology 与提示词对齐**：避免 `bt_builder` 示例长期用 `navigation` 表示巡逻，而本体强调 `patrol`+`waypoints`，否则 LLM 与运行时推导会**分裂**。

### 1.3 建议在 HMTA 中补强的机制（设计项，非已实现清单）

- **Substitution table / 规则**：`patrol` 缺失时自动展开为 `follow_by_path` 或 `move` 链（带 `zone_id` 与 `pattern` 的语义保留在黑板或子任务 metadata）。
- **统一「路径来源」枚举**：`preset_waypoints` | `zone_generated` | `human_minimap` | `navmesh_planner`，便于 ParamResolver 与 IDE 一致。
- **文档化「反恐清查」任务链**：覆盖（patrol/follow）→ 感知（scan）→ 分支（发现则 humanGate），与能力替换表一起写进 planner 提示或模板。

---

## 2. 行为树动态更新与「要不要重新构建」

### 2.1 分层：变更动什么、谁负责

```mermaid
flowchart TB
  subgraph L1 [L1 参数与黑板]
    P[waypoints / zone_id / speed]
  end
  subgraph L2 [L2 结构局部]
    S[插入 humanGate / 调换子节点顺序]
  end
  subgraph L3 [L3 任务图变更]
    T[子任务增删 / 重新分配执行体]
  end
  subgraph L4 [L4 目标级重规划]
    G[新使命叙述 / 场景假设变化]
  end
  L1 -->|无需 LangGraph| Runtime[运行时注入 / param_response]
  L2 -->|视引擎能力| Engine[树编辑或热加载子树]
  L3 -->|通常需要| PartialGen[allocator 或 bt_builder 局部]
  L4 -->|通常需要| FullGen[完整 LangGraph 或至少 planner+builder]
```

### 2.2 建议决策准则（产品/实验可量化）

| 变更类型 | 是否必须重新跑 LangGraph | 典型手段 |
|----------|---------------------------|----------|
| 仅路径点 / 速度 / tolerance | **否** | `bt_param_response`、黑板、`ParamResolver` |
| 巡逻区域从 zone A 换为 B（结构不变） | **否**（若节点参数化） | 同上 + `task_context` |
| 插入「发现可疑物后人机确认」 | **可能否** | 若树预留 **hot-insert 槽位** 或标准子树模板；否则 **子树替换** |
| 增加第二只狗、改变并行结构 | **是（至少 allocator + bt_builder）** | 分配与树形都变 |
| 用户改变任务目标语义（如从巡逻改为封控） | **是** | task_planner 必须重分解 |
| 运行时 stuck / 区域不可达 | **视策略** | `rule_reallocator` / 局部 replan API vs 全量 regenerate |

### 2.3 「动态更新」与 IDE 的协同

- **版本与审计**：每次 **L3/L4** 重建应产生新 `tree_id` 或版本号，IDE 展示 diff（节点增删、执行体变更），避免「静默换树」导致实验不可比。
- **人机效率指标**：区分 *参数修正次数* vs *全树重建次数*；反恐实验可报告「发现炸弹前平均 replan 层级」。
- **与现有模块对齐**：`edit_handler` / `intervention_handler`（若接入）适合 **L2**；`runtime_main` + Zenoh 适合 **L1**；完整 `/generate` 对应 **L4**。

---

## 3. 与原反恐「机器狗巡逻」问题的衔接

- **意图层**：「遍历整个区域」应落到 **覆盖模式 + zone 枚举**（或用户勾选），而不是指望单一 `patrol` 一词触发魔法。
- **能力层**：用 **替换表** 把「区域覆盖」落到狗上真实具备的 `patrol` / `follow_by_path` / `move` 组合。
- **演化层**：实验中必然出现 **路径修正（L1）** 与 **任务调整（L3/L4）**；需在方案里**预先定义**何时只改参、何时必须重建 BT，否则「人机协作效率」无法稳定测量。

---

## 4. 建议后续实现优先级（供执行阶段选用）

1. **文档 + 提示词**：在 `task_planner.md` / `bt_builder.md` 中写明 **能力替换** 与 **巡逻 = 覆盖模式** 的分解规则。  
2. **配置**：在 `capability-ontology.yaml` 或旁路 YAML 增加 **substitution_rules**（patrol → follow_by_path | move_chain）。  
3. **运行时**：明确 `bt_param_response` 与「子树热替换」API 边界；补齐 `main.py` 对 intervention 的 wire（若要做 L2）。  
4. **IDE**：L3/L4 重建时的 **树版本/diff** 与操作员 **确认再下发**（减少实验方差）。

---

## 5. 与仓库内设计文档的对照（你已写的 docs）

以下路径相对于本仓库 `nuix/ide-mvp/theia-base-ide/`。

### 5.1 HMTA：`hmta-service/docs`

| 文档 | 与本文的衔接 |
|------|----------------|
| [task-allocation-architecture.md](../theia-base-ide/hmta-service/docs/task-allocation-architecture.md) | **端到端架构**（LangGraph 五节点、执行引擎、Zenoh）；**§13 动态重分配**已描述触发条件与 `allocator.reallocate_subtask` → **「更新行为树」**——对应本文 **L3**（子任务/执行体变更）的官方落点，可与「是否全量重建 LangGraph」对照：重分配是 **运行态改树** 的一种实现，不等于必然重跑 `task_planner`。 |
| [task-allocation-pipeline.md](../theia-base-ide/hmta-service/docs/task-allocation-pipeline.md) | **设计态 Generation vs 运行态 Execution** 的边界划分，是判断「要不要回到管线」的基准文档。 |
| [hypergraph.md](../theia-base-ide/hmta-service/docs/hypergraph.md) | 超图中 **同一实体**可同时连 `follow_by_path`、`navigation`、`patrol` 等 **capability 节点**——与本文 **§1「运动族 + 替换」**一致：分配器是在 **多条 has_capability 边**上择优，而非三个孤立 API。 |
| [architecture-qa.md](../theia-base-ide/hmta-service/docs/architecture-qa.md) | 能力定义、可变部分、`preconditions`/`effects`、BT/FSM/持久化 Q&A——可用来约束 **「巡逻→扫描→分支」** 的状态链与回溯实验记录。 |

### 5.2 IDE：`zho-ide-mvp/docs`

| 文档 | 与本文的衔接 |
|------|----------------|
| [module-relations-and-task-allocation.md](../theia-base-ide/zho-ide-mvp/docs/module-relations-and-task-allocation.md) | **zho-core / zho-task-panel / zho-node-panel** 与外部 Zenoh、HMTA 的模块关系——**参数选点、场景图、生成请求**的 UI 落位应与 L1/L4 分层一致。 |
| [capability-metadata-and-patrol-execution.md](../theia-base-ide/zho-ide-mvp/docs/capability-metadata-and-patrol-execution.md) | **structured_capabilities**、`patrol`/`navigation` 注册、**Gantt→`control/path`** 链路——直接支撑 **patrol vs navigation vs follow_by_path** 在 **UE 侧真实可执行** 形态；与 HMTA ontology 的 `ue_action_type` / 参数应对齐，避免「规划叫 patrol、UE 只认 path」。 |
| [human-machine-capability-enhancement.md](../theia-base-ide/zho-ide-mvp/docs/human-machine-capability-enhancement.md) | **CapabilityMode**（自主/监督/遥控）、**模式驱动 BT**、`param_defs`、分配器联合优化——与本文 **「先选运动模式与人机模式，再映射到具体技能」** 同向；文档中已指出的断裂点（**BT 结构靠猜**、**waypoints 无人填**）应通过 **ontology + 提示词 + IDE 选点** 与 **substitution 表** 闭合。 |
| [ZENOH-MESSAGE-FLOW.md](../theia-base-ide/zho-ide-mvp/docs/ZENOH-MESSAGE-FLOW.md)、[ZENOH-PROTOCOL-INTEGRATION.md](../theia-base-ide/zho-ide-mvp/docs/ZENOH-PROTOCOL-INTEGRATION.md) | 执行期 **`bt_param_request` / `human_response` / `reallocation_trigger`** 等与 IDE 的订阅关系——对应本文 L1/L2/L3 的 **消息层契约**。 |

### 5.3 综合对齐结论（写进实验设计检查单）

1. **能力关联**：以 **hypergraph + ontology 父类 move** 为真源，规划层输出应能 **降级** 到实体实际具备的 `patrol` / `follow_by_path` / `navigation`（与 `human-machine-capability-enhancement` 的模式一致）。  
2. **动态更新**：**§13 动态重分配**已覆盖部分 L3；全文 L2（子树热插）与 L4（目标语义变更）需在架构文档中 **单独补一节或与 `edit_handler`/IDE 审批流对齐**，避免与「仅重分配」混淆。  
3. **可重复实验**：反恐效率指标应同时记录 **黑板/参数修正次数**、**重分配/改树次数**、**全量 regenerate 次数**（与 `architecture-qa` 持久化议题一致）。

---

## 6. 与总开发计划的关联

本文件作为 **反恐演示与 HMTA–IDE 协同** 的专题计划，与 [development-plan-hmta-ide.md](./development-plan-hmta-ide.md) 中「生成 / 执行 / 运行时 / 人类交互」条目交叉；实施时可把第 4 节拆成具体 issue 挂到对应模块，并以 **第 5 节文档索引** 作为需求溯源与评审依据。

---

## 7. 人机物泳道：恢复「物」列（设计补充）

### 7.1 现状与文档预期

- [SWIMLANE-DATA-SCHEMA.md](../theia-base-ide/zho-ide-mvp/docs/SWIMLANE-DATA-SCHEMA.md) 仍描述 **人 | 机 | 物** 三列及 `category: "object"` 的 `EntityMeta` / 从属设备等结构。
- [`swimlane-view.tsx`](../theia-base-ide/zho-ide-mvp/packages/zho-node-panel/src/browser/swimlane-view.tsx) 中 **`COLUMNS` 仍包含 `object`**，空列显示 `--`，**UI 未删掉「物」**。
- 实际观感「物没有了」来自 **上半区卡片数据为空**：[`node-panel-widget.tsx`](../theia-base-ide/zho-ide-mvp/packages/zho-node-panel/src/browser/node-panel-widget.tsx) 构造 `entities` 时 **`filter(n => n.online)`**，且可选 **能力筛选** 会去掉无 `structuredCapabilities` / 无匹配 capability 的节点；**场景静态物、炸弹、障碍**若未进入 `NodePanelService.nodes` 或从未 `online: true`，则 **物列始终为空**。

### 7.2 已有但未贯通的路径

- [`node-panel-service.ts`](../theia-base-ide/zho-ide-mvp/packages/zho-node-panel/src/browser/node-panel-service.ts) **`extractObstacleEntities(navMesh)`**：从 NavMesh `obstacles[]` 注册 **`category: 'object'`、`online: true`** 的节点；**需确认** UE → zho-core → 前端收到 NavMesh 后 **是否稳定调用**该逻辑。
- 心跳超时逻辑对 **`category === 'object'` 跳过**（静态物不应因无心跳被置 offline），与「物应长期显示」一致。
- **穿戴设备**（`owner` 指向人/机）在泳道逻辑中会挂到主人卡片下；**无 owner 的纯 `object`** 才独占「物」列——反恐场景中的 **炸弹、可疑物** 必须作为 **独立 object 节点** 注册，或明确映射为 UE Actor + Zenoh 注册。

### 7.3 建议实施项（写入里程碑）

| 优先级 | 项 | 说明 |
|--------|----|------|
| P0 | **数据源对齐** | 明确「物」的三类来源：(1) NavMesh obstacles；(2) UE `zho/entity/registry` 中 `category=object`/静态 Actor；(3)（可选）`scene_map` landmarks/POIs 转虚拟 object 节点。反恐找炸弹至少要有 **(2) 或专用 gameplay topic**。 |
| P0 | **能力筛选与物列** | 当用户开启「按能力筛选」时，当前逻辑会隐藏无能力节点；需约定 **物列是否始终显示静态物**（绕过筛选或单独勾选「显示场景物」）。 |
| P1 | **时间线事件** | `SwimLaneEntry.category === 'object'` 的事件（如发现可疑物、传感器触发）在 [`node-panel-widget`](../theia-base-ide/zho-ide-mvp/packages/zho-node-panel/src/browser/node-panel-widget.tsx) 的 `handleEntityEvent` / Zenoh 消息中 **显式写入**，否则下半区「物」列时间线长期为空。 |
| P1 | **文档同步** | 更新 `SWIMLANE-DATA-SCHEMA.md`：增加「物为空时的数据排查清单」（NavMesh、注册类别、online、筛选器）。 |
| P2 | **超图面板** | 若超图摘要逻辑 **跳过 object**（仅用于关系图），与泳道「物」列解耦，避免误以为系统已删除「物」概念。 |

### 7.4 与反恐实验的关系

「找炸弹」任务下，**物列**是观察 **威胁实体是否进入世界模型** 的直接 UI；与 HMTA 侧 **detect/scan** 子任务、IDE 侧 **泳道 + minimap** 应对齐同一套实体 ID，便于统计 **发现延迟** 与 **人机协作效率**。

---

## 8. BT 执行失败响应设计

### 8.1 现状

信号链路**大部分已通**：

- [`command_action.py`](../theia-base-ide/hmta-service/app/execution/behaviours/command_action.py) 在 `_dispatch_command` 或 `_poll_execution` 遇到 `ENTITY_NOT_FOUND` / `ENTITY_OFFLINE` 等错误时设 `feedback_message` 并返回 `FAILURE`。
- [`snapshot_publisher.py`](../theia-base-ide/hmta-service/app/execution/trace/snapshot_publisher.py) 每 tick 把 `{ status: "FAILURE", feedback: "..." }` 发到 `zho/bt/execution/tick`。
- [`engine.py`](../theia-base-ide/hmta-service/app/execution/engine.py) 在 root 失败时 `publish_execution_status("failed")`，但 **`detail` 为空字符串**。
- 前端 BT 节点图（[bt-node-types.tsx](../theia-base-ide/zho-ide-mvp/packages/right-workflow/src/browser/bt/bt-node-types.tsx)）变红 + 叉号 + `failureReason` 前 40 字符。
- 前端 Toolbar（[bt-toolbar.tsx](../theia-base-ide/zho-ide-mvp/packages/right-workflow/src/browser/bt/bt-toolbar.tsx)）显示"执行失败" + "重新规划"按钮。

**缺失**：

1. `publish_execution_status("failed")` **不带失败原因**（哪个节点、什么错误），前端只知"失败"不知"为何"。
2. 泳道 **无失败事件**。
3. **无操作引导**（接管 / 重试 / 跳过 / 等待恢复）。
4. 机器狗"消失"（`ENTITY_NOT_FOUND` 导致 UE 侧移除 Actor）后 **无恢复路径提示**。

### 8.2 三级响应设计

#### Level 1 — 节点级失败信息增强（最小改动）

| 改动 | 文件 | 要点 |
|------|------|------|
| `publish_execution_status` 补 `detail` + `failed_node` | [`engine.py`](../theia-base-ide/hmta-service/app/execution/engine.py) L191-193 | 从 root 向下找第一个 FAILURE 子节点的 `feedback_message` |
| `publish_execution_status` 签名扩展 | [`zenoh_bridge.py`](../theia-base-ide/hmta-service/app/zenoh_bridge.py) | `detail` / `failed_node` 写入 payload |
| 失败提示增强 | [`bt-toolbar.tsx`](../theia-base-ide/zho-ide-mvp/packages/right-workflow/src/browser/bt/bt-toolbar.tsx) L100-107 | `"执行失败：{detail}"` + 多按钮（重规划 / 接管 / 跳过） |
| 泳道失败事件 | [`node-panel-widget.tsx`](../theia-base-ide/zho-ide-mvp/packages/zho-node-panel/src/browser/node-panel-widget.tsx) | 订阅 `onBTCompleted`，`status === 'failed'` → 红色泳道事件 |

#### Level 2 — FailureDirectiveCard（失败后弹出操作卡片）

类似已有 `OperatorDirectiveCard`（HumanGate 审批卡片），在 **BT action 节点首次 FAILURE** 时弹出。

| 失败类型 | 卡片选项 |
|----------|----------|
| `ENTITY_NOT_FOUND` / `ENTITY_OFFLINE` | 等待恢复（心跳恢复后自动重试）/ 手动接管（切到手动导航）/ 重新分配（到另一只狗） |
| `param_timeout` | 立即填参 / 跳过该子任务 / 重新规划 |
| `capability_mismatch` | 重新分配 / 降级（用替代能力，与 §1 substitution 呼应） |
| `consecutive_failure >= 2` | 重新分配 / 人工接管 / 终止任务 |

数据流：

1. HMTA `SnapshotPublisher` 已在 tick 中发出 `{ status: "FAILURE", feedback }`。
2. 前端 [`RightWorkflowWidget`](../theia-base-ide/zho-ide-mvp/packages/right-workflow/src/browser/right-workflow-widget.tsx) 检测到 action 节点首次 FAILURE → 构造 `FailureDirective` 推入 `pendingDirectives` 队列（复用已有 directive 机制）。
3. 用户点击选项 → 前端发 `human_response` 到后端：`decision: 'takeover' | 'retry' | 'skip' | 'reassign' | 'replan'`。
4. HMTA [`intervention_handler.py`](../theia-base-ide/hmta-service/app/execution/human_interaction/intervention_handler.py) 收到后分支处理：`takeover` → 停止子树 + 通知 IDE 切手动模式；`skip` → 标记 SUCCESS 跳过；`reassign` → 触发 `reallocate_subtask`。

#### Level 3 — 自动降级 + 重分配（与 §2 L3 / engine `_check_reallocation_triggers` 对齐）

[`engine.py`](../theia-base-ide/hmta-service/app/execution/engine.py) L208-260 已有 `_check_reallocation_triggers`：`entity_offline` / `low_battery` / `cognitive_overload` / `consecutive_failure >= 2` → `reallocation_callback(triggers)`。[`main.py`](../theia-base-ide/hmta-service/app/main.py) L178 已有 `engine.set_reallocation_callback(_on_reallocation_trigger)`，需补全实现：调用 `allocator.reallocate_subtask` → 产出新分配 → 通过 Zenoh 通知 IDE。

### 8.3 与泳道的集成

- Level 1 失败事件 → 泳道「机」列（红色事件）。
- Level 2 操作卡片 → 泳道「人」列写入 `"待操作员决策: {failure_type}"`，决策后写入 `"操作员决策: {decision}"`。
- Level 3 重分配 → 泳道写入 `"重分配: {subtask} → {new_entity}"`。

### 8.4 实施优先级

| 优先级 | 项 | 对应阶段 |
|--------|----|----------|
| P0 | Level 1（失败原因传递 + 泳道事件） | 第一阶段 |
| P1 | Level 2（FailureDirectiveCard） | 第一阶段末或第二阶段初 |
| P2 | Level 3（自动重分配闭环） | 第二阶段 |

---

## 9. 参数来源动态决策（按协作模式）

### 9.1 问题

当前 [`ParamResolver`](../theia-base-ide/hmta-service/app/execution/param_resolver.py) 读取 [`capability-ontology.yaml`](../theia-base-ide/hmta-service/configs/capability-ontology.yaml) 中每个参数的 `source` 字段（如 `"human|preset"`），但这是**静态定义**，不区分子任务的协作模式（`task_based` / `partner` / `proxy`）。

后果：
- 全自主（`autonomous`）模式下，`patrol.waypoints` 的 `source: "human|preset"` 仍要等人输入 → 机器空等、任务中断。
- 遥控模式下，系统可能从 Blackboard 自动取到过时的 preset 值 → 人以为自己在控制，实际机器走了旧路径。

### 9.2 核心思想

**将参数 source chain 的决策从配置阶段前移到任务分配阶段**：allocator 根据协作模式为每个参数选定 source chain，固化到 BT 节点元数据中；执行时 `ParamResolver` 优先读节点上的 `param_source_overrides`，而非全局 ontology。

### 9.3 三层机制

#### 第一层：能力本体 — 多模式 source 配置

在 [`capability-ontology.yaml`](../theia-base-ide/hmta-service/configs/capability-ontology.yaml) 的 `input_schema` 中，为关键参数增加 **`mode_sources`** 字段：

```yaml
# 示例：patrol.waypoints
waypoints:
  type: "array<vec3>"
  required: true
  source: "human|preset"           # 现有默认（无模式匹配时 fallback）
  mode_sources:                     # 新增：按协作模式覆写
    task_based: "preset|llm|config" # 全自主：只用预设/LLM/默认，不等人
    partner: "preset|human"         # 监督：优先预设，无则问人
    proxy: "human"                  # 遥控：强制人工提供
  input_mode: point_pick
```

#### 第二层：分配器动态决策

[`allocator.py`](../theia-base-ide/hmta-service/app/capability/allocator.py) 在 Step 5（写入分配结果）时，根据 `interaction.collaboration` 从 ontology `mode_sources` 提取对应 source chain，写入子任务的 `interaction.param_source_overrides`：

```python
# 伪代码
collab = subtask["interaction"]["collaboration"]  # "task_based" / "partner" / "proxy"
overrides = {}
for cap in required_caps:
    schema = get_input_schema(cap)
    for pname, pdef in schema.items():
        ms = pdef.get("mode_sources", {})
        if collab in ms:
            overrides[pname] = ms[collab]
if overrides:
    subtask["interaction"]["param_source_overrides"] = overrides
```

#### 第三层：执行时解析

[`bt_builder`](../theia-base-ide/hmta-service/app/generation/graph/bt_builder.py) 把 `param_source_overrides` 写入 BT 节点 JSON（`node.metadata.param_source_overrides`）。

[`ParamResolver.resolve()`](../theia-base-ide/hmta-service/app/execution/param_resolver.py) 扩展签名，接收可选 `source_overrides: dict[str, str]`：

```python
def resolve(self, skill_name, raw_params, entity_state=None, blackboard=None,
            source_overrides=None):
    ...
    for param_name, param_def in schema.items():
        # 优先使用节点级覆写，其次 ontology 默认
        if source_overrides and param_name in source_overrides:
            sources = [s.strip() for s in source_overrides[param_name].split("|")]
        else:
            sources = [s.strip() for s in str(param_def.get("source", "config")).split("|")]
        ...
```

[`CommandAction.initialise()`](../theia-base-ide/hmta-service/app/execution/behaviours/command_action.py) 从节点 metadata 读取 `param_source_overrides` 并传入。

### 9.4 三种模式的执行流程

| 模式 | source chain | 行为 |
|------|-------------|------|
| **全自主** (`task_based`) | `preset\|llm\|config` | LLM / task_planner 在生成阶段填好路径点 → `ParamResolver` 直接取到 → 无中断 |
| **监督** (`partner`) | `preset\|human` | 先查预设/Blackboard，无则暂停 → 发 `bt_param_request` → 操作员在 minimap 选点 → 继续 |
| **遥控** (`proxy`) | `human` | 立即暂停 → 强制等人输入 → 确认后下发 |

### 9.5 与现有机制的对齐

- `allocator.py` Step 3.5 已有 `needs_human_input()` 检查：目前只看 ontology 静态 `source`。改为也检查 `mode_sources[collab]`，使 `bt_pattern` 升降级更准确。
- `bt_builder.md` prompt 中已有 `interaction.bt_pattern` 说明：可追加 `param_source_overrides` 的使用指引，让 LLM 在自主模式下主动填参。
- [`human-machine-capability-enhancement.md`](../theia-base-ide/zho-ide-mvp/docs/human-machine-capability-enhancement.md) 中 CapabilityMode 的描述与本设计完全一致。

### 9.6 渐进降级

监督模式下，`ParamResolver` 按 `preset|human` 优先链尝试。若 preset 有值则直接用（不打断执行），无值时降级为等人输入。这使得**系统生成的路径点可以被操作员覆盖**（通过 `bt_param_request` 交互），但不必强制每次都等。

### 9.7 可追溯性

BT 节点 JSON 中记录 `param_source_overrides` + 实际生效的 `resolved_sources`（`ParamResolver` 返回时附带），IDE 的 BT 详情面板（[bt-detail-panel.tsx](../theia-base-ide/zho-ide-mvp/packages/right-workflow/src/browser/bt/bt-detail-panel.tsx)）可展示"此参数由谁提供、为何如此"。

### 9.8 实施优先级

| 优先级 | 项 | 说明 |
|--------|----|------|
| P0 | ontology 增加 `mode_sources`（至少 `patrol.waypoints`、`move.end`、`scan.target_area`） | 配置变更，无代码改动 |
| P1 | `allocator.py` Step 5 写入 `param_source_overrides` | 分配阶段 |
| P1 | `ParamResolver.resolve()` 支持 `source_overrides` 参数 | 执行阶段 |
| P2 | `bt_builder` prompt 引导 LLM 在自主模式下主动填参 | 生成阶段 |
| P2 | IDE BT 详情面板展示参数来源 | 可视化 |

---

## 10. BT 终止条件设计

### 10.1 现状与问题

py_trees `tick_tock` 每 tick 后检查 `root.status`：**SUCCESS → completed**，**FAILURE → failed**，**RUNNING → 继续 tick**。引擎仅在非 RUNNING 时自动停止。

叶节点 `CommandAction` 的完成依赖 **UE 回报**：

| 完成路径 | 机制 | 当前支持 |
|----------|------|---------|
| **显式回调** | UE 在 `zho/entity/{id}/control/action_result` 发 `{result: "SUCCESS"\|"FAILURE"}` | 仅 NAVIGATE（path_complete 时发） |
| **状态推断** | `BlackboardSync._detect_completion` 监听实体状态 `busy→idle` / `any→fail` | NAVIGATE 有效（moving→idle）；**SCAN/DETECT/PATROL 无效**（UE 不改变运动状态，一直 IDLE→IDLE，无转变可推断） |
| **超时** | `CommandAction` 内部无超时；只有 `_PARAM_WAIT_TIMEOUT_SEC=120s`（等参数输入） | 执行本身无超时 |

**后果**：
- SCAN/DETECT：UE 执行完但不发 `action_result` 也不改状态 → `CommandAction` 永远 RUNNING → 树卡住。
- PATROL（发 waypoints）：若 UE 走完 waypoints 发了 path_complete 则通过状态推断完成；若没发则同上卡住。
- 整棵树因为一个子节点卡住 → 操作员看到"运行中"但场景无动作 → 困惑。
- `repeat(max_retries=3)` 的巡逻树：如果 3 次 SCAN 子节点全部因为 UE 不回报而卡住 → 最终超时被 py_trees 的 `repeat` 判定为失败 → 树 FAILURE → 前端显示"已停止"。

### 10.2 UE 侧约定（必要条件）

**每种 action 都必须发 `action_result`**。UE 收到 HMTA 指令后，在 `zho/entity/{entity_id}/control/action_result` 发：

```json
{
  "entity_id": "dog1",
  "actionType": "SCAN",
  "nodeId": "py-xxxx",
  "result": "SUCCESS",
  "message": ""
}
```

| actionType | 完成条件（UE 侧实现） | result |
|------------|----------------------|--------|
| NAVIGATE | 到达目标点 / 路径完成 | SUCCESS |
| NAVIGATE | 路径不可达 / 被阻挡 | FAILURE + message |
| SCAN | 扫描持续 `duration_sec` 秒后 | SUCCESS |
| DETECT | 检测持续 `duration_sec` 秒后（或发现目标） | SUCCESS（+ 检测结果附在 message 或额外字段） |
| PATROL | 巡逻 waypoints 走完一圈 | SUCCESS |
| PATROL | 巡逻中被阻挡无法继续 | FAILURE + message |
| WAIT | 等待时间到 | SUCCESS |

`nodeId` 必须原样回传（HMTA 用它匹配 in-flight command）。

### 10.3 HMTA 侧兜底：执行超时

即使 UE 正确发 `action_result`，仍需要 HMTA 侧兜底防止 UE 崩溃/断连导致永久卡住。

**方案**：在 `CommandAction` 中增加 **`_execution_timeout_sec`**，dispatch 后开始计时：

- 来源优先级：BT 节点 `params.timeout_sec` > ontology 中该 skill 的 `SuccessCriteria.timeout_sec` > 全局默认（120s）
- 超时后：`feedback_message = "execution timeout ({N}s)"` → FAILURE
- 建议默认值：NAVIGATE=120s, SCAN=30s, DETECT=30s, PATROL=300s, WAIT=参数值+10s

### 10.4 巡逻任务的终止模型

| 模式 | BT 结构 | 终止条件 | 适用场景 |
|------|---------|---------|---------|
| **N 轮巡逻** | `repeat(max_retries=N)` > `sequence` > [move, scan] | N 轮全部 SUCCESS | 有限次搜索/清查 |
| **定时巡逻** | `timeout(timeout_sec=T)` > `repeat(∞)` > [move, scan] | T 秒到 → timeout 节点返回 SUCCESS | 持续巡逻直到时间到 |
| **人工终止** | `repeat(max_retries=∞)` > ... | 操作员点"停止" → `engine.stop()` | 开放式巡逻 |
| **条件终止** | `selector` > [`condition(bomb_found)`, `repeat` > patrol] | Blackboard 上条件满足 → selector 短路 | 找炸弹场景 |

当前 prompt 要求 **"patrol 必须 repeat(max_retries=3)"**，但第一阶段「找炸弹」场景更适合 **条件终止**（发现炸弹 → 停止搜索 → 进入确认流程）或 **定时巡逻 + 人工终止**。

### 10.5 「找炸弹」场景的推荐 BT 终止结构

```
timeout(600s)                          ← 最长任务时间兜底
  selector                             ← 条件短路
    condition(threat_confirmed=true)   ← 发现确认后整棵树 SUCCESS
    parallel                           ← 持续巡逻直到条件满足
      repeat(∞)                        ← dog1 巡逻循环
        sequence [move(zone_A), scan(zone_A)]
      repeat(∞)                        ← dog2 巡逻循环
        sequence [move(zone_B), scan(zone_B)]
```

**终止时机**：
1. 某只狗 scan/detect 发现炸弹 → 写 Blackboard `threat_confirmed=true` → condition 满足 → selector 返回 SUCCESS → timeout 返回 SUCCESS → 任务完成
2. 600 秒未找到 → timeout → 任务超时 → 提示操作员
3. 操作员随时可手动停止

### 10.6 实施优先级

| 优先级 | 项 | 说明 |
|--------|----|------|
| **P0** | UE 为 SCAN/DETECT/PATROL 发 `action_result` | 无此则 HMTA 无法推进 |
| **P0** | `CommandAction` 增加 `_execution_timeout_sec` 兜底 | 防卡死 |
| P1 | `bt_builder` prompt 中巡逻任务终止结构改为 `timeout` + `condition` | 对齐找炸弹场景 |
| P1 | `constraint_validator` 检查 root 必须有终止条件 | 防 LLM 生成无限树 |
| P2 | IDE 显示"任务完成原因"（自然完成 / 条件满足 / 超时 / 人工停止） | UX |

---

## 11. 使命下达与分阶段执行模型

### 11.1 核心问题

task_panel 的意图输入是"一次性完整下达"还是"分批下达"？

三种方案对比：

| | 一次性巨树 | 分批手动下达 | **混合：一次下达使命，分阶段推进**（推荐） |
|---|---|---|---|
| 输入 | "2 狗搜索炸弹，发现后确认" | 第一轮"先巡逻" → 手动"去确认" | 同一次性 |
| BT | 一棵包含所有 phase 的大树 | 每轮一棵小树 | 每 phase 一棵树，自动衔接 |
| allocator | 一次全局分配 | 每轮局部分配 | 生成阶段全局分配，执行按 phase 拆分 |
| 终止 | 内部条件/超时 | 每棵小树自然完成 | phase 完成 → 确认/自动 → 下一 phase |
| LLM 负担 | 重（一次生成大树易出错） | 轻 | 适中（每次只生成一个 phase 的 BT） |
| 人控感 | 弱 | 强但繁琐 | 关键点介入，非每步打断 |
| 分配算法体现 | 全局最优一次可见 | 无法体现全局 | task_plan 阶段体现全局，执行分步 |

### 11.2 推荐架构：使命 → 任务计划 → 分阶段 BT

```mermaid
flowchart TB
  subgraph input [使命下达]
    A["task_panel: '在竞技场搜索炸弹'"] --> B[task_planner]
  end

  subgraph plan [全局规划 — 一次完成]
    B --> C["task_plan:\nPhase 1: 分区巡逻\nPhase 2: 可疑物确认\nPhase 3: 排爆/标记"]
    C --> D["allocator: 全局分配\n所有 phase 的子任务绑定执行体"]
  end

  subgraph exec1 [Phase 1 执行]
    D -->|"Phase 1 subtasks"| E["bt_builder: Phase 1 BT"]
    E --> F["engine: 执行 Phase 1"]
    F --> G{Phase 1 完成?}
  end

  subgraph transition [Phase 衔接]
    G -->|"条件/完成"| H["IDE 通知: Phase 1 完成\n弹出确认卡片"]
    H -->|"操作员确认/自动"| I["bt_builder: Phase 2 BT\n（复用 task_plan Phase 2）"]
  end

  subgraph exec2 [Phase 2 执行]
    I --> J["engine: 执行 Phase 2"]
    J --> K["...后续 Phase"]
  end
```

### 11.3 关键设计点

#### 11.3.1 task_planner 输出不变

当前 `task_planner` 已输出 `phases[]` + `subtasks[]`，每个 subtask 有 `phase_id`。allocator 为所有 subtask 做全局分配。**这部分不需要改**。

#### 11.3.2 bt_builder 只生成当前 phase

改动点：[`bt_builder.py`](../theia-base-ide/hmta-service/app/generation/graph/bt_builder.py) 的 prompt 输入中 `task_plan` 改为只传 **当前 phase 的 subtasks**（而非全量）。

```python
# 伪代码：coordinator 或 bt_builder 入口
current_phase_id = state.get("current_phase_id") or task_plan["phases"][0]["phase_id"]
phase_subtasks = [st for st in task_plan["subtasks"] if st.get("phase_id") == current_phase_id]
bt_builder_input = {**task_plan, "subtasks": phase_subtasks}
```

#### 11.3.3 Phase 衔接机制

Phase BT 执行完成后（`bt_completed` 事件），需要触发下一 phase 或停止：

| Phase 完成方式 | 后续动作 |
|----------------|---------|
| 自然 SUCCESS（所有子节点完成） | 自动推进到下一 phase（或弹确认卡片） |
| 条件满足（如 `threat_detected`） | 条件决定跳到哪个 phase（可能跳过中间步骤） |
| FAILURE | 弹 FailureDirectiveCard（§8）→ 操作员选择重试/跳过/replan |
| 超时 | 同 FAILURE 处理 |
| 人工停止 | 保持 task_plan 上下文，操作员可手动选择恢复到某个 phase |

实现位置：

- **HMTA 侧**：[`main.py`](../theia-base-ide/hmta-service/app/main.py) 的 `_run_generation` 增加 `current_phase_id` 参数；`engine` 完成后 publish `phase_completed` 消息（含 phase_id、执行结果、Blackboard 快照）。
- **zho-core 侧**：[`zho-core-backend-service.ts`](../theia-base-ide/zho-ide-mvp/packages/zho-core/src/node/zho-core-backend-service.ts) 收到 `phase_completed` 后广播到前端；若配置为自动推进，直接发 `generate` 请求（带 `current_phase_id` = 下一 phase）。
- **IDE 侧**：[`right-workflow-widget.tsx`](../theia-base-ide/zho-ide-mvp/packages/right-workflow/src/browser/right-workflow-widget.tsx) 收到 `phase_completed` → 展示 phase 总结 + "继续下一阶段" / "重新规划" / "停止" 按钮。

#### 11.3.4 task_plan 上下文在 phase 间传递

Phase 1 的执行结果（发现了什么、哪些区域已清查）需要传入 Phase 2 的 BT 生成：

- `engine` 完成时导出 Blackboard 快照 → 写入 `task_context` 或 `environment` 的增量更新
- Phase 2 的 `bt_builder` 收到更新后的上下文 → 生成更精确的 BT（例如只去发现可疑物的区域）

### 11.4 与找炸弹场景的对应

| Phase | 使命分解 | BT 结构 | 终止条件 |
|-------|---------|---------|---------|
| **Phase 1: 搜索** | dog1 巡逻内庭 + dog2 巡逻外环，scan 检测 | `timeout(300s)` > `selector` > [`condition(suspicious_found)`, `parallel`[patrol loops]] | 发现可疑物 / 超时 / 人工停止 |
| **Phase 2: 确认** | 最近的狗抵近侦察，人审批是否为威胁 | `sequence` > [`move(target_pos)`, `scan(close_range)`, `humanGate(approve)`] | 人确认 / 否定后回 Phase 1 |
| **Phase 3: 处置** | 标记/排爆（高危，人控） | `sequence` > [`humanGate(approve_plan)`, `action(mark_target)`] | 标记完成 |

allocator 在 Phase 1 就为所有 phase 做了全局分配（例如：Phase 2 确认由 dog1 执行因为它 detect proficiency 高，Phase 3 由操作员遥控），但 BT 每次只生成当前 phase 的。

### 11.5 task_panel UI 变化

| 组件 | 当前 | 改后 |
|------|------|------|
| 输入框 | 发送 → 立即生成 BT | 发送 → 先展示 task_plan（phases 概览）→ 操作员确认后生成 Phase 1 BT |
| 生成步骤 | `task_planner → allocator → bt_builder → validator → load` | 同，但 `bt_builder` 只处理 Phase 1 |
| Phase 指示器 | 无 | 新增：当前在 Phase N / 共 M 阶段，带进度条 |
| Phase 衔接 | 无 | Phase 完成后弹卡片："Phase 1 搜索完成 · 发现 2 处可疑 · 继续确认？" |
| 泳道 | 单一时间线 | 按 phase 分段标记，每 phase 不同底色 |

### 11.6 与文档其余章节的关系

- **§0 第一阶段**：一次下达使命 + Phase 1 BT 已足够验收"找炸弹闭环 + 分配可见"
- **§2 BT 动态更新**：phase 间是 **L4（目标级重规划）** 的自然落位；phase 内仍以 L1 参数修正为主
- **§8 失败响应**：phase BT 失败时的 FailureDirectiveCard 对接
- **§9 参数动态决策**：每 phase BT 生成时根据协作模式决定参数来源
- **§10 终止条件**：每 phase BT 的终止结构独立设计（Phase 1 用 timeout+condition，Phase 3 用 sequence 自然完成）

### 11.7 实施优先级

| 优先级 | 项 | 说明 |
|--------|----|------|
| **P0** | `bt_builder` 接受 `current_phase_id`，只为当前 phase 生成 BT | 改 prompt + coordinator |
| **P0** | `engine` 完成后 publish `phase_completed`（含 phase_id、结果、BB 快照） | 新 Zenoh topic |
| P1 | zho-core 转发 `phase_completed`；IDE 展示 phase 总结 + 衔接按钮 | 前端 |
| P1 | task_panel 展示 task_plan phases 概览 + phase 进度指示器 | UX |
| P2 | phase 间 Blackboard 快照传递（Phase 1 执行结果注入 Phase 2 上下文） | 闭环 |
| P2 | 泳道按 phase 分段标记 | 可视化 |

---

## 12. 全文实施路线图总览

将 §0–§11 的所有 P0/P1/P2 项汇总，按实际依赖关系排成可执行序列。

### 第一阶段 Sprint（找炸弹闭环 + 分配可见）

| # | 项 | 来源 | 依赖 |
|---|---|---|---|
| 1 | UE 为 SCAN/DETECT/PATROL 发 `action_result` | §10 P0 | UE 侧（进行中） |
| 2 | `CommandAction` 执行超时兜底 | §10 P0 | **已完成** |
| 3 | `bt_builder` 按 phase 生成 BT（`current_phase_id`） | §11 P0 | **已完成** |
| 4 | `engine` publish `phase_completed` + IDE phase 衔接 | §11 P0 | **已完成** |
| 5 | ontology `mode_sources` 配置 | §9 P0 | 未开始 |
| 6 | 泳道物列数据源对齐 + 能力筛选下物列始终显示 | §7 P0 | **已完成** |
| 7 | 失败原因传递 + 泳道失败事件 | §8 Level 1 | **已完成** |
| 8 | 导航 origin (0,0,0) 三层防御 + zone registry 直通道 | — | **已完成** |
| 9 | minimap 选点 → end 参数正确映射 | — | **已完成** |
| 10 | minimap 标注 BT 导航点（含 `end` 单点） | — | **已完成** |
| 11 | 分配结果可追溯（API + 泳道 + 任务面板） | §0 P0 | **已完成** |
| — | engine.stop 不覆盖 completed/failed 状态 | — | **已完成** |
| — | XR 眼镜设备归属推断（inferDeviceOwner） | §7 | **已完成** |
| — | allocator 能力匹配 fallback + ontology 中文别名 | — | **已完成** |

### 第一阶段末 / 第二阶段初

| # | 项 | 来源 |
|---|---|---|
| 12 | FailureDirectiveCard（失败后弹操作卡片） | §8 Level 2 |
| 13 | `allocator` 写入 `param_source_overrides` | §9 P1 |
| 14 | `ParamResolver` 支持 `source_overrides` | §9 P1 |
| 15 | `bt_builder` prompt 终止结构改为 timeout+condition | §10 P1 |
| 16 | `constraint_validator` 强制检查终止条件 | §10 P1 |
| 17 | task_panel phases 概览 + phase 进度指示器 | §11 P1 |
| 18 | phase 间 BB 快照传递 | §11 P2 |

### 第二阶段（重分配 + 干预 + 实验）

| # | 项 | 来源 |
|---|---|---|
| 19 | `_on_reallocation_trigger` 实现 + `reallocate_subtask` | §8 Level 3 |
| 20 | `intervention_handler` takeover/skip/reassign | §8 Level 2 |
| 21 | 实验计划 API + 分配 metrics | [development-plan](./development-plan-hmta-ide.md) Sprint 2 |

### 第三阶段

| # | 项 | 来源 |
|---|---|---|
| 22 | `optimal_x` / 学习权重参与分配 | [development-plan](./development-plan-hmta-ide.md) Sprint 3 |
| 23 | 完整演示仪表盘 + 三策略对比 | [development-plan](./development-plan-hmta-ide.md) Sprint 4 |
