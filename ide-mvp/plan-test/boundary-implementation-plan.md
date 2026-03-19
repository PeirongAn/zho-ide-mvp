# 人机能力边界求解 — 落地实施方案

> 基于 [human-machine-capability-boundary.md](./human-machine-capability-boundary.md) 的理论方案
>
> 目标：4 个 Sprint，从"能收数据"到"能出边界"

---

## 0. 现有基础设施盘点

先搞清楚**哪些已经有了，哪些要新建**。

### 已就绪（直接可用）

| 模块 | 文件 | 提供什么 |
|------|------|---------|
| `allocation_trace` | `allocator.py` L457~L464 | 每个子任务的候选列表、评分、选中实体、协作模式 |
| `ProfilerPublisher` | `trace/profiler_publisher.py` | 每个 BT 叶节点的 started_at / ended_at / duration_ms / status |
| `SnapshotPublisher` | `trace/snapshot_publisher.py` | 每 tick 所有节点状态 |
| `BlackboardSync` | `blackboard_sync.py` | 实体运行态同步到 Blackboard（battery, position, state） |
| 人类状态上报 | `zho/entity/{id}/state` | cognitive_load, fatigue_level, current_task_count, device_status |
| `bayesian_update()` | `utility.py` L161 | 占位函数，签名已定义 |
| `AllocationFeedbackV2` | `allocation.proto` | Proto 消息已定义 |
| `ZenohBridge` | `zenoh_bridge.py` | 完整的 pub/sub 基础设施 |
| `GenerationState` | `state.py` | 已含 allocation_trace 字段 |
| `_post_tick` 钩子 | `engine.py` L169 | 根节点 SUCCESS/FAILURE 时触发 |

### 需要新建

| 模块 | 要做什么 | Sprint |
|------|---------|--------|
| `ExperimentStore` | 持久化 (f, x, P) 三元组 | Sprint 1 |
| `PerformanceCollector` | 任务完成后汇总绩效指标 | Sprint 1 |
| `ExperimentController` | 实验计划管理 + 强制分配 | Sprint 2 |
| Allocator 实验模式 | 接受 forced_x 覆写 | Sprint 2 |
| `BoundaryLearner` | 岭回归 / GP / Bandit | Sprint 3~4 |
| Feedback 发布 | ZenohBridge 增加 publish_feedback | Sprint 1 |

### 需要改进（能力注册体系）

当前能力注册体系有 5 个短板，不改的话边界求解器学到的结果无处落地：

| 问题 | 现状 | 影响 | 优先级 | Sprint |
|------|------|------|--------|--------|
| 机器人 proficiency 不可更新 | `registry.py` 注册时写入，之后不变 | 学到的绩效无法反哺到超图边权重 | **P0** | Sprint 1 |
| 人类 proficiency 硬编码 0.9 | `effective_resolver.py` `_BASE_PROFICIENCY = 0.9` | 所有人类所有能力评分相同，无法区分个体差异 | **P0** | Sprint 1 |
| 认知画像是静态配置 | `human-profiles.yaml` 写死 `decision_accuracy`、`avg_response_sec` | 操作员状态变化后，分配器仍用旧数据 | **P1** | Sprint 1~2 |
| `has_capability` 边缺少学习字段 | 边 attrs 无存储"最优介入度"的位置 | 学到的边界无处持久化到超图 | **P1** | Sprint 3 |
| 设备→通道影响是二值的 | `provides` 边权重恒为 1.0 | 设备降级（低电量）不影响能力评分 | **P2** | Sprint 3~4 |

下面逐一展开改进方案。

#### 问题 1：机器人 proficiency 注册后不可更新（P0）

**现状**：`registry.py` L120~L131，注册时一次写入 `has_capability` 边权重，之后不再变化：

```python
# registry.py L120-121
mode_raw = cap_data.get("mode", "autonomous")
prof = float(cap_data.get("proficiency", 1.0))
```

**改进**：`CapabilityRegistry` 新增 `update_proficiency()` 方法，供 learner 回写学习结果：

```python
def update_proficiency(
    self, entity_id: str, capability_id: str, new_prof: float,
) -> None:
    canonical = resolve_alias(capability_id)
    edge_id = f"hc_{entity_id}_{canonical}"
    edge = self._graph.edges.get(edge_id)
    if edge:
        old = edge.weight
        edge.weight = new_prof
        edge.attrs.setdefault("proficiency_history", []).append({
            "value": old, "updated_at": __import__("time").time(),
        })
```

**改动位置**：`app/capability/registry.py`，在 `query_entities_for_capability()` 之前新增方法。

#### 问题 2：人类 proficiency 硬编码为 0.9（P0）

**现状**：`effective_resolver.py` L36，所有人类所有能力共享同一个固定值：

```python
# effective_resolver.py L36
_BASE_PROFICIENCY: float = 0.9
```

L99~L103 写入 `has_capability` 时直接使用该常量：

```python
graph.add_edge(HEdge(
    id=edge_id,
    kind="has_capability",
    nodes=frozenset([entity_id, canonical]),
    weight=self._BASE_PROFICIENCY,   # 所有人、所有能力都是 0.9
    ...
))
```

**改进**：

1. 在 `human-profiles.yaml` 中为每个操作员增加 `proficiency_overrides`：

```yaml
operator-01:
  # ...existing fields...
  proficiency_overrides:
    approve: 0.95
    path_planning: 0.7
    observe: 0.85
```

2. `EffectiveCapabilityResolver` 在写入边权重时查找覆写值，回退到 base：

```python
def _resolve_proficiency(
    self, entity_id: str, capability_id: str, graph: HyperGraph,
) -> float:
    entity_node = graph.nodes.get(entity_id)
    if not entity_node:
        return self._BASE_PROFICIENCY
    overrides = entity_node.attrs.get("proficiency_overrides", {})
    return float(overrides.get(capability_id, self._BASE_PROFICIENCY))
```

3. 同时复用问题 1 的 `update_proficiency()` 让 learner 能回写人类的能力评分。

**改动位置**：`app/capability/effective_resolver.py` + `configs/human-profiles.yaml`

#### 问题 3：认知画像是静态配置（P1）

**现状**：`human-profiles.yaml` 中的 `cognitive_profile`（`decision_accuracy`、`avg_response_sec`、`max_concurrent_tasks`）在注册时写入 entity node attrs，之后仅由 `zho/entity/{id}/state` 更新 `cognitive_load` 和 `fatigue_level`，但不更新核心认知参数。

人类 utility 计算（`utility.py` L125~L131）直接从 entity attrs 取值：

```python
accuracy = entity.attrs.get("decision_accuracy", 0.8)
speed = _normalise_response_speed(entity.attrs.get("avg_response_sec", 10.0))
```

**改进**：

1. **实时认知衰减**：在 `compute_human_utility()` 中引入 fatigue 对 accuracy / speed 的调制：

```python
raw_accuracy = entity.attrs.get("decision_accuracy", 0.8)
fatigue = entity.attrs.get("fatigue_level", 0.0)
accuracy = raw_accuracy * (1.0 - 0.3 * fatigue)  # fatigue=1 时准确率降 30%

raw_response = entity.attrs.get("avg_response_sec", 10.0)
speed = _normalise_response_speed(raw_response * (1.0 + 0.5 * fatigue))
```

2. **Learner 回写基线画像**：通过实验数据，更新 `decision_accuracy` 和 `avg_response_sec` 的基线值：

```python
# CapabilityRegistry 新增
def update_cognitive_profile(
    self, entity_id: str, updates: dict[str, float],
) -> None:
    node = self._graph.nodes.get(entity_id)
    if node and node.kind == "entity":
        cog = node.attrs.get("cognitive_profile", {})
        cog.update(updates)
        node.attrs["cognitive_profile"] = cog
        for k, v in updates.items():
            node.attrs[k] = v  # 同步到扁平 attrs
```

**改动位置**：`app/capability/utility.py` + `app/capability/registry.py`

#### 问题 4：`has_capability` 边缺少学习字段（P1）

**现状**：`HEdge.attrs` 只存 `mode`、`collab_mode`（机器人）或 `mode`、`source`（人类），没有位置存储学习到的"最优介入度"等信息。

**改进**：扩展 `has_capability` 边 attrs 的语义，增加可选的学习字段：

