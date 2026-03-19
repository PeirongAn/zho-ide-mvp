# 综合开发计划：hmta-service + zho-ide-mvp

> 双线目标：**任务分配合理** × **人机能力边界可求解**
>
> 基于 [boundary-implementation-plan.md](./boundary-implementation-plan.md) 和 [bomb-search-demo-scenario.md](./bomb-search-demo-scenario.md) 的前期设计
>
> 适用仓库：`theia-base-ide/hmta-service` (后端) + `theia-base-ide/zho-ide-mvp` (前端 IDE)

---

## 0. 现状总览

### hmta-service（后端）

| 层 | 模块 | 状态 | 代码行 | 备注 |
|---|---|---|---|---|
| **生成** | task_planner → allocator → bt_builder → validator → fsm_bb_init | **完整** | ~800 | LangGraph pipeline，5 节点串联 |
| **分配** | `allocator.py` + `utility.py` + `hypergraph.py` + `registry.py` + `effective_resolver.py` + `ontology.py` | **完整但静态** | ~1450 | 加权评分 + 注意力预算 + 设备推导，但权重固定、proficiency 只写一次 |
| **执行** | `engine.py` + `tree_loader.py` + `blackboard_sync.py` + 6 behaviours + 7 command 模块 | **完整** | ~1600 | py_trees tick 循环 + Zenoh 同步 |
| **FSM** | `fsm_manager.py` + `robot_fsm.py` + `human_fsm.py` | **完整** | ~224 | 实体状态机 |
| **命令** | `command_resolver.py` + translators + adapters | **完整** | ~810 | 机器人/人类/UE 命令翻译与分发 |
| **人类交互** | `edit_handler.py` + `intervention_handler.py` | **已实现未接入** | ~270 | 代码完整但 `main.py` 未 wire |
| **运行时** | `runtime_main.py` + `rule_reallocator.py` + `health_monitor.py` + `ide_callback.py` | **有实现，部分 bug** | ~303 | ArtifactLoader 用 json 读 yaml；IDECallback 缺 zenoh |
| **实验/学习** | — | **不存在** | 0 | `app/experiment/` 目录待建 |
| **API** | `/health`, `/tasks`, `/tasks/{id}`, `/generate` | **仅 4 个端点** | ~78 | 缺 capability、experiment、boundary API |
| **配置** | `capability-ontology.yaml`, `human-profiles.yaml`, `pipeline.yaml` | **完整** | — | 缺 `proficiency_overrides`、`experiment-plan` |
| **测试** | 18 个 test_*.py | **已有框架** | — | 无 experiment 相关测试 |

### zho-ide-mvp（前端 IDE）

| 包 | 功能 | 状态 | 代码行 |
|---|---|---|---|
| `zho-node-panel` | SwimLane 泳道图 + Minimap + 实体卡片 | **完整** | ~5500 |
| `zho-task-panel` | 任务对话 + 计划审查 + BT 审批 | **完整** | ~4700 |
| `right-workflow` | BT 编辑器 + Gantt 甘特 + 流程设计 + Profiler | **完整** | ~5200 |
| `zho-performance-panel` | 仪表盘 + 图表 + 热力图 + 能力仪表 | **完整** | ~2400 |
| `zho-log-panel` | 日志聚合 | **完整** | ~1450 |
| `zho-zenoh-debugger` | Zenoh 调试（发布/订阅） | **完整** | ~2900 |
| `zho-ai` / `zho-video-panel` / `zho-ue-panel` / `zho-harmonyos` / `left-metadata` / `bottom-norm` | 各辅助面板 | **完整** | — |
| `zho-hypergraph-panel` | 超图可视化 | **不存在** | 0 |
| 实验控制 UI | 实验计划管理 / 边界可视化 | **不存在** | 0 |

### 关键差距

```
任务分配合理性                          人机能力边界求解
────────────────────────────          ──────────────────────────────
[!] proficiency 注册后不可更新          [!] app/experiment/ 不存在
[!] 人类 proficiency 硬编码 0.9        [!] 无实验数据采集
[!] 运行时不重分配（一次性 pipeline）     [!] 无学习器 (learner)
[!] edit/intervention handler 未接入   [!] 无约束 GP / 专家先验
[!] 无动态认知衰减                      [!] 无 boundary API / 可视化
[!] rule_reallocator 未与主服务集成     [!] IDE 无法查看超图
[!] ArtifactLoader 读 yaml 有 bug     [!] 无实验控制面板
[!] 无分配质量度量                      [!] allocator 不读取 optimal_x
```

---

## 1. 设计原则

1. **分配合理性是底线，边界求解是进化**
   - 先修复已知缺陷（proficiency 不可更新、硬编码 0.9、handler 未接入），确保"不学习时分配也合理"
   - 再叠加实验/学习层，从固定权重逐步过渡到数据驱动

2. **后端先行、前端跟进**
   - hmta-service 每个 Sprint 先产出 API + Zenoh topic
   - zho-ide-mvp 在后端就绪后对接，利用已有组件库（ReactFlow、dagre、recharts）快速搭建

3. **增量验证、安全回滚**
   - 每个 Sprint 有明确的验收标准和最小可演示里程碑
   - 学习结果通过 A/B 对比验证后才 apply，保留一键回滚

4. **找炸弹场景贯穿**
   - 所有功能以 [bomb-search-demo-scenario.md](./bomb-search-demo-scenario.md) 中的"2 机器狗 + 1 操作员找炸弹"为测试场景
   - 每个 Sprint 验收以该场景为基准

---

## 2. Sprint 路线图

```
                    hmta-service                          zho-ide-mvp
                    ────────────                          ──────────────

Sprint 0 (3天)     修复已知缺陷                           —
                    ├ wire edit/intervention handler
                    ├ fix ArtifactLoader yaml bug
                    ├ fix IDECallback zenoh
                    └ proficiency_overrides + fatigue

Sprint 1 (1周)     数据采集基础                           超图面板 v1
                    ├ ExperimentStore                     ├ zho-hypergraph-panel
                    ├ PerformanceCollector                ├ 全量拓扑 + dagre 布局
                    ├ capability API (/graph)             ├ 按类型着色 + 详情面板
                    ├ registry.update_proficiency         └ capability API 对接
                    └ Zenoh graph delta 推送

Sprint 2 (1周)     实验模式                               实验控制面板
                    ├ ExperimentController                ├ 实验计划表单
                    ├ allocator 实验覆写                   ├ 实验进度看板
                    ├ experiment API                      ├ 实验数据表格
                    └ 动态重分配 v1                        └ 超图面板实时更新

Sprint 3 (1~2周)   Phase A 学习                           边界可视化 v1
                    ├ BoundaryLearner 分段岭回归            ├ 边界热力图组件
                    ├ 约束 QP 求解                         ├ 决策卡片组件
                    ├ 学习结果回写超图                       ├ 学习标记高亮
                    ├ allocator 读取 optimal_x             └ 分配质量对比看板
                    └ bayesian_update 落地

Sprint 4 (2周)     Phase B GP + 演示                      边界可视化 v2 + 演示
                    ├ 约束 GP + 分类核 + 专家先验             ├ 不确定性双层热力图
                    ├ 自动实验推荐                           ├ 模式相似度矩阵
                    ├ 设备通道质量降级                       ├ 自动实验推荐面板
                    ├ 找炸弹场景全流程演示                    └ 统一 demo 仪表盘
                    └ Contextual Bandits（Phase C 预埋）
```

---

## 3. Sprint 0：修复已知缺陷（3 天）

> 目标：确保在不引入任何新模块的情况下，现有分配流程**正确且合理**。

### 3.1 接入 EditHandler / InterventionHandler

**问题**：两个 handler 代码完整（共 270 行）但 `main.py` 从未调用它们。操作员在执行阶段无法 reassign、pause、takeover。

**改动**：

| 文件 | 改动 |
|------|------|
| `main.py` | `_startup()` 中初始化 `EditHandler` 和 `InterventionHandler`，注入 `zenoh_bridge` + `engine` |
| `zenoh_bridge.py` | 确认 `subscribe()` 公共方法存在（当前只有 `_subscribe` 私有方法） |

```python
# main.py _startup() 新增
from app.execution.human_interaction.edit_handler import EditHandler
from app.execution.human_interaction.intervention_handler import InterventionHandler

_state.edit_handler = EditHandler(
    zenoh_bridge=_state.zenoh_bridge,
    engine=_state.engine,
)
_state.intervention_handler = InterventionHandler(
    zenoh_bridge=_state.zenoh_bridge,
    engine=_state.engine,
)
```

### 3.2 修复 ArtifactLoader YAML bug

**问题**：`runtime/artifact_loader.py` 用 `json.load()` 读取 `.yaml` 文件，会崩溃。

**改动**：

| 文件 | 改动 |
|------|------|
| `artifact_loader.py` | 将 `json.load()` 替换为 `yaml.safe_load()` |

### 3.3 修复 IDECallback 缺失 zenoh_bridge

**问题**：`runtime_main.py` 创建 `IDECallback` 时只传了 `ide_url`，没有传 `zenoh_bridge`，导致 Zenoh 回调不工作。

**改动**：

| 文件 | 改动 |
|------|------|
| `runtime_main.py` | 将 `zenoh_bridge` 传入 `IDECallback()` 构造函数 |

### 3.4 能力注册体系修补

这些是 [boundary-implementation-plan.md](./boundary-implementation-plan.md) 中定义的 P0/P1 问题，但即使不做边界求解，也必须修复以保证分配合理性。

| 改动项 | 文件 | 简述 |
|--------|------|------|
| `update_proficiency()` | `registry.py` | 允许外部（运行时规则 or 手动）修改 proficiency |
| `update_cognitive_profile()` | `registry.py` | 允许外部更新操作员认知基线 |
| `_resolve_proficiency()` | `effective_resolver.py` | 替代硬编码 0.9，查找 per-operator overrides |
| `proficiency_overrides` | `human-profiles.yaml` | 为 operator-01 添加逐能力覆写 |
| fatigue 调制 | `utility.py` | `compute_human_utility()` 中 accuracy/speed 受 fatigue 衰减 |

### 3.5 zenoh_bridge.subscribe() 公共化

**问题**：`EditHandler` / `InterventionHandler` 调用 `zenoh.subscribe()` 但 `ZenohBridge` 只暴露 `_subscribe` 私有方法。

**改动**：

| 文件 | 改动 |
|------|------|
| `zenoh_bridge.py` | 将 `_subscribe` 改为 `subscribe`（公共方法），或添加 `subscribe()` 包装 |

### 3.6 Sprint 0 验收标准

- [ ] `EditHandler` / `InterventionHandler` 在 startup log 中出现初始化日志
- [ ] `ArtifactLoader` 能正确加载 `runtime.yaml`
- [ ] `operator-01` 的 `approve` 能力 proficiency 为 0.95（不再统一 0.9）
- [ ] 设置 `fatigue_level=0.8` 后，`compute_human_utility()` 返回值明显下降
- [ ] 找炸弹场景中，操作员可通过 Zenoh 发送 pause/resume 干预

---

## 4. Sprint 1：数据采集 + 超图可视化（1 周）

> 后端：每次任务执行完自动产出 `(f_i, x_i, P_i)` 记录
>
> 前端：在 IDE 中查看超图拓扑

### 4.1 hmta-service

#### 4.1.1 新建 `app/experiment/` 目录

```
app/experiment/
├── __init__.py
├── store.py        ← ExperimentStore (SQLite)
└── collector.py    ← PerformanceCollector
```