```python
# 扩展后的 has_capability 边 attrs 结构
{
    "mode": "supervised",
    "collab_mode": "partner",
    "source": "device_derived",
    # ↓ 以下为 learner 回写字段（Sprint 3 引入）
    "optimal_x": 0.42,             # 该 entity-capability 对的最优介入度
    "optimal_x_confidence": 0.78,  # 置信度
    "performance_mean": 0.81,      # 历史平均绩效
    "performance_std": 0.12,       # 绩效标准差
    "sample_count": 23,            # 样本量
    "last_updated": 1710547200.0,  # epoch
    "proficiency_history": [       # 变更审计日志（问题 1 引入）
        {"value": 0.9, "updated_at": 1710460800.0},
    ],
}
```

**不需要改 `HEdge` 数据结构**——`attrs: dict[str, Any]` 已经足够灵活。只需要在 `BoundaryLearner.write_back()` 中写入这些字段，并在 `allocator.py` 的评分逻辑中读取 `optimal_x`。

**改动位置**：`app/experiment/learner.py`（写入）+ `app/capability/allocator.py`（读取）

#### 问题 5：设备→通道影响是二值的（P2）

**现状**：`registry.py` L215~L220，`provides` 边权重恒为 1.0：

```python
self._graph.add_edge(HEdge(
    id=f"pv_{did}_{ch_id}",
    kind="provides",
    nodes=frozenset([did, ch_id]),
    weight=1.0,   # 设备在线就是 1，不考虑降级
))
```

设备状态更新（`update_device_status()` L233~L260）只做 online/offline 二值切换，电量低不影响通道质量。

**改进**：

1. `provides` 边权重与设备状态挂钩：

```python
def _channel_quality(self, device_node: HNode) -> float:
    battery = device_node.attrs.get("constraints", {}).get("battery", 1.0)
    status = device_node.attrs.get("status", "online")
    if status == "offline":
        return 0.0
    if battery < 0.15:
        return 0.3    # 低电量严重降级
    if battery < 0.3:
        return 0.7    # 低电量轻微降级
    return 1.0
```

2. `EffectiveCapabilityResolver` 在计算人类 proficiency 时，将通道质量加权到能力评分中：

```python
# 替代直接使用 _BASE_PROFICIENCY
channel_quality = min(
    graph.edges[f"pv_{did}_{ch}"].weight
    for did, ch in relevant_device_channels
)
prof = base_proficiency * channel_quality
```

3. `update_device_status()` 触发时更新 `provides` 边权重（而非仅更新 node status）。

**改动位置**：`app/capability/registry.py` + `app/capability/effective_resolver.py`

#### 改进实施时间线

```
Sprint 1                Sprint 2              Sprint 3                Sprint 4
────────────────────── ──────────────────── ────────────────────── ──────────────
[P0] #1 update_proficiency()                 learner 回写                   
[P0] #2 per-operator proficiency             learner 回写人类评分            
[P1] #3 fatigue 调制 utility   learner 回写画像                              
                                             [P1] #4 边 attrs 扩展 + 读写   
                                                                   [P2] #5 通道
                                                                     质量加权  
```

---

## Sprint 1：数据采集基础（约 1 周）

> 目标：每次任务执行完毕后，自动产出一条 `(f_i, x_i, P_i)` 记录并持久化。

### 1.1 新建 `app/experiment/store.py`

```
hmta-service/app/experiment/
├── __init__.py
├── store.py           ← Sprint 1
├── collector.py       ← Sprint 1
├── controller.py      ← Sprint 2
└── learner.py         ← Sprint 3
```

**ExperimentStore** — 用 SQLite 存储实验记录（单文件、零依赖、支持 SQL 查询）：

```python
class ExperimentRecord(BaseModel):
    record_id: str                    # UUID
    task_id: str                      # 对应 GenerationRequest.task_id
    subtask_id: str                   # 子任务 ID
    timestamp: float                  # epoch seconds

    # 任务特征 f_i
    complexity: float                 # 所需能力数 + 依赖深度归一化
    urgency: float                    # critical=1.0, urgent=0.6, normal=0.3
    risk: float                       # safety_check 风险等级
    ambiguity: float                  # 环境不确定性
    time_pressure: float              # 是否有时间限制
    needs_human_input: bool           # 能力参数需要人输入
    cognitive_switch_cost: float      # 认知切换开销 δ_i (0~1)

    # 分配决策 x_i
    collaboration_mode: str           # task_based / partner / proxy
    collaboration_mode_idx: int       # 离散模式编号 1~5（供分类核使用）
    bt_pattern: str                   # autonomous / human_approve_execute / ...
    human_involvement: float          # 连续化介入度 0~1
    human_supervisor: str | None      # 操作员 entity_id
    assigned_robot: str               # 机器人 entity_id

    # 操作员快照（分配时刻）
    operator_cognitive_load: float    # 0~1
    operator_fatigue: float           # 0~1
    operator_task_count: int
    operator_devices_online: int      # 在线设备数

    # 机器人快照（分配时刻）
    robot_battery: float              # 0~1
    robot_distance_to_target: float   # 归一化距离
    robot_proficiency: float          # has_capability 边权重

    # ── 绩效（目标函数 P_obj + 硬约束，拆分存储）──
    outcome_success: bool
    actual_duration_ms: float
    expected_duration_ms: float | None
    human_response_time_ms: float | None  # 人类实际响应时间（仅协作模式）
    performance_obj: float            # 目标绩效 P_obj (完成率+时间效率+负荷)
    # 硬约束指标（不参与 P_obj 加权）
    safety_score: float               # 1 - (安全事件数/总操作数)，约束 ≥ T_safety
    safety_events: int                # 异常事件数
    battery_consumed: float           # 电量消耗
    resource_feasible: bool           # 资源是否在预算内

class ExperimentStore:
    def __init__(self, db_path: str = "data/experiments.db"): ...
    def save(self, record: ExperimentRecord) -> None: ...
    def query_all(self) -> list[ExperimentRecord]: ...
    def query_by_task_type(self, capability: str) -> list[ExperimentRecord]: ...
    def count(self) -> int: ...
    def export_csv(self, path: str) -> None: ...
```

### 1.2 新建 `app/experiment/collector.py`

**PerformanceCollector** — 钩入执行引擎完成事件，汇总绩效：

```python
class PerformanceCollector:
    def __init__(self, store: ExperimentStore, zenoh: ZenohBridge): ...

    def on_generation_complete(self, task_id: str, final_state: dict) -> None:
        """Generation 完成后，提取并暂存 (f_i, x_i) 部分。
        从 allocation_trace + task_plan 中提取。"""

    def on_execution_complete(self, task_id: str, profiler_data: dict, bb_snapshot: dict) -> None:
        """Execution 完成后，填充 P_i 部分并写入 store。
        从 ProfilerPublisher 甘特数据 + Blackboard 快照中提取。"""

    def _extract_task_features(self, subtask: dict, environment: dict) -> dict:
        """从子任务和环境中提取 f_i 向量（含认知切换开销 δ_i）。"""

    def _compute_cognitive_switch_cost(
        self, current_subtask: dict, prev_subtask: dict | None,
    ) -> float:
        """计算认知切换开销 δ_i。

        δ = 1 - sim(context_current, context_prev)
        基于能力 Jaccard 距离 + 空间距离 + 时间间隔 + 模式跳变。
        首个任务 δ=0。"""

    def _compute_human_involvement(self, interaction: dict) -> tuple[float, int]:
        """将离散协作模式映射为连续 x_i + 模式编号。"""
        mapping = {
            ("task_based", "autonomous"):          (0.0, 1),
            ("task_based", "supervised_report"):    (0.15, 2),
            ("partner", "human_approve_execute"):   (0.4, 3),
            ("partner", "human_plan_execute"):      (0.65, 4),
            ("proxy", "human_remote_control"):      (0.9, 5),
        }

    def _compute_performance_obj(self, ...) -> float:
        """目标绩效 P_obj（不含安全和资源——它们是硬约束）。"""
        score = (
            0.40 * success_rate
          + 0.35 * time_efficiency
          + 0.25 * (1.0 - human_load_score)
        )

    def _compute_safety_score(self, ...) -> float:
        """安全约束指标（独立于 P_obj）。"""
        return 1.0 - (safety_events / max(total_operations, 1))
```

### 1.3 修改现有文件 — 数据采集接入