详细设计参见 [boundary-implementation-plan.md Sprint 1](./boundary-implementation-plan.md)。核心要点：

| 类 | 职责 | 关键方法 |
|---|---|---|
| `ExperimentRecord` | `(f_i, x_i, P_i)` 的 Pydantic model | — |
| `ExperimentStore` | SQLite 持久化 | `save()`, `query_all()`, `count()`, `export_csv()` |
| `PerformanceCollector` | 从 allocation_trace + profiler 汇总 | `on_generation_complete()`, `on_execution_complete()` |

接入点：

| 文件 | 改动 |
|------|------|
| `main.py` → `_startup()` | 初始化 `ExperimentStore` + `PerformanceCollector`，注入 `engine` |
| `main.py` → `_run_generation()` | generation 完成后调用 `collector.on_generation_complete()` |
| `engine.py` → `_post_tick()` | 任务完成时调用 `collector.on_execution_complete()` |
| `zenoh_bridge.py` | 新增 `publish_allocation_feedback()` |
| `profiler_publisher.py` | 新增 `get_summary()` 返回汇总数据 |

#### 4.1.2 新建 `app/api/capability.py` — 超图 API

| 端点 | 用途 |
|------|------|
| `GET /api/v1/capability/graph` | 全量超图快照 |
| `GET /api/v1/capability/graph/stats` | 统计摘要（节点/边按类型分布）|
| `GET /api/v1/capability/graph/entity/{id}` | 以实体为中心的 1 跳子图 |

#### 4.1.3 Zenoh 超图推送

| 文件 | 新增方法 |
|------|---------|
| `zenoh_bridge.py` | `publish_graph_snapshot(graph_dict)` → `zho/capability/graph` |
| `zenoh_bridge.py` | `publish_graph_delta(delta)` → `zho/capability/graph/delta` |

在 `CapabilityRegistry` 的写操作（register、update_proficiency、update_device_status）完成后，自动发布 delta。

#### 4.1.4 main.py 注册路由

```python
from app.api.capability import router as capability_router
app_fastapi.include_router(capability_router)
app_fastapi.state.capability_registry = _state.capability_registry
```

### 4.2 zho-ide-mvp：`zho-hypergraph-panel`

#### 4.2.1 新建包

```
packages/zho-hypergraph-panel/
├── src/
│   ├── common/
│   │   └── protocol.ts                  # 面板 ID + 命令
│   ├── browser/
│   │   ├── hypergraph-panel-widget.tsx   # ReactWidget 主容器
│   │   ├── hypergraph-panel-contribution.ts  # ViewContribution + 命令
│   │   ├── hypergraph-panel-frontend-module.ts  # Inversify DI 绑定
│   │   ├── components/
│   │   │   ├── hypergraph-view.tsx       # ReactFlow 图渲染
│   │   │   ├── hypergraph-layout.ts      # dagre 自动布局
│   │   │   ├── hypergraph-node-types.tsx  # 按节点类型自定义渲染
│   │   │   ├── hypergraph-toolbar.tsx     # 过滤 / 布局切换 / 刷新
│   │   │   └── hypergraph-detail-panel.tsx # 选中节点/边详情
│   │   └── styles/
│   │       └── hypergraph.css
│   └── index.ts
├── package.json
└── tsconfig.json
```

#### 4.2.2 技术选型

复用已有依赖，零引入新库：

| 组件 | 技术 | 已有使用者 |
|------|------|-----------|
| 图渲染 | `@xyflow/react` | `right-workflow` (BT 编辑器) |
| 自动布局 | `@dagrejs/dagre` | `right-workflow` (BT 布局) |
| Theia 集成 | `ReactWidget` + `AbstractViewContribution` | 所有 zho-* 包 |

#### 4.2.3 数据流

```
                    初次加载 / 手动刷新
┌─────────────┐   GET /api/v1/capability/graph   ┌────────────────────┐
│   Frontend   │ ◄──────────────────────────────── │   HMTA Service     │
│  ReactFlow   │                                   │  CapabilityRegistry│
│              │   zho/capability/graph/delta       │                    │
│              │ ◄═══════════════════════════════ │  (Zenoh push)      │
└─────────────┘        (实时增量更新)               └────────────────────┘
```

#### 4.2.4 节点视觉规范

| 种类 | 颜色 | 图标 | 宽度 |
|------|------|------|------|
| entity | `#4A90D9` 蓝 | 机器人/人 | 180px |
| capability | `#7B61FF` 紫 | 闪电 | 160px |
| device | `#F5A623` 橙 | 设备 | 140px |
| channel | `#50E3C2` 青 | 信号 | 130px |
| task | `#E85D75` 红 | 任务 | 160px |

#### 4.2.5 注册到 IDE

`applications/electron/package.json` 和 `applications/browser/package.json` 中添加 `zho-hypergraph-panel` 依赖。

### 4.3 Sprint 1 验收标准

**后端**：
- [ ] 跑一次 generate → execute 后，`data/experiments.db` 出现记录
- [ ] 记录含完整 `f_i`（6 特征 + 认知切换）、`x_i`（模式 + 介入度）、`P_i`（P_obj + safety）
- [ ] `GET /api/v1/capability/graph` 返回正确的超图 JSON
- [ ] `GET /api/v1/capability/graph/entity/operator-01` 返回操作员子图

**前端**：
- [ ] IDE 中可打开 "HyperGraph 超图" 面板
- [ ] 注册 2 机器狗 + 1 操作员后，图中显示完整拓扑（entity → capability, entity → device → channel）
- [ ] 节点按类型着色，点击显示 attrs 详情
- [ ] 布局切换（TB/LR）、类型过滤正常

---

## 5. Sprint 2：实验模式 + 实验控制面板（1 周）

> 后端：可指定"这次任务用什么分配策略"
>
> 前端：实验计划管理 UI + 动态重分配可视化

### 5.1 hmta-service

#### 5.1.1 新建 `app/experiment/controller.py`

| 类 | 职责 |
|---|---|
| `ExperimentPlan` | 实验计划（含 trials 列表）|
| `ExperimentTrial` | 单次实验配置（forced_collaboration, forced_bt_pattern, forced_x）|
| `ExperimentController` | 计划管理 + 覆写查询 |

#### 5.1.2 allocator.py 实验模式接入

在子任务循环 Step 1 之前插入检查：

```python
# Step 0: 实验模式覆写
experiment_override = None
if experiment_controller:
    experiment_override = experiment_controller.get_override_for_subtask(subtask)
if experiment_override:
    actual_collab = experiment_override["collaboration"]
    bt_pattern = experiment_override["bt_pattern"]
    # 正常评分照跑（记录到 trace），但最终结果被覆写
```

#### 5.1.3 新建 `app/api/experiment.py`

| 端点 | 用途 |
|------|------|
| `POST /api/v1/experiment/plan` | 上传实验计划 |
| `GET /api/v1/experiment/status` | 当前实验进度 |
| `GET /api/v1/experiment/data` | 查询实验数据 |
| `POST /api/v1/experiment/export` | 导出 CSV |

#### 5.1.4 动态重分配 v1

当前分配是 generation 阶段一次性完成，execution 期间条件变化不触发重分配。

| 文件 | 改动 |
|------|------|
| `engine.py` | 在 `_post_tick()` 中检测关键状态变化（实体离线、battery < 阈值、认知过载）|
| `main.py` | 新增 `_on_reallocation_trigger()` 回调 |
| `allocator.py` | 新增 `reallocate_subtask()` 方法，对单个子任务重新评分 |
| `rule_reallocator.py` | 集成到主服务（当前在 `runtime/` 中独立存在）|

**重分配触发条件**：

| 触发 | 来源 | 动作 |
|------|------|------|
| 机器人离线 / battery < 15% | `_on_entity_state()` | 该机器人的所有活跃子任务重新分配 |
| 操作员 cognitive_load > 0.9 | `_on_entity_state()` | 降级该操作员监督的子任务到 task_based |
| 子任务连续失败 2 次 | `engine._post_tick()` | 重新评分 + 可能换机器人 |
| 设备离线 | `update_device_status()` | 重新推导能力 → 可能丧失 proxy/partner 模式 |

**安全约束**：重分配不得在高风险子任务执行中途触发（仅在 IDLE/RUNNING 之间的安全检查点）。

#### 5.1.5 分配质量度量

新增 `app/capability/allocation_metrics.py`：

```python
@dataclass
class AllocationQualityMetrics:
    coverage_ratio: float       # 成功分配的子任务占比
    avg_score: float            # 平均分配评分
    attention_utilization: float # 注意力预算使用率
    reallocation_count: int     # 重分配次数
    human_idle_ratio: float     # 人类空闲时间占比
    robot_idle_ratio: float     # 机器人空闲时间占比
    mode_distribution: dict     # 各协作模式使用分布

def compute_allocation_quality(
    allocation_trace: list[dict],
    profiler_data: dict,
) -> AllocationQualityMetrics: ...
```

通过 Zenoh 发布到 `zho/allocation/{task_id}/quality`，供前端性能面板消费。

### 5.2 zho-ide-mvp：实验控制面板

#### 5.2.1 扩展 `zho-performance-panel`

在现有性能面板包中新增实验相关视图（不创建新包，复用已有的仪表盘布局系统）：

| 组件 | 功能 |
|------|------|
| `ExperimentPlanForm` | 上传/编辑实验计划（调用 `POST /api/v1/experiment/plan`）|
| `ExperimentProgressBoard` | 当前实验进度（已完成/剩余 trials，实时刷新）|
| `ExperimentDataTable` | 实验数据表格（f, x, P 三元组，支持排序/筛选/导出）|
| `AllocationQualityCard` | 分配质量指标卡片（coverage, avg_score, mode_distribution）|

#### 5.2.2 超图面板增强

| 增强 | 说明 |
|------|------|
| Zenoh delta 实时刷新 | 订阅 `zho/capability/graph/delta`，增量合并到 ReactFlow state |
| 设备状态变化可视 | 设备离线时节点变灰，`provides` 边消失 |
| 实验覆写标注 | 实验模式下，forced_x 以虚线标注在相关边上 |

### 5.3 Sprint 2 验收标准

**后端**：
- [ ] POST 实验计划后，后续 generate 请求使用强制分配
- [ ] 同一找炸弹任务跑 3 种策略（autonomous / approve / plan），experiments.db 中有 3 条记录
- [ ] 机器人离线后 30s 内触发重分配，受影响子任务转移到另一机器人
- [ ] `GET /api/v1/experiment/status` 返回当前进度

**前端**：
- [ ] 性能面板中出现"实验控制"标签页
- [ ] 可通过表单上传实验计划
- [ ] 实验数据表格显示 f_i / x_i / P_i 列
- [ ] 超图面板实时反映设备离线（节点变灰）

---

## 6. Sprint 3：Phase A 学习 + 边界可视化 v1（1~2 周）

> 后端：用积累数据学出第一版能力边界
>
> 前端：边界热力图 + 分配质量对比

### 6.1 hmta-service

#### 6.1.1 新建 `app/experiment/learner.py`

| 方法 | 功能 |
|------|------|
| `fit_piecewise_linear()` | 对 5 个离散模式段分别做岭回归 |
| `suggest_optimal_x_constrained()` | 约束 QP 求解安全约束下的最优 x |
| `predict()` | 给定 (f, x, mode_idx) 预测绩效 |
| `write_back_to_graph()` | 将 optimal_x, proficiency, 认知画像回写超图 |
| `export_weights()` | 导出学到的权重，兼容 ontology YAML |
| `get_boundary_equation()` | 提取人可读的边界方程 |