**`zenoh_bridge.py`** — 增加 feedback 发布：

```python
def publish_allocation_feedback(self, task_id: str, feedback: dict) -> None:
    self._put(f"zho/allocation/{task_id}/feedback", feedback)
```

**`engine.py` → `_post_tick()`** — 任务完成时通知 collector：

```python
def _post_tick(self, tree):
    # ...existing code...
    if root_status in (SUCCESS, FAILURE):
        # 新增：通知 PerformanceCollector
        if self._performance_collector:
            self._performance_collector.on_execution_complete(
                task_id=self._task_id,
                profiler_data=self._profiler_pub.get_summary(),
                bb_snapshot=dict(py_trees.blackboard.Blackboard.storage),
            )
```

**`main.py` → `_startup()`** — 接入 collector：

```python
# 在 engine 初始化之后
_state.experiment_store = ExperimentStore()
_state.performance_collector = PerformanceCollector(
    store=_state.experiment_store,
    zenoh=_state.zenoh_bridge,
)
# 注入到 engine
_state.engine.set_performance_collector(_state.performance_collector)
```

**`main.py` → `_run_generation()`** — generation 完成后通知 collector：

```python
# 在 build_task_record 之后
if _state.performance_collector:
    _state.performance_collector.on_generation_complete(task_id, final_state)
```

### 1.4 修改现有文件 — 能力注册体系改进（P0）

以下改动为边界求解器提供"可写入、可区分"的能力数据基础。

#### 1.4.1 `registry.py` — 新增 `update_proficiency()` + `update_cognitive_profile()`

解决**问题 1**（机器人 proficiency 不可更新）和**问题 3**（认知画像静态）：

```python
# CapabilityRegistry 新增方法，位于 unregister_entity() 之前

def update_proficiency(
    self, entity_id: str, capability_id: str, new_prof: float,
) -> None:
    """根据实际绩效反馈修正 has_capability 边权重。

    由 BoundaryLearner 在学习完成后调用。
    """
    canonical = resolve_alias(capability_id)
    edge_id = f"hc_{entity_id}_{canonical}"
    edge = self._graph.edges.get(edge_id)
    if edge:
        old = edge.weight
        edge.weight = new_prof
        edge.attrs.setdefault("proficiency_history", []).append({
            "value": old, "updated_at": __import__("time").time(),
        })
        logger.info(
            "[Registry] proficiency updated: %s/%s  %.3f → %.3f",
            entity_id, canonical, old, new_prof,
        )

def update_cognitive_profile(
    self, entity_id: str, updates: dict[str, float],
) -> None:
    """根据实验数据更新操作员认知画像基线。

    updates 示例: {"decision_accuracy": 0.88, "avg_response_sec": 6.5}
    """
    node = self._graph.nodes.get(entity_id)
    if node and node.kind == "entity":
        cog = node.attrs.get("cognitive_profile", {})
        cog.update(updates)
        node.attrs["cognitive_profile"] = cog
        for k, v in updates.items():
            node.attrs[k] = v
        logger.info("[Registry] cognitive profile updated: %s  %s", entity_id, updates)
```

#### 1.4.2 `effective_resolver.py` — 个性化人类 proficiency

解决**问题 2**（人类 proficiency 硬编码 0.9）：

```python
# EffectiveCapabilityResolver 新增私有方法

def _resolve_proficiency(
    self, entity_id: str, capability_id: str, graph: HyperGraph,
) -> float:
    """查找操作员特定能力的 proficiency 覆写值，无则回退到 _BASE_PROFICIENCY。"""
    entity_node = graph.nodes.get(entity_id)
    if not entity_node:
        return self._BASE_PROFICIENCY
    overrides = entity_node.attrs.get("proficiency_overrides", {})
    return float(overrides.get(capability_id, self._BASE_PROFICIENCY))
```

修改 `resolve_and_apply()` 中 Step 5 的写入逻辑（L99~L108）：

```python
# 原：weight=self._BASE_PROFICIENCY
# 改：
weight=self._resolve_proficiency(entity_id, canonical, graph),
```

#### 1.4.3 `human-profiles.yaml` — 增加 `proficiency_overrides`

```yaml
operator-01:
  # ...existing fields...
  proficiency_overrides:
    approve: 0.95        # 审批能力强
    path_planning: 0.70  # 路径规划一般
    observe: 0.85        # 观察能力较好
    # 未列出的能力使用 _BASE_PROFICIENCY (0.9)
```

#### 1.4.4 `utility.py` — 疲劳调制认知参数

解决**问题 3**的运行时部分——让 fatigue 实时影响评分：

```python
# compute_human_utility() 中替换原有的 accuracy / speed 取值

raw_accuracy = entity.attrs.get("decision_accuracy", 0.8)
fatigue = entity.attrs.get("fatigue_level", 0.0)
accuracy = raw_accuracy * (1.0 - 0.3 * fatigue)

raw_response = entity.attrs.get("avg_response_sec", 10.0)
speed = _normalise_response_speed(raw_response * (1.0 + 0.5 * fatigue))
```

### 1.5 Sprint 1 验收标准

- [ ] 跑一次完整的 generate → execute 流程后，`data/experiments.db` 中出现记录
- [ ] 记录包含完整的 f_i（6 个特征）、x_i（协作模式 + 连续介入度）、P_i（综合绩效）
- [ ] `ExperimentStore.export_csv()` 能导出可读的 CSV
- [ ] `registry.update_proficiency("robot_A", "navigation.move_to", 0.85)` 能修改超图边权重
- [ ] `operator-01` 的 `approve` 能力 proficiency 为 0.95（而非统一的 0.9）
- [ ] 设置 `fatigue_level=0.8` 后，`compute_human_utility()` 返回的 accuracy 明显下降

---

## Sprint 2：实验模式（约 1 周）

> 目标：能够指定"这次任务用什么分配策略"，绕过正常的 utility 评分。

### 2.1 新建 `app/experiment/controller.py`

```python
class ExperimentPlan(BaseModel):
    plan_id: str
    description: str
    trials: list[ExperimentTrial]

class ExperimentTrial(BaseModel):
    trial_id: str
    forced_collaboration: str | None = None    # 强制协作模式
    forced_bt_pattern: str | None = None       # 强制 BT 模式
    forced_human_involvement: float | None = None  # 强制介入度
    task_filter: dict = {}                      # 仅对匹配的子任务生效
    repeat: int = 1                             # 重复次数

class ExperimentController:
    def __init__(self, store: ExperimentStore): ...

    def load_plan(self, plan: ExperimentPlan) -> None:
        """加载实验计划。"""

    def get_override_for_subtask(self, subtask: dict) -> dict | None:
        """如果当前处于实验模式，返回覆写参数。
        allocator_node 调用此方法检查是否需要强制分配。"""

    def advance_trial(self) -> ExperimentTrial | None:
        """前进到下一个 trial。"""

    def current_status(self) -> dict:
        """返回当前实验进度。"""
```

### 2.2 修改 `allocator.py` — 增加实验模式

在 `allocator_node()` 的子任务循环中，Step 5 之前插入检查：

```python
# --- Step 0: 实验模式覆写检查 ---
experiment_override = None
if experiment_controller:
    experiment_override = experiment_controller.get_override_for_subtask(subtask)

if experiment_override:
    # 跳过正常评分，使用实验配置
    actual_collab = experiment_override["collaboration"]
    bt_pattern = experiment_override["bt_pattern"]
    # 但仍然执行完整评分并记录 trace（供事后分析）
    # ...正常的 Step 1~4 照跑，只是最终结果被覆写
```

### 2.3 增加 API 端点

**`app/api/experiment.py`**：

```python
@router.post("/api/v1/experiment/plan")
async def create_experiment_plan(plan: ExperimentPlan):
    """上传实验计划。"""

@router.get("/api/v1/experiment/status")
async def get_experiment_status():
    """查询当前实验进度。"""

@router.get("/api/v1/experiment/data")
async def get_experiment_data(limit: int = 100):
    """查询已收集的实验数据。"""

@router.post("/api/v1/experiment/export")
async def export_experiment_data(format: str = "csv"):
    """导出实验数据。"""
```

### 2.4 实验计划配置示例