详细实现参见 [boundary-implementation-plan.md Sprint 3](./boundary-implementation-plan.md)。

新增依赖（`pyproject.toml`）：

```toml
"scikit-learn>=1.5.0",
"numpy>=1.26.0",
"cvxpy>=1.5.0",
```

#### 6.1.2 实现 `bayesian_update()`

将 `utility.py` 中的占位函数对接到 learner：

```python
def bayesian_update(weights, performance_history):
    store = ExperimentStore()
    if store.count() < 15:
        return dict(weights)
    learner = BoundaryLearner(store)
    result = learner.fit_piecewise_linear()
    if result.overall_r_squared < 0.3:
        return dict(weights)
    return learner.export_weights()
```

#### 6.1.3 allocator 读取 optimal_x

分配评分时，如果 `has_capability` 边上已有 `optimal_x` 且置信度 > 0.5，使用学到的最优介入度：

```python
edge = graph.edges.get(f"hc_{entity_id}_{canonical}")
if edge and "optimal_x" in edge.attrs:
    learned_x = edge.attrs["optimal_x"]
    confidence = edge.attrs.get("optimal_x_confidence", 0.0)
    if confidence > 0.5:
        collab, bt_pattern = _x_to_collaboration_mode(learned_x)
```

#### 6.1.4 新增 API

| 端点 | 用途 |
|------|------|
| `POST /api/v1/experiment/learn` | 手动触发学习，返回 PiecewiseLinearResult |
| `GET /api/v1/experiment/boundary` | 返回边界方程 + 热力图数据 |
| `POST /api/v1/experiment/apply` | 将学习结果写回 YAML 并热加载 |
| `GET /api/v1/experiment/boundary/heatmap` | 返回指定特征维度的热力图矩阵 |

#### 6.1.5 学习结果回写流程

```
ExperimentStore (SQLite)
       │
       ▼
BoundaryLearner.fit_piecewise_linear()
       │
       ├──► PiecewiseLinearResult (模型结果)
       │
       ├──► write_back_to_graph(registry)
       │       ├ update_proficiency()        → has_capability 边权重
       │       ├ edge.attrs["optimal_x"]     → 最优介入度
       │       └ update_cognitive_profile()  → 操作员基线
       │
       └──► write_back_to_ontology(yaml_path)
               └ 更新 capability-ontology.yaml 权重
```

### 6.2 zho-ide-mvp：边界可视化 v1

#### 6.2.1 扩展 `zho-performance-panel`

| 组件 | 功能 | 数据源 |
|------|------|--------|
| `BoundaryHeatmap` | complexity × urgency 热力图，z 轴为 optimal_x | `GET /boundary/heatmap` |
| `DecisionCard` | 给定任务特征，显示"建议协作模式 + 预测绩效 + 安全约束" | `POST /boundary` with features |
| `AllocationComparisonView` | 固定权重 vs 学习权重的分配结果对比表 | `POST /experiment/learn` |
| `BoundaryEquationDisplay` | 人可读的边界方程渲染 | `GET /boundary` |

使用已有的 `recharts` 库渲染热力图和对比图表。

#### 6.2.2 超图面板增强

| 增强 | 说明 |
|------|------|
| 学习标记 | `has_capability` 边有 `optimal_x` 时，金色高亮 + 标注数值 |
| Proficiency 历史 | 详情面板展示 `proficiency_history` 折线趋势 |
| 置信度透明度 | 边透明度映射 `optimal_x_confidence`，低置信度更透明 |

### 6.3 Sprint 3 验收标准

**后端**：
- [ ] 积累每段 10+ 条记录后，`POST /experiment/learn` 返回 `PiecewiseLinearResult`
- [ ] 每段有独立边界方程，如："complexity > 0.55 时建议人参与"
- [ ] 约束 QP 的 `optimal_x` 满足 `safety_score ≥ T_safety`
- [ ] `write_back_to_graph()` 后超图 `has_capability` 边包含 `optimal_x`
- [ ] allocator 读取 `optimal_x` 后，找炸弹场景中高置信度假目标自动 autonomous 处理

**前端**：
- [ ] 热力图渲染 complexity × urgency 下的 optimal_x 分布
- [ ] 超图面板中已学习的边金色高亮
- [ ] 决策卡片正确显示建议模式和安全约束状态

---

## 7. Sprint 4：Phase B GP + 全流程演示（2 周）

> 后端：约束 GP 精细求解非线性边界，自动推荐实验
>
> 前端：不确定性热力图 + 统一演示仪表盘

### 7.1 hmta-service

#### 7.1.1 扩展 learner.py — 约束 GP

| 方法 | 功能 |
|------|------|
| `fit_constrained_gp()` | 双 GP (GP_obj + GP_safety)，约束贝叶斯优化 |
| `_build_expert_mean_function()` | 从 ontology YAML + Phase A 结果构造先验均值 |
| `_build_mixed_kernel()` | Matern(连续) × Categorical(模式) × RBF(操作员状态) |
| `suggest_next_experiment()` | 约束采集函数 EI(P_obj) × Pr[Safety ≥ T] |
| `get_boundary_surface()` | 安全可行域内的边界曲面数据 |
| `get_uncertainty_map()` | 绩效不确定性 + 安全不确定性双层热力图 |
| `get_mode_similarity_matrix()` | 分类核学到的 5×5 模式相似度矩阵 |

新增依赖：

```toml
"botorch>=0.12.0",
"gpytorch>=1.13.0",
```

#### 7.1.2 设备通道质量降级