```yaml
# configs/experiment-plan-phase-a.yaml
plan_id: "phase_a_patrol_sweep"
description: "Phase A 巡逻任务边界扫描"
trials:
  # 组 A：纯自主
  - trial_id: "patrol_auto"
    forced_collaboration: "task_based"
    forced_bt_pattern: "autonomous"
    task_filter: { required_capabilities: ["patrol"] }
    repeat: 5

  # 组 B：人审批
  - trial_id: "patrol_approve"
    forced_collaboration: "partner"
    forced_bt_pattern: "human_approve_execute"
    task_filter: { required_capabilities: ["patrol"] }
    repeat: 5

  # 组 C：人规划路径
  - trial_id: "patrol_plan"
    forced_collaboration: "partner"
    forced_bt_pattern: "human_plan_execute"
    task_filter: { required_capabilities: ["patrol"] }
    repeat: 5

  # 组 D~F：侦察任务同样扫描
  - trial_id: "recon_auto"
    forced_collaboration: "task_based"
    forced_bt_pattern: "autonomous"
    task_filter: { required_capabilities: ["observe"] }
    repeat: 5
  # ... 以此类推
```

### 2.5 Sprint 2 验收标准

- [ ] POST 一个实验计划后，后续 generate 请求自动使用强制分配
- [ ] 正常的 allocation_trace 仍然记录（含被覆写前的评分）
- [ ] 同一任务跑 3 种不同策略后，experiments.db 中有 3 条记录，x_i 不同
- [ ] GET /api/v1/experiment/status 返回当前进度

---

## Sprint 3：Phase A — 岭回归学习（约 1~2 周）

> 目标：用积累的实验数据，学出第一版能力边界，替换固定权重。

### 3.1 新建 `app/experiment/learner.py`

```python
# 离散协作模式段定义
MODE_SEGMENTS = {
    1: (0.0, 0.1),   # autonomous
    2: (0.1, 0.3),   # supervised_report
    3: (0.3, 0.5),   # human_approve_execute
    4: (0.5, 0.8),   # human_plan_execute
    5: (0.8, 1.0),   # human_remote_control
}

class BoundaryLearner:
    def __init__(self, store: ExperimentStore, ontology_path: str = None): ...

    def fit_piecewise_linear(self) -> PiecewiseLinearResult:
        """Phase A: 分段岭回归拟合。
        对每个离散模式段分别回归，段间允许跳变。
        特征展开: [f, x, x*f, δ]（含认知切换开销）。"""

    def suggest_optimal_x_constrained(
        self, features: dict, safety_threshold: float = 0.95,
    ) -> ConstrainedOptimalX:
        """给定任务特征，在安全约束下求最优介入度。
        使用 scipy.optimize / cvxpy 求解约束 QP。"""

    def get_boundary_equation(self, mode_idx: int) -> dict:
        """提取某模式段内的边界方程 β_m + γ_m·f = 0 的系数。"""

    def predict(self, features: dict, x: float, mode_idx: int) -> float:
        """给定任务特征、介入度和模式段，预测绩效。"""

    def export_weights(self) -> dict:
        """导出学习到的权重，格式兼容 capability-ontology.yaml。"""

    def write_back_to_ontology(self, yaml_path: str) -> None:
        """将学习到的权重写回 YAML 配置。"""

class PiecewiseLinearResult(BaseModel):
    segments: dict[int, SegmentResult]   # 模式编号 → 该段回归结果
    overall_r_squared: float             # 整体拟合优度
    sample_count: int
    boundary_equations: dict[int, str]   # 每段的人可读边界方程

class SegmentResult(BaseModel):
    mode_idx: int
    alpha: dict[str, float]     # 任务特征系数
    beta: float                 # 介入度基准系数
    gamma: dict[str, float]     # 交互项系数
    r_squared: float
    sample_count: int

class ConstrainedOptimalX(BaseModel):
    optimal_x: float
    optimal_mode_idx: int
    predicted_obj: float                # 预测目标绩效
    predicted_safety: float             # 预测安全性
    safety_feasible: bool               # 是否满足安全约束
    attention_cost: float
```

### 3.2 依赖

`pyproject.toml` 新增：

```toml
"scikit-learn>=1.5.0",
"numpy>=1.26.0",
"cvxpy>=1.5.0",              # 约束优化求解器
```

### 3.3 实现 `bayesian_update()`

将 `utility.py` 中的占位函数对接到 learner：

```python
def bayesian_update(
    weights: dict[str, float],
    performance_history: list[dict],
) -> dict[str, float]:
    """Phase A: 用岭回归结果更新权重。"""
    from app.experiment.learner import BoundaryLearner
    from app.experiment.store import ExperimentStore

    store = ExperimentStore()
    if store.count() < 15:  # 数据不足时不更新
        return dict(weights)

    learner = BoundaryLearner(store)
    result = learner.fit_linear()

    if result.r_squared < 0.3:  # 拟合太差时不更新
        return dict(weights)

    return learner.export_weights()
```

### 3.4 增加 API 端点

```python
@router.post("/api/v1/experiment/learn")
async def trigger_learning():
    """手动触发一次学习。返回学习结果和新旧权重对比。"""

@router.get("/api/v1/experiment/boundary")
async def get_boundary():
    """返回当前学到的边界方程和可视化数据。"""

@router.post("/api/v1/experiment/apply")
async def apply_learned_weights():
    """将学习结果写回 YAML 并热加载。"""
```

### 3.5 学习结果回写超图（问题 1/2/3/4 落地）

`BoundaryLearner` 学到的结果不止写回 YAML，还要回写到超图，使下一次分配立即生效：

```python
class BoundaryLearner:
    # ...fit_linear / export_weights...

    def write_back_to_graph(self, registry: CapabilityRegistry) -> dict:
        """将学习结果回写到超图的 has_capability 边。

        回写内容：
        1. proficiency 权重（问题 1 & 2 的落地通路）
        2. optimal_x 最优介入度（问题 4 的新字段）
        3. 操作员认知画像基线（问题 3）
        """
        result = self.fit_linear()
        updates = {}

        for entity_id, cap_id, record_group in self._group_by_entity_cap():
            avg_perf = mean(r.performance_score for r in record_group)
            optimal_x = self.suggest_optimal_x(record_group[0].features_dict)

            # 回写 proficiency
            registry.update_proficiency(entity_id, cap_id, avg_perf)

            # 回写 optimal_x 到边 attrs
            edge = registry.get_graph_ref().edges.get(f"hc_{entity_id}_{cap_id}")
            if edge:
                edge.attrs["optimal_x"] = optimal_x
                edge.attrs["optimal_x_confidence"] = result.r_squared
                edge.attrs["performance_mean"] = avg_perf
                edge.attrs["sample_count"] = len(record_group)
                edge.attrs["last_updated"] = time.time()

            updates[f"{entity_id}/{cap_id}"] = {
                "proficiency": avg_perf,
                "optimal_x": optimal_x,
            }

        # 回写操作员认知画像（问题 3）
        for operator_id, op_records in self._group_by_operator():
            avg_response = mean(
                r.human_response_time_ms for r in op_records
                if r.human_response_time_ms is not None
            )
            success_rate = mean(1.0 if r.outcome_success else 0.0 for r in op_records)
            registry.update_cognitive_profile(operator_id, {
                "decision_accuracy": success_rate,
                "avg_response_sec": avg_response / 1000.0 if avg_response else None,
            })

        return updates
```

### 3.6 修改 `allocator.py` — 读取 `optimal_x`

在分配评分时，如果 `has_capability` 边上已有 `optimal_x`，优先使用学到的最优介入度：

```python
# allocator_node() 中，确定协作模式时：
edge = graph.edges.get(f"hc_{entity_id}_{canonical}")
if edge and "optimal_x" in edge.attrs:
    learned_x = edge.attrs["optimal_x"]
    confidence = edge.attrs.get("optimal_x_confidence", 0.0)
    if confidence > 0.5:  # 置信度足够时使用学习结果
        collab, bt_pattern = _x_to_collaboration_mode(learned_x)
```

### 3.7 验证方案

学到权重后，不直接替换，而是做 **A/B 对比**：

```
1. 取最近 10 次任务的实验记录
2. 用固定权重回放分配 → 计算预测绩效
3. 用学习权重回放分配 → 计算预测绩效
4. 对比差异，确认学习权重更优后再 apply
```

### 3.8 Sprint 3 验收标准

- [ ] 积累每段 10+ 条实验记录后，`POST /api/v1/experiment/learn` 返回 `PiecewiseLinearResult`
- [ ] 每个模式段有独立的边界方程，如："在 approve 模式下，complexity > 0.55 时应升档到 plan_execute"
- [ ] 约束 QP 求解的 `optimal_x` 满足 `safety_score ≥ T_safety`
- [ ] 认知切换开销 $\delta_i$ 在特征中有显著系数（验证切换影响被捕捉）
- [ ] A/B 对比显示分段模型的预测绩效优于全局线性模型
- [ ] `POST /api/v1/experiment/apply` 成功写回 YAML 且 allocator 热加载
- [ ] `write_back_to_graph()` 后，超图中 `has_capability` 边包含 `optimal_x`、`performance_mean` 字段
- [ ] 操作员认知画像在学习后自动更新（`decision_accuracy` 不再是静态的 0.85）

---

## Sprint 4：Phase B — 约束 GP + 分类核 + 专家先验（约 2 周）

> 目标：用约束高斯过程精细求解非线性边界，在安全硬约束下自动推荐最优实验。
>
> 三个核心改进相对 Sprint 3：
> 1. **约束 GP**（Constrained GP）：安全性作为硬约束而非目标函数维度
> 2. **分类核函数**（Categorical Kernel）：离散协作模式不再强行连续化
> 3. **专家先验均值**（Expert Mean Prior）：小样本下回退到 `capability-ontology.yaml` 专家权重

### 4.1 扩展 `learner.py`

```python
class BoundaryLearner:
    # ...Sprint 3 的 fit_piecewise_linear 保留...

    def fit_constrained_gp(self) -> ConstrainedGPResult:
        """Phase B: 约束 GP 拟合。

        - 双 GP：GP_obj 拟合目标绩效，GP_safety 拟合安全约束
        - 均值先验：Phase A 分段线性 + ontology 专家权重
        - 混合核：Matern(连续特征) × Categorical(模式) × RBF(操作员状态)
        """

    def _build_expert_mean_function(self) -> callable:
        """从 capability-ontology.yaml 构造专家先验均值函数。
        数据不足时 GP 后验回退到此先验。"""

    def _build_mixed_kernel(self) -> gpytorch.kernels.Kernel:
        """构建混合核：
        k(z, z') = k_Matern(f, f') × k_Cat(m, m') × k_RBF(s, s')

        k_Cat: 5×5 可学习对称正定矩阵（协作模式相似度）"""

    def suggest_next_experiment(
        self, safety_threshold: float = 0.95,
    ) -> ConstrainedExperimentSuggestion:
        """约束采集函数推荐下一组实验。
        acquisition = EI(P_obj) × Pr[Safety ≥ T]
        确保推荐的实验满足安全约束。"""

    def get_boundary_surface(self, resolution: int = 20) -> dict:
        """在满足 Pr[Safety ≥ T] > 0.95 区域内，
        导出边界曲面数据，供前端热力图渲染。"""

    def get_uncertainty_map(self, resolution: int = 20) -> dict:
        """导出绩效不确定性 + 安全不确定性双层热力图数据。"""

    def get_mode_similarity_matrix(self) -> dict:
        """导出分类核学到的 5×5 模式相似度矩阵。
        用于可视化和解释：哪些模式在绩效上最相似。"""

class ConstrainedGPResult(BaseModel):
    piecewise_prior: PiecewiseLinearResult   # Phase A 分段先验
    expert_prior_source: str                  # ontology YAML 路径
    # GP_obj（目标绩效）
    obj_lengthscales: dict[str, float]       # 连续特征 lengthscale
    obj_noise: float                          # 观测噪声
    obj_mode_similarity: list[list[float]]   # 5×5 分类核矩阵
    # GP_safety（安全约束）
    safety_lengthscales: dict[str, float]
    safety_noise: float
    safety_threshold: float                   # T_safety
    # 边界
    sample_count: int
    boundary_points: list[dict]              # 安全可行域内的边界采样点
    high_uncertainty_regions: list[dict]      # 不确定性高的区域
    safety_uncertain_regions: list[dict]      # 安全性不确定的区域（优先探索）

class ConstrainedExperimentSuggestion(BaseModel):
    suggested_features: dict[str, float]      # 建议的任务特征
    suggested_mode_idx: int                   # 建议的协作模式（离散）
    suggested_x: float                        # 建议的介入度
    expected_obj_improvement: float           # 预期目标绩效提升
    safety_probability: float                 # P[Safety ≥ T] 的预测值
    expected_information_gain: float
    rationale: str                            # 人可读的理由
```

### 4.2 依赖

```toml
"botorch>=0.12.0",       # Constrained GP + BO (基于 PyTorch)
"gpytorch>=1.13.0",      # GP 核函数（含 CategoricalKernel）
```

botorch 原生支持 Constrained Bayesian Optimization（`ConstrainedExpectedImprovement`）和分类核（`CategoricalKernel`），无需自行实现。

轻量替代（不依赖 PyTorch，但缺少分类核原生支持）：

```toml
"scikit-optimize>=0.10.0",   # skopt — 需自行包装分类变量
```

### 4.3 专家先验均值函数

```python
class OntologyExpertMean(gpytorch.means.Mean):
    """从 capability-ontology.yaml 构造 GP 先验均值。

    在没有实验数据的区域，GP 预测回退到专家经验值，
    而非零均值（随机猜测）。
    """
    def __init__(self, ontology_weights: dict, linear_prior: PiecewiseLinearResult | None):
        super().__init__()
        self._ontology = ontology_weights
        self._linear = linear_prior  # Phase A 结果（如已有）

    def forward(self, z: torch.Tensor) -> torch.Tensor:
        if self._linear:
            return self._linear.predict_batch(z)  # Phase A 分段先验
        return self._ontology_predict(z)           # 纯专家经验回退

    def _ontology_predict(self, z: torch.Tensor) -> torch.Tensor:
        """基于 utility_weights 的简单专家估计。"""
        # robot_prof * w_prof + human_acc * w_acc * x - cog_load * w_cog * x
        ...
```

### 4.4 自动实验循环（安全约束版）

```python
class ExperimentController:
    def enable_auto_mode(
        self, learner: BoundaryLearner, safety_threshold: float = 0.95,
    ) -> None:
        """启用 Phase B 约束自动模式：
        1. 调用 learner.suggest_next_experiment(safety_threshold)
        2. 只有 safety_probability ≥ 0.9 时才自动执行
        3. 否则标记为 "需人工确认" 并发 Zenoh 通知
        4. 将建议转化为 forced_mode_idx + forced_x 覆写"""
```

### 4.4 设备通道质量降级（问题 5 落地）

此改进在 GP 模型能捕捉非线性效应后引入，让设备物理状态也成为边界模型的输入维度。

#### 4.4.1 `registry.py` — `provides` 边权重动态化

```python
# register_human_with_devices() 中替换固定的 weight=1.0

def _channel_quality(self, device_node: HNode) -> float:
    """根据设备物理状态计算通道质量系数。"""
    battery = device_node.attrs.get("constraints", {}).get("battery", 1.0)
    status = device_node.attrs.get("status", "online")
    if status == "offline":
        return 0.0
    if battery < 0.15:
        return 0.3
    if battery < 0.3:
        return 0.7
    return 1.0

# provides 边创建时：
self._graph.add_edge(HEdge(
    id=f"pv_{did}_{ch_id}",
    kind="provides",
    nodes=frozenset([did, ch_id]),
    weight=self._channel_quality(device_node),
))
```

#### 4.4.2 `update_device_status()` — 触发 provides 边权重刷新

```python
# 在 changed = True 之后，刷新该设备所有 provides 边权重
for edge in list(self._graph.edges_of(did, "provides")):
    edge.weight = self._channel_quality(node)
```

#### 4.4.3 `effective_resolver.py` — 通道质量加权到能力 proficiency

```python
# resolve_and_apply() Step 5 中，能力 proficiency 受通道质量调制
def _channel_weighted_proficiency(
    self, entity_id: str, capability_id: str, graph: HyperGraph,
) -> float:
    base = self._resolve_proficiency(entity_id, capability_id, graph)
    # 找到该能力依赖的通道对应的 provides 边权重
    channel_weights = []
    for device in graph.devices_of(entity_id):
        for edge in graph.edges_of(device.id, "provides"):
            channel_weights.append(edge.weight)
    if not channel_weights:
        return base
    min_quality = min(channel_weights)
    return base * min_quality  # 木桶原理：最弱通道决定上限
```