| 文件 | 改动 |
|------|------|
| `registry.py` | `_channel_quality()` 根据设备 battery/status 计算通道质量 |
| `registry.py` | `provides` 边权重动态化（不再固定 1.0）|
| `effective_resolver.py` | `_channel_weighted_proficiency()` 通道质量加权到能力评分 |
| `update_device_status()` | 触发 provides 边权重刷新 |

#### 7.1.3 ExperimentController 自动模式

```python
def enable_auto_mode(self, learner, safety_threshold=0.95):
    # 1. learner.suggest_next_experiment(safety_threshold)
    # 2. safety_probability ≥ 0.9 → 自动执行
    # 3. safety_probability < 0.9 → 标记"需人工确认" + Zenoh 通知
    # 4. 将建议转化为 forced_mode_idx + forced_x 覆写
```

#### 7.1.4 找炸弹场景全流程演示

基于 [bomb-search-demo-scenario.md](./bomb-search-demo-scenario.md) 实现完整演示：

| 步骤 | 动作 | 涉及模块 |
|------|------|---------|
| 1. 注册实体 | 2 dog + 1 operator → 超图构建 | registry, effective_resolver |
| 2. 任务分解 | "找炸弹" → 4 子任务（区域搜索、可疑物初判、威胁确认、排爆） | task_planner |
| 3. 策略 A 执行 | 固定"装前人后"策略 | allocator (normal mode) |
| 4. 数据采集 | 执行结果 → experiments.db | collector |
| 5. 策略 C 执行 | 实验模式覆写，动态调整 | allocator (experiment mode) |
| 6. 数据采集 | 更多执行结果 | collector |
| 7. 学习 | fit_piecewise_linear() / fit_constrained_gp() | learner |
| 8. 应用 | write_back_to_graph() → allocator 自动使用 optimal_x | learner → registry → allocator |
| 9. 验证 | 再次执行，观察分配是否更优 | 全链路 |

### 7.2 zho-ide-mvp：边界可视化 v2 + 演示仪表盘

#### 7.2.1 新增组件

| 组件 | 功能 |
|------|------|
| `UncertaintyHeatmap` | 双层热力图：绩效不确定性 + 安全不确定性 |
| `ModeSimilarityMatrix` | 5×5 模式相似度矩阵（协作模式两两相似度）|
| `ExperimentSuggestionCard` | 自动实验推荐卡片（建议模式 + 安全概率 + 预期收益）|
| `DemoScenarioDashboard` | 找炸弹场景统一仪表盘，集成所有可视化 |

#### 7.2.2 超图面板最终增强

| 增强 | 说明 |
|------|------|
| 设备降级可视 | `provides` 边颜色渐变：1.0 绿色 → 0.3 红色 |
| 安全约束叠加 | 不安全区域以红色阴影覆盖 |
| 实验状态叠加 | 自动模式下，建议的 forced_x 以虚线标注 |

#### 7.2.3 DemoScenarioDashboard 布局

```
┌──────────────────────────────────────────────────────────────────┐
│                    找炸弹场景演示仪表盘                            │
├──────────────────────┬───────────────────────────────────────────┤
│  策略对比表格          │  实时超图（右半）                           │
│  A: 固定策略           │  ┌─────────────────────────────────┐     │
│  B: 全自主             │  │  [dog1] ──detect──►[可疑物初判]   │     │
│  C: 算法动态           │  │  [dog2] ──detect──►[区域搜索]     │     │
│                       │  │  [op-01] ──approve──►...         │     │
│  指标对比:             │  └─────────────────────────────────┘     │
│  ┌──────┬──┬──┬──┐   │                                         │
│  │指标  │A │B │C │   ├───────────────────────────────────────────┤
│  │总时间│5m│3m│3.5m│  │  边界热力图        │  决策卡片              │
│  │人审批│5 │0 │2  │  │  complexity × x    │  当前子任务:           │
│  │安全 │✓│✗│✓ │  │  → optimal_x 颜色  │  建议: partner         │
│  │...  │  │  │   │  │                   │  安全: 0.97 ✓         │
│  └──────┴──┴──┴──┘   │                   │  预测绩效: 0.84        │
└──────────────────────┴───────────────────┴───────────────────────┘
```

### 7.3 Sprint 4 验收标准

**后端**：
- [ ] 约束 GP 拟合后，边界曲面仅在安全可行域内导出
- [ ] `suggest_next_experiment()` 返回的建议满足 `safety_probability ≥ 0.9`
- [ ] 分类核 5×5 模式相似度矩阵可导出
- [ ] 专家先验生效：零数据区域 GP 回退到 ontology 权重
- [ ] 设备电量降至 20% 时，`provides` 边权重降为 0.7
- [ ] 找炸弹场景：策略 A vs 策略 C 量化对比显示 C 在效率和安全上更优

**前端**：
- [ ] 不确定性双层热力图可渲染
- [ ] 模式相似度矩阵可视化
- [ ] 演示仪表盘完整展示找炸弹场景的三策略对比
- [ ] 超图面板设备降级可视化（边颜色渐变）

---

## 8. 跨 Sprint 关注项

### 8.1 任务分配合理性保障矩阵

下表追踪所有"确保分配合理"的措施在各 Sprint 的进展：