#### 4.4.4 `ExperimentRecord` — 增加设备质量快照

```python
# ExperimentRecord 新增字段（collector 在分配时刻采集）
operator_min_channel_quality: float   # 最弱通道质量 0~1
operator_device_battery_avg: float    # 设备平均电量
```

这使得 GP 模型能学到"设备电量 < 30% 时人类能力急剧下降"这类非线性效应。

### 4.6 Sprint 4 验收标准

- [ ] 约束 GP 拟合后，边界曲面仅在安全可行域内导出（不含 $\Pr[\text{Safety} \geq T] < 0.95$ 的区域）
- [ ] `suggest_next_experiment()` 返回的建议满足 `safety_probability ≥ 0.9`
- [ ] 分类核学到的 5×5 模式相似度矩阵可导出（如 approve 和 plan_execute 相似度高于 approve 和 autonomous）
- [ ] 专家先验生效：在零数据区域，GP 预测回退到 `capability-ontology.yaml` 权重值而非零
- [ ] 自动模式下连续跑 10 次任务后，不确定性区域明显缩小
- [ ] 非线性效应（如认知过载断崖、认知切换开销峰值）在 GP 边界中可见
- [ ] 设备电量降至 20% 时，`provides` 边权重自动降为 0.7，人类能力评分相应下降
- [ ] GP 边界曲面中可观察到设备质量对绩效的非线性影响

---

## 并行工作流：超图可视化面板（Sprint 1~2 期间）

> 目标：在 IDE 中实时查看超图的节点、边结构，支持按类型着色、高亮学习字段、实时刷新。
>
> 独立于主线 Sprint，与 Sprint 1~2 并行开发，Sprint 3 后扩展显示学习结果。

### 背景

当前超图 (`HyperGraph`) 只在 HMTA 后端内存中存在，没有 API 端点或 Zenoh 主题对外暴露。开发者和操作员需要一个可视化界面来：

1. **调试注册**：确认实体、设备、通道、能力的拓扑关系是否正确
2. **验证实验**：观察实验模式覆写后超图的变化
3. **审查学习结果**：查看 `optimal_x`、`proficiency_history` 等回写字段
4. **监控设备降级**：`provides` 边权重变化实时可见

### 技术选型

复用项目已有的图可视化技术栈，零引入新依赖：

| 组件 | 技术 | 说明 |
|------|------|------|
| 图渲染 | `@xyflow/react` | BT 视图已在用，节点/边交互成熟 |
| 自动布局 | `@dagrejs/dagre` | BT 布局已在用，支持层次/力导向布局 |
| Theia 集成 | `ReactWidget` + `AbstractViewContribution` | 项目标准 widget 模式 |
| 数据源 | FastAPI + Zenoh | HTTP 获取全量快照，Zenoh 推送增量变更 |

### 5.1 后端：暴露超图数据

#### 5.1.1 新建 `app/api/capability.py` — HTTP 端点

```python
from fastapi import APIRouter, Request

router = APIRouter(prefix="/api/v1/capability", tags=["capability"])

@router.get("/graph")
async def get_capability_graph(request: Request):
    """返回当前超图全量快照。"""
    registry = request.app.state.capability_registry
    graph = registry.get_graph_snapshot()
    return graph.to_dict()

@router.get("/graph/stats")
async def get_graph_stats(request: Request):
    """返回超图统计摘要（节点数、边数、按类型分布）。"""
    registry = request.app.state.capability_registry
    graph = registry.get_graph_ref()
    node_kinds = {}
    for n in graph.nodes.values():
        node_kinds[n.kind] = node_kinds.get(n.kind, 0) + 1
    edge_kinds = {}
    for e in graph.edges.values():
        edge_kinds[e.kind] = edge_kinds.get(e.kind, 0) + 1
    return {
        "total_nodes": len(graph.nodes),
        "total_edges": len(graph.edges),
        "node_kinds": node_kinds,
        "edge_kinds": edge_kinds,
    }

@router.get("/graph/entity/{entity_id}")
async def get_entity_subgraph(entity_id: str, request: Request):
    """返回以某实体为中心的局部子图（含 1 跳邻居）。"""
    registry = request.app.state.capability_registry
    graph = registry.get_graph_ref()
    neighbors = graph.neighbors(entity_id)
    subgraph = graph.subgraph(neighbors | {entity_id})
    return subgraph.to_dict()
```

#### 5.1.2 `main.py` 注册路由

```python
from app.api.capability import router as capability_router
app_fastapi.include_router(capability_router)
```

#### 5.1.3 `zenoh_bridge.py` — 超图变更推送

在 `CapabilityRegistry` 的写操作（注册、更新 proficiency、设备状态变更）后发布增量变更：

```python
def publish_graph_snapshot(self, graph_dict: dict) -> None:
    """发布超图全量快照（用于前端初始化和重连）。"""
    self._put("zho/capability/graph", graph_dict)

def publish_graph_delta(self, delta: dict) -> None:
    """发布超图增量变更（节点/边的 add/update/remove）。

    delta 格式:
    {
        "type": "delta",
        "timestamp": 1710547200.0,
        "changes": [
            {"op": "add_node", "node": {"id": "...", "kind": "...", "attrs": {...}}},
            {"op": "update_edge", "edge_id": "hc_robot_A_patrol", "weight": 0.85},
            {"op": "remove_node", "node_id": "glove_01"},
        ]
    }
    """
    self._put("zho/capability/graph/delta", delta)
```

### 5.2 前端：`zho-hypergraph-panel` 包

#### 5.2.1 包结构

```
packages/zho-hypergraph-panel/
├── src/
│   ├── common/
│   │   └── protocol.ts                     # 面板 ID、标签、命令定义
│   ├── browser/
│   │   ├── hypergraph-panel-widget.tsx      # ReactWidget 主组件
│   │   ├── hypergraph-panel-contribution.ts # ViewContribution + 命令注册
│   │   ├── hypergraph-panel-frontend-module.ts # Inversify 绑定
│   │   ├── components/
│   │   │   ├── hypergraph-view.tsx          # ReactFlow 图渲染
│   │   │   ├── hypergraph-layout.ts         # dagre 布局（力导向 / 分层）
│   │   │   ├── hypergraph-node-types.tsx    # 自定义节点组件
│   │   │   ├── hypergraph-toolbar.tsx       # 过滤、布局切换、刷新
│   │   │   └── hypergraph-detail-panel.tsx  # 选中节点/边的详情面板
│   │   └── styles/
│   │       └── hypergraph.css
│   └── index.ts
├── package.json
└── tsconfig.json
```

#### 5.2.2 `protocol.ts`

```typescript
export const HYPERGRAPH_PANEL_ID = 'zho-hypergraph-panel';
export const HYPERGRAPH_PANEL_LABEL = 'HyperGraph 超图';

export namespace HypergraphPanelCommands {
    export const TOGGLE = {
        id: 'hypergraph-panel:toggle',
        label: 'Toggle HyperGraph Panel',
    };
    export const REFRESH = {
        id: 'hypergraph-panel:refresh',
        label: 'Refresh HyperGraph',
    };
}
```

#### 5.2.3 `hypergraph-layout.ts` — 超图→ReactFlow 转换 + dagre 布局

```typescript
import dagre from '@dagrejs/dagre';
import type { Node, Edge } from '@xyflow/react';

/** 节点种类 → 视觉配置 */
const NODE_STYLE: Record<string, { color: string; width: number; height: number; icon: string }> = {
    entity:     { color: '#4A90D9', width: 180, height: 60, icon: '🤖' },
    capability: { color: '#7B61FF', width: 160, height: 50, icon: '⚡' },
    device:     { color: '#F5A623', width: 140, height: 50, icon: '📱' },
    channel:    { color: '#50E3C2', width: 130, height: 44, icon: '📡' },
    task:       { color: '#E85D75', width: 160, height: 50, icon: '📋' },
};

/** 边种类 → 视觉配置 */
const EDGE_STYLE: Record<string, { color: string; strokeDash?: string; animated: boolean }> = {
    has_capability: { color: '#7B61FF', animated: false },
    requires:       { color: '#E85D75', strokeDash: '5,5', animated: false },
    collaborates:   { color: '#50E3C2', animated: true },
    equips:         { color: '#F5A623', animated: false },
    provides:       { color: '#50E3C2', animated: false },
    enables:        { color: '#7B61FF', strokeDash: '3,3', animated: false },
};

export interface HypergraphData {
    nodes: Record<string, { kind: string; attrs: Record<string, any> }>;
    edges: Record<string, { kind: string; nodes: string[]; weight: number; attrs: Record<string, any> }>;
}

export function layoutHypergraph(
    data: HypergraphData,
    direction: 'TB' | 'LR' = 'LR',
): { nodes: Node[]; edges: Edge[] } {
    const g = new dagre.graphlib.Graph();
    g.setDefaultEdgeLabel(() => ({}));
    g.setGraph({ rankdir: direction, nodesep: 60, ranksep: 100, marginx: 30, marginy: 30 });

    // 添加节点
    for (const [id, node] of Object.entries(data.nodes)) {
        const style = NODE_STYLE[node.kind] ?? NODE_STYLE.entity;
        g.setNode(id, { width: style.width, height: style.height });
    }

    // 超图边是多元的，展开为二元边对供 dagre 使用
    const rfEdges: Edge[] = [];
    for (const [edgeId, edge] of Object.entries(data.edges)) {
        const nodeList = edge.nodes;
        const style = EDGE_STYLE[edge.kind] ?? { color: '#999', animated: false };
        if (nodeList.length === 2) {
            g.setEdge(nodeList[0], nodeList[1]);
            rfEdges.push({
                id: edgeId,
                source: nodeList[0],
                target: nodeList[1],
                type: 'smoothstep',
                animated: style.animated,
                style: { stroke: style.color, strokeDasharray: style.strokeDash },
                label: `${edge.kind} (${edge.weight.toFixed(2)})`,
                data: { ...edge, edgeId },
            });
        } else {
            // 多元超边：创建虚拟中心节点 + 星形连接
            const centerId = `_he_${edgeId}`;
            g.setNode(centerId, { width: 30, height: 30 });
            for (const nid of nodeList) {
                g.setEdge(centerId, nid);
                rfEdges.push({
                    id: `${edgeId}__${nid}`,
                    source: centerId,
                    target: nid,
                    type: 'smoothstep',
                    animated: style.animated,
                    style: { stroke: style.color, strokeDasharray: style.strokeDash },
                });
            }
        }
    }

    dagre.layout(g);

    // 生成 ReactFlow 节点
    const rfNodes: Node[] = Object.entries(data.nodes).map(([id, node]) => {
        const pos = g.node(id);
        const style = NODE_STYLE[node.kind] ?? NODE_STYLE.entity;
        return {
            id,
            type: 'hypergraphNode',
            position: {
                x: (pos?.x ?? 0) - style.width / 2,
                y: (pos?.y ?? 0) - style.height / 2,
            },
            data: {
                id,
                kind: node.kind,
                attrs: node.attrs,
                style,
            },
        };
    });

    return { nodes: rfNodes, edges: rfEdges };
}
```

#### 5.2.4 `hypergraph-node-types.tsx` — 自定义节点渲染

```tsx
import * as React from 'react';
import { Handle, Position, type NodeProps } from '@xyflow/react';

const NODE_STYLE = { /* same as layout.ts */ };

function HypergraphNodeComponent({ data }: NodeProps) {
    const style = data.style;
    const label = data.attrs?.display_name || data.attrs?.entity_id || data.id;

    // 高亮学习过的节点
    const hasLearned = data.attrs?.optimal_x !== undefined;
    const borderStyle = hasLearned ? '2px solid #FFD700' : '1px solid ' + style.color;

    return (
        <div style={{
            background: style.color + '15',
            border: borderStyle,
            borderRadius: 8,
            padding: '8px 12px',
            minWidth: style.width,
            fontSize: 12,
        }}>
            <Handle type="target" position={Position.Left} />
            <div style={{ fontWeight: 600, color: style.color }}>
                {style.icon} {data.kind}
            </div>
            <div style={{ color: '#333', marginTop: 2 }}>{label}</div>
            {data.kind === 'entity' && data.attrs?.status && (
                <div style={{
                    fontSize: 10,
                    color: data.attrs.status === 'online' ? '#4CAF50' : '#F44336',
                }}>
                    ● {data.attrs.status}
                </div>
            )}
            {hasLearned && (
                <div style={{ fontSize: 10, color: '#FFD700', marginTop: 2 }}>
                    optimal_x: {data.attrs.optimal_x.toFixed(2)}
                </div>
            )}
            <Handle type="source" position={Position.Right} />
        </div>
    );
}

export const hypergraphNodeTypes = {
    hypergraphNode: HypergraphNodeComponent,
};
```

#### 5.2.5 `hypergraph-toolbar.tsx` — 过滤与布局控制

```tsx
interface ToolbarProps {
    onRefresh: () => void;
    onLayoutChange: (dir: 'TB' | 'LR') => void;
    filters: { nodeKinds: Set<string>; edgeKinds: Set<string> };
    onFilterChange: (filters: ToolbarProps['filters']) => void;
    stats: { total_nodes: number; total_edges: number };
    entityId?: string;  // 聚焦实体子图模式
    onEntityFocus: (id: string | undefined) => void;
}
```

提供以下交互能力：

| 功能 | 说明 |
|------|------|
| **节点类型过滤** | 勾选 entity / capability / device / channel / task |
| **边类型过滤** | 勾选 has_capability / requires / equips / provides / enables |
| **布局切换** | TB（上→下）/ LR（左→右） |
| **实体聚焦** | 下拉选择实体，仅显示其 1 跳子图 |
| **刷新** | 手动拉取最新快照 |
| **统计摘要** | 显示节点数/边数 |

#### 5.2.6 `hypergraph-detail-panel.tsx` — 选中详情

点击节点或边时，右侧弹出详情面板：

**节点详情**（以 entity 为例）：
```
┌──────────────────────────┐
│ 🤖 entity: robot_A       │
│ status: online           │
│ battery: 0.85            │
│ ─────────────────────── │
│ capabilities:            │
│   • patrol (prof: 0.92)  │
│   • navigate (prof: 0.88)│
│ ─────────────────────── │
│ devices: (none — robot)  │
└──────────────────────────┘
```

**边详情**（以 has_capability 为例）：
```
┌──────────────────────────────┐
│ ⚡ has_capability              │
│ robot_A ↔ patrol             │
│ weight: 0.92                 │
│ mode: autonomous             │
│ ─────────────────────────── │
│ 学习字段:                     │
│   optimal_x: 0.15           │
│   confidence: 0.78          │
│   performance_mean: 0.85    │
│   sample_count: 23          │
│ ─────────────────────────── │
│ proficiency_history:         │
│   0.90 → 0.88 → 0.92       │
└──────────────────────────────┘
```

### 5.3 数据流

```
                    初次加载 / 手动刷新
┌─────────────┐   GET /api/v1/capability/graph   ┌────────────────────┐
│   Frontend   │ ◄──────────────────────────────── │   HMTA Service     │
│  ReactFlow   │                                   │  CapabilityRegistry│
│              │   zho/capability/graph/delta       │                    │
│              │ ◄═══════════════════════════════ │  (Zenoh push)      │
└─────────────┘        (实时增量更新)               └────────────────────┘
```

1. **初始化**：前端 `fetch('/api/v1/capability/graph')` 获取全量快照
2. **实时更新**：订阅 `zho/capability/graph/delta`，增量合并到本地状态
3. **手动刷新**：工具栏按钮触发全量拉取
4. **实体聚焦**：`GET /api/v1/capability/graph/entity/{id}` 获取子图

### 5.4 `package.json` 依赖

```json
{
    "name": "zho-hypergraph-panel",
    "version": "0.1.0",
    "theiaExtensions": [
        { "frontend": "lib/browser/hypergraph-panel-frontend-module" }
    ],
    "dependencies": {
        "@theia/core": "1.54.0",
        "@xyflow/react": "^12.0.0",
        "@dagrejs/dagre": "^1.1.4",
        "react": "^18.2.0",
        "zho-core": "0.1.0"
    }
}
```

所有依赖已在项目中存在（`@xyflow/react` 和 `@dagrejs/dagre` 在 `right-workflow` 中使用），**无新依赖引入**。