| 保障措施 | Sprint 0 | Sprint 1 | Sprint 2 | Sprint 3 | Sprint 4 |
|---------|----------|----------|----------|----------|----------|
| **基础正确性** | | | | | |
| proficiency 可更新 | ✅ 实现 | 接入 collector | — | learner 回写 | GP 回写 |
| 人类 proficiency 个性化 | ✅ overrides | — | — | learner 更新 | 通道加权 |
| fatigue 调制 | ✅ utility | — | — | learner 更新基线 | — |
| handler 接入 | ✅ wire | — | — | — | — |
| **运行时自适应** | | | | | |
| 动态重分配 | — | — | ✅ v1 | 基于 optimal_x | 基于 GP |
| 设备降级联动 | — | — | 状态变灰 | — | ✅ 通道质量 |
| 认知过载降级 | ✅ fatigue | — | ✅ 触发重分配 | learner 优化阈值 | — |
| **数据驱动进化** | | | | | |
| 实验数据采集 | — | ✅ | ✅ | ✅ | ✅ |
| 固定权重优化 | — | — | — | ✅ 岭回归 | ✅ GP |
| 边界自动求解 | — | — | — | ✅ 分段线性 | ✅ 约束 GP |
| 学习结果回写 | — | — | — | ✅ 超图 | ✅ 超图 + YAML |
| **可观测性** | | | | | |
| 超图拓扑可视 | — | ✅ | 实时更新 | 学习高亮 | 降级可视 |
| 分配质量度量 | — | — | ✅ metrics | 对比看板 | — |
| 边界可视化 | — | — | — | ✅ 热力图 | ✅ 不确定性 |

### 8.2 文件变更总览

```
hmta-service/
├── app/
│   ├── experiment/                          ← Sprint 1~4: 全新目录
│   │   ├── __init__.py
│   │   ├── store.py                         ← Sprint 1
│   │   ├── collector.py                     ← Sprint 1
│   │   ├── controller.py                    ← Sprint 2
│   │   └── learner.py                       ← Sprint 3~4
│   │
│   ├── api/
│   │   ├── health.py                        (不变)
│   │   ├── capability.py                    ← Sprint 1: 超图 API
│   │   └── experiment.py                    ← Sprint 2: 实验 API
│   │
│   ├── capability/
│   │   ├── registry.py                      ← Sprint 0: +update_proficiency/cognitive
│   │   │                                       Sprint 4: +_channel_quality
│   │   ├── effective_resolver.py            ← Sprint 0: +_resolve_proficiency
│   │   │                                       Sprint 4: +_channel_weighted_proficiency
│   │   ├── allocator.py                     ← Sprint 2: 实验覆写 + 重分配
│   │   │                                       Sprint 3: 读取 optimal_x
│   │   ├── utility.py                       ← Sprint 0: fatigue 调制
│   │   │                                       Sprint 3: bayesian_update 落地
│   │   ├── allocation_metrics.py            ← Sprint 2: 分配质量度量
│   │   ├── hypergraph.py                    (不变)
│   │   └── ontology.py                      (不变)
│   │
│   ├── execution/
│   │   ├── engine.py                        ← Sprint 1: _post_tick 通知 collector
│   │   │                                       Sprint 2: 重分配触发检测
│   │   ├── human_interaction/
│   │   │   ├── edit_handler.py              (不变 — Sprint 0 接入)
│   │   │   └── intervention_handler.py      (不变 — Sprint 0 接入)
│   │   └── trace/
│   │       └── profiler_publisher.py        ← Sprint 1: +get_summary()
│   │
│   ├── runtime/
│   │   ├── artifact_loader.py               ← Sprint 0: json→yaml 修复
│   │   ├── runtime_main.py                  ← Sprint 0: IDECallback+zenoh 修复
│   │   └── rule_reallocator.py              ← Sprint 2: 集成到主服务
│   │
│   ├── main.py                              ← Sprint 0: wire handlers
│   │                                           Sprint 1: collector + capability API
│   │                                           Sprint 2: experiment API + 重分配
│   ├── zenoh_bridge.py                      ← Sprint 0: subscribe() 公共化
│   │                                           Sprint 1: +publish_feedback/graph
│   └── schemas/
│       └── api.py                           ← Sprint 2: +实验 schema
│
├── configs/
│   ├── capability-ontology.yaml             (Sprint 3: 学习结果更新)
│   ├── human-profiles.yaml                  ← Sprint 0: +proficiency_overrides
│   └── experiment-plan-phase-a.yaml         ← Sprint 2: 实验计划
│
├── data/
│   └── experiments.db                       ← Sprint 1: SQLite 自动创建
│
├── pyproject.toml                           ← Sprint 3: +scikit-learn, cvxpy
│                                               Sprint 4: +botorch, gpytorch
└── tests/
    ├── test_store.py                        ← Sprint 1
    ├── test_collector.py                    ← Sprint 1
    ├── test_registry_updates.py             ← Sprint 0~1
    ├── test_allocation_metrics.py           ← Sprint 2
    ├── test_controller.py                   ← Sprint 2
    ├── test_reallocation.py                 ← Sprint 2
    └── test_learner.py                      ← Sprint 3~4

zho-ide-mvp/packages/
├── zho-hypergraph-panel/                    ← Sprint 1: 全新包
│   ├── src/
│   │   ├── common/protocol.ts
│   │   ├── browser/
│   │   │   ├── hypergraph-panel-widget.tsx
│   │   │   ├── hypergraph-panel-contribution.ts
│   │   │   ├── hypergraph-panel-frontend-module.ts
│   │   │   ├── components/
│   │   │   │   ├── hypergraph-view.tsx
│   │   │   │   ├── hypergraph-layout.ts
│   │   │   │   ├── hypergraph-node-types.tsx
│   │   │   │   ├── hypergraph-toolbar.tsx
│   │   │   │   └── hypergraph-detail-panel.tsx
│   │   │   └── styles/hypergraph.css
│   │   └── index.ts
│   ├── package.json
│   └── tsconfig.json
│
├── zho-performance-panel/                   ← Sprint 2~4: 扩展
│   └── src/browser/components/
│       ├── experiment-plan-form.tsx          ← Sprint 2
│       ├── experiment-progress-board.tsx     ← Sprint 2
│       ├── experiment-data-table.tsx         ← Sprint 2
│       ├── allocation-quality-card.tsx       ← Sprint 2
│       ├── boundary-heatmap.tsx             ← Sprint 3
│       ├── decision-card.tsx                ← Sprint 3
│       ├── allocation-comparison-view.tsx   ← Sprint 3
│       ├── boundary-equation-display.tsx    ← Sprint 3
│       ├── uncertainty-heatmap.tsx          ← Sprint 4
│       ├── mode-similarity-matrix.tsx       ← Sprint 4
│       ├── experiment-suggestion-card.tsx   ← Sprint 4
│       └── demo-scenario-dashboard.tsx      ← Sprint 4
│
└── applications/
    ├── electron/package.json               ← Sprint 1: +zho-hypergraph-panel
    └── browser/package.json                ← Sprint 1: +zho-hypergraph-panel
```

### 8.3 风险与降级策略

| 风险 | 概率 | 影响 | 降级方案 |
|------|------|------|---------|
| 实验数据不足 | 中 | Phase A 无法收敛 | 专家先验兜底；先对单一任务类型学习 |
| 分段数据不均（某模式段 < 5） | 中 | 该段回归不可靠 | 合并相邻段；补充定向实验 |
| GP 拟合耗时过长 | 低 | Phase B 不可用 | 用 skopt 替代 botorch；限制训练数据量 |
| 学习权重导致分配退化 | 中 | 系统表现变差 | A/B 对比验证后再 apply；一键回滚到固定权重 |
| 约束 GP 过度保守 | 中 | 安全约束排除大量可行区域 | 逐步放宽 T_safety；增加安全区域探索 |
| 动态重分配引入竞态 | 中 | 执行中途状态不一致 | 安全检查点机制；GIL + _update_lock |
| 前端性能（大超图渲染） | 低 | ReactFlow 卡顿 | 限制显示节点数；开启 virtualization |
| 认知切换开销难量化 | 中 | δ_i 系数不显著 | 先用 Jaccard 近似；后续引入主观评分 |
| handler 接入后兼容性 | 低 | 已有执行流程受影响 | 通过 flag 开关控制，默认向后兼容 |

### 8.4 最小可演示里程碑

| 里程碑 | Sprint | 能演示什么 | 涉及 |
|--------|--------|-----------|------|
| **M0: 分配正确** | Sprint 0 | "不同操作员同一能力评分不同；疲劳时分配倾向降低人参与" | hmta |
| **M1: 数据可见** | Sprint 1 | "跑一次任务后打开 SQLite，看到完整 (f, x, P) 记录" | hmta |
| **MV: 超图可视** | Sprint 1 | "IDE 面板中看到实体→能力→设备→通道完整拓扑" | ide |
| **M2: 对比可做** | Sprint 2 | "同一找炸弹任务 3 种策略跑完，CSV 对比绩效差异" | hmta + ide |
| **M2.5: 自适应** | Sprint 2 | "机器狗离线后 30s 内自动重分配到另一狗" | hmta |
| **M3: 边界可算** | Sprint 3 | "API 返回: 'complexity > 0.55 时建议人参与'" | hmta |
| **M3.5: 闭环** | Sprint 3 | "学习后超图自动更新 optimal_x，下次分配用学习结果" | hmta + ide |
| **M4: 全景演示** | Sprint 4 | "找炸弹场景三策略对比 + 热力图 + 自动实验推荐" | hmta + ide |

### 8.5 工作量估算

| Sprint | hmta-service (人天) | zho-ide-mvp (人天) | 可并行 |
|--------|--------------------|--------------------|--------|
| Sprint 0 | 2~3 | — | — |
| Sprint 1 | 3~4 | 3~4 | ✅ 后端 API + 前端面板并行 |
| Sprint 2 | 4~5 | 3~4 | ✅ 实验 API + 实验 UI 并行 |
| Sprint 3 | 5~7 | 3~4 | ✅ learner + 热力图并行 |
| Sprint 4 | 7~10 | 4~5 | ✅ GP + 演示仪表盘并行 |
| **总计** | **21~29** | **13~17** | |

> 如果后端和前端由不同开发者并行，整体约 4~6 周可完成。
> 单人开发约 6~9 周。

---

## 9. 依赖关系图

```
Sprint 0 ──────► Sprint 1 ──────► Sprint 2 ──────► Sprint 3 ──────► Sprint 4
(修复基础)       (数据采集)       (实验模式)       (线性学习)       (GP + 演示)
    │               │               │               │               │
    │               │               │               │               │
    ▼               ▼               ▼               ▼               ▼
 [分配正确]    [超图面板 v1]  [实验控制面板]   [边界热力图]    [演示仪表盘]
                                    │               │               │
                                    ▼               ▼               ▼
                            [重分配 v1]     [allocator 读      [自动实验]
                                           optimal_x]
```

**关键依赖**：
- Sprint 1 的 `ExperimentStore` 是 Sprint 2~4 的基础
- Sprint 0 的 `update_proficiency()` 是 Sprint 3 回写的前提
- 超图面板 (Sprint 1) 可与后端 Sprint 1 并行开发
- Sprint 3 的 `PiecewiseLinearResult` 是 Sprint 4 `OntologyExpertMean` 的输入

---

## 10. 找炸弹场景贯穿验证

每个 Sprint 结束时，用找炸弹场景验证：

| Sprint | 场景验证内容 |
|--------|-------------|
| Sprint 0 | operator-01 的 approve 能力 0.95，path_planning 0.7 → 分配倾向让 operator 审批而非规划路径 |
| Sprint 1 | 2 dog + 1 op 注册后超图可视；执行一次找炸弹后 experiments.db 有 4 条子任务记录 |
| Sprint 2 | 策略 A（固定"装前人后"）跑 3 次 + 策略 C（人审批仅限低置信度）跑 3 次，数据可导出对比 |
| Sprint 3 | 学习后 allocator 自动对高置信度检测结果选 autonomous，低置信度选 partner |
| Sprint 4 | GP 边界曲面展示"置信度 > 0.8 时 optimal_x ≈ 0"，"risk 高时 optimal_x ≈ 0.65" |