### 5.5 与学习系统的集成（Sprint 3+ 增强）

面板初版（Sprint 1~2）只显示静态拓扑。Sprint 3 后增加以下增强：

| 增强 | 说明 |
|------|------|
| **学习标记** | `has_capability` 边上有 `optimal_x` 时，金色高亮 + 标注数值 |
| **Proficiency 历史** | 详情面板中展示 `proficiency_history` 折线趋势 |
| **不确定性热力图** | 边透明度映射 `optimal_x_confidence`，低置信度边更透明 |
| **设备降级可视** | `provides` 边颜色根据 `weight` 渐变：1.0 绿色 → 0.3 红色 |
| **实验状态叠加** | 实验模式下，当前 trial 的 forced_x 以虚线标注在相关边上 |

### 5.6 验收标准

- [ ] 在 IDE 右侧面板中打开 "HyperGraph 超图" 视图
- [ ] 注册 1 个机器人 + 1 个操作员后，图中出现 entity → capability、entity → device → channel 拓扑
- [ ] 节点按类型着色（蓝=entity，紫=capability，橙=device，青=channel）
- [ ] 点击节点/边弹出详情，显示 attrs 和 weight
- [ ] 设备离线后实时更新（边消失或变灰）
- [ ] 布局切换（TB/LR）和类型过滤正常工作
- [ ] （Sprint 3+）学习后的 `optimal_x` 在边上可见

---

## 文件变更总览

```
hmta-service/
├── app/
│   ├── experiment/                          ← 全新目录
│   │   ├── __init__.py
│   │   ├── store.py                         ← Sprint 1: 数据持久化
│   │   ├── collector.py                     ← Sprint 1: 绩效采集
│   │   ├── controller.py                    ← Sprint 2: 实验管理
│   │   └── learner.py                       ← Sprint 3+4: 边界学习 + 回写超图
│   │
│   ├── api/
│   │   ├── health.py                        (不变)
│   │   ├── capability.py                    ← 并行: 超图 API (graph/stats/entity)
│   │   └── experiment.py                    ← Sprint 2: 实验 API
│   │
│   ├── capability/
│   │   ├── registry.py                      ← Sprint 1: +update_proficiency()
│   │   │                                       +update_cognitive_profile()
│   │   │                                       Sprint 4: +_channel_quality()
│   │   ├── effective_resolver.py            ← Sprint 1: +_resolve_proficiency()
│   │   │                                       Sprint 4: +_channel_weighted_proficiency()
│   │   ├── allocator.py                     ← Sprint 2: 增加实验模式覆写
│   │   │                                       Sprint 3: 读取 optimal_x
│   │   ├── utility.py                       ← Sprint 1: fatigue 调制 accuracy/speed
│   │   │                                       Sprint 3: 实现 bayesian_update()
│   │   ├── hypergraph.py                    (不变 — attrs: dict 已足够灵活)
│   │   └── ontology.py                      (不变)
│   │
│   ├── execution/
│   │   ├── engine.py                        ← Sprint 1: _post_tick 通知 collector
│   │   └── trace/
│   │       └── profiler_publisher.py        ← Sprint 1: 增加 get_summary()
│   │
│   ├── main.py                              ← Sprint 1: 接入 collector + store
│   │                                           并行: 注册 capability_router
│   ├── zenoh_bridge.py                      ← Sprint 1: 增加 publish_feedback
│   │                                           并行: +publish_graph_snapshot/delta
│   └── schemas/
│       └── api.py                           ← Sprint 2: 增加实验相关 schema
│
├── configs/
│   ├── capability-ontology.yaml             (Sprint 3: 权重由学习结果更新)
│   ├── human-profiles.yaml                  ← Sprint 1: +proficiency_overrides
│   └── experiment-plan-phase-a.yaml         ← Sprint 2: 实验计划配置
│
├── data/
│   └── experiments.db                       ← Sprint 1: SQLite 自动创建
│
├── pyproject.toml                           ← Sprint 3: 增加 scikit-learn
│                                            ← Sprint 4: 增加 botorch 或 skopt
└── tests/
    ├── test_store.py                        ← Sprint 1
    ├── test_collector.py                    ← Sprint 1
    ├── test_registry_updates.py             ← Sprint 1: proficiency 更新测试
    ├── test_controller.py                   ← Sprint 2
    └── test_learner.py                      ← Sprint 3

zho-ide-mvp/packages/
└── zho-hypergraph-panel/                    ← 并行: 全新前端包
    ├── src/
    │   ├── common/
    │   │   └── protocol.ts                  # 面板 ID + 命令
    │   ├── browser/
    │   │   ├── hypergraph-panel-widget.tsx   # ReactWidget 主容器
    │   │   ├── hypergraph-panel-contribution.ts  # ViewContribution
    │   │   ├── hypergraph-panel-frontend-module.ts  # Inversify DI
    │   │   ├── components/
    │   │   │   ├── hypergraph-view.tsx       # ReactFlow 渲染
    │   │   │   ├── hypergraph-layout.ts      # dagre 布局
    │   │   │   ├── hypergraph-node-types.tsx  # 自定义节点组件
    │   │   │   ├── hypergraph-toolbar.tsx     # 过滤/布局/刷新
    │   │   │   └── hypergraph-detail-panel.tsx # 节点/边详情
    │   │   └── styles/
    │   │       └── hypergraph.css
    │   └── index.ts
    ├── package.json                         # 依赖: @xyflow/react, @dagrejs/dagre
    └── tsconfig.json
```

---

## 风险与降级策略

| 风险 | 概率 | 影响 | 降级方案 |
|------|------|------|---------|
| 实验数据不足（仿真跑不够） | 中 | Phase A 无法收敛 | 专家先验均值兜底；先对单一任务类型学习 |
| 分段数据不均（某模式段样本 <5） | 中 | 该段回归不可靠 | 合并相邻段；补充该模式的定向实验 |
| GP 拟合耗时过长 | 低 | Phase B 不可用 | 用 skopt 替代 botorch；限制训练数据量 |
| 学习权重导致分配退化 | 中 | 系统表现变差 | A/B 对比验证后再 apply；保留一键回滚到固定权重 |
| 约束 GP 过度保守 | 中 | 安全约束排除了大量可行区域 | 逐步放宽 $T_{\text{safety}}$ 并监控；增加安全区域探索 |
| Allocator 实验模式引入 bug | 低 | 正常分配受影响 | 实验模式通过 flag 隔离，默认关闭 |
| 绩效指标定义不合理 | 中 | $P^{\text{obj}}$ 不能反映真实质量 | Sprint 1 先用简单指标，收集反馈后迭代 |
| 认知切换开销难量化 | 中 | $\delta_i$ 系数不显著 | 先用 Jaccard 距离近似；后续引入操作员主观评分 |
| Proficiency 回写竞态 | 低 | 并发 learner 和 Zenoh 注册冲突 | GIL 保证 dict 原子性；加 `_update_lock` 保护批量回写 |
| 认知画像过拟合 | 中 | 少量样本下基线偏移过大 | 专家先验均值兜底；使用指数移动平均而非直接替换 |

---

## 最小可演示里程碑

| 里程碑 | Sprint | 能演示什么 |
|--------|--------|-----------|
| **M1: 数据可见** | Sprint 1 完成 | "跑一次任务后打开 experiments.db，能看到完整的 f_i, x_i, P_i 记录" |
| **M1.5: 注册可写** | Sprint 1 完成 | "调 `update_proficiency()` 后超图边权重变化，不同操作员同一能力评分不同" |
| **MV: 超图可视** | 并行完成 | "在 IDE 面板中看到实体→能力→设备→通道的完整拓扑，点击节点显示详情" |
| **M2: 对比可做** | Sprint 2 完成 | "同一个巡逻任务用 3 种策略跑，在 CSV 里对比绩效差异" |
| **M3: 边界可算** | Sprint 3 完成 | "调 API 返回边界方程：'complexity > 0.55 时建议人参与'" |
| **M3.5: 闭环回写** | Sprint 3 完成 | "学习完成后超图自动更新 optimal_x，下次分配使用学习结果；超图面板中金色高亮已学习的边" |
| **M4: 边界可看** | Sprint 4 完成 | "在热力图上看到非线性边界，系统自动推荐下一次实验" |
