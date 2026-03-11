# Plan 07: Task Profiler 分析侧 (Python)

> 优先级: P1 | 预估工期: 4-5 天 | 依赖: Plan 04 (py_trees SnapshotVisitor)
> 实现语言: Python，作为 HMTA Service 的 `app/profiler/` 模块

## 目标

消费 py_trees 执行引擎产生的 trace / Blackboard activity_stream / FSM 转移历史，输出**甘特图数据、瓶颈分析、绩效摘要**三类产物。第一阶段用于可视化和调试，第三阶段将绩效摘要注入下一轮 LangGraph 规划。

## 与现有 TypeScript 模块的关系

| 现有模块 | 处理方式 |
|---------|---------|
| `bt-feedback-collector.ts` | **迁移到 Python**，由 py_trees SnapshotVisitor 替代采集 |
| `auto-feedback-collector.ts` | **迁移到 Python**，合并到 TaskProfiler |
| `feedback-store.ts` | **保留在 TypeScript**，通过 Zenoh 接收分析结果并持久化 |
| `bayesian-competence.ts` | **迁移到 Python**，分析结果直接驱动贝叶斯更新 |
| `utility-calculator.ts` | **迁移到 Python**，分析结果直接更新效用分数 |
| `plan-expectation-calculator.ts` | **废弃**，由 GanttGenerator 替代 |
| `dashboard-config-generator.ts` | **废弃**，由 PerformanceSummary 替代 |

## 数据源

py_trees 内置的数据采集能力替代了手写的 Trace Collector：

| 数据源 | py_trees 来源 | 内容 |
|--------|--------------|------|
| **trace_log** | `SnapshotVisitor` 每次 tick 记录 | 节点状态、活跃节点、feedback_message |
| **activity_stream** | `py_trees.blackboard.Blackboard.activity_stream` | 每次 Blackboard 读写的 key/value/client |
| **fsm_history** | `FSMManager.history` | 每次状态转移的 entity/from/to/trigger/time |

## 任务分解

### 7.1 Trace 采集器 (py_trees Visitor)

**位置**: `hmta-service/app/profiler/trace_collector.py`

```python
import py_trees
import time

class TraceCollector(py_trees.visitors.VisitorBase):
    """自定义 Visitor，在每次 tick 时记录节点生命周期"""

    def __init__(self):
        super().__init__(full=True)
        self.active_traces: dict[str, TraceRecord] = {}
        self.completed_traces: list[TraceRecord] = []

    def run(self, behaviour: py_trees.behaviour.Behaviour):
        name = behaviour.name
        status = behaviour.status

        if status == py_trees.common.Status.RUNNING:
            if name not in self.active_traces:
                self.active_traces[name] = TraceRecord(
                    node_name=name,
                    node_type=type(behaviour).__name__,
                    entity_id=getattr(behaviour, "entity_id", None),
                    intent=getattr(behaviour, "intent", None),
                    start_time=time.time(),
                )
            self.active_traces[name].tick_count += 1

        elif status in (py_trees.common.Status.SUCCESS, py_trees.common.Status.FAILURE):
            trace = self.active_traces.pop(name, None)
            if trace:
                trace.end_time = time.time()
                trace.duration = trace.end_time - trace.start_time
                trace.status = "success" if status == py_trees.common.Status.SUCCESS else "failure"
                trace.feedback = behaviour.feedback_message
                self.completed_traces.append(trace)
```

### 7.2 甘特图数据生成

**位置**: `hmta-service/app/profiler/gantt_generator.py`

```python
from pydantic import BaseModel

class GanttBar(BaseModel):
    node_name: str
    intent: str | None
    entity_id: str | None
    start_sec: float
    end_sec: float
    duration_sec: float
    status: str
    command_level: str | None   # robot / human
    metadata: dict | None = None

class GanttRow(BaseModel):
    entity_id: str
    entity_type: str
    bars: list[GanttBar]

class GanttData(BaseModel):
    mission_start: float
    mission_end: float
    total_duration: float
    rows: list[GanttRow]

class GanttGenerator:
    def generate(self, traces: list[TraceRecord], mission_start: float) -> GanttData:
        by_entity: dict[str, list[GanttBar]] = {}

        for t in traces:
            if not t.entity_id:
                continue
            bar = GanttBar(
                node_name=t.node_name,
                intent=t.intent,
                entity_id=t.entity_id,
                start_sec=t.start_time - mission_start,
                end_sec=t.end_time - mission_start,
                duration_sec=t.duration,
                status=t.status,
                command_level=t.command_level,
            )
            by_entity.setdefault(t.entity_id, []).append(bar)

        mission_end = max((t.end_time for t in traces), default=mission_start)
        rows = [
            GanttRow(entity_id=eid, entity_type=self._infer_type(eid), bars=bars)
            for eid, bars in by_entity.items()
        ]
        return GanttData(
            mission_start=mission_start,
            mission_end=mission_end,
            total_duration=mission_end - mission_start,
            rows=rows,
        )
```

### 7.3 瓶颈分析引擎

**位置**: `hmta-service/app/profiler/bottleneck_analyzer.py`

**瓶颈判定规则** (来自设计文档 3.3.2):

| 规则 | 阈值 | 说明 |
|------|------|------|
| 单节点耗时占比过高 | > 30% 总时长 | 时间瓶颈 |
| 节点 tick 次数过多 | > 100 次 | 可能卡住 |
| 节点执行失败 | status = FAILURE | 需要关注 |
| humanGate 耗时过长 | > 20% 总时长 | 人工审批拖慢 |
| 人员决策被拒绝 | selected_option = reject | 方案不合理 |

```python
class BottleneckAnalyzer:
    THRESHOLDS = {
        "time_ratio": 0.3,
        "tick_count": 100,
        "human_ratio": 0.2,
    }

    def analyze(self, traces: list[TraceRecord], total_duration: float) -> BottleneckReport:
        bottlenecks = []
        for t in traces:
            ratio = t.duration / total_duration if total_duration > 0 else 0

            if ratio > self.THRESHOLDS["time_ratio"]:
                bottlenecks.append(Bottleneck(
                    node_name=t.node_name, entity_id=t.entity_id or "",
                    type="time_hog", duration_sec=t.duration, ratio=ratio,
                    suggestion=self._suggest(t, "time_hog"),
                ))

            if t.tick_count > self.THRESHOLDS["tick_count"]:
                bottlenecks.append(Bottleneck(
                    node_name=t.node_name, entity_id=t.entity_id or "",
                    type="stuck", duration_sec=t.duration, ratio=ratio,
                    suggestion=self._suggest(t, "stuck"),
                ))

            if t.status == "failure":
                bottlenecks.append(Bottleneck(
                    node_name=t.node_name, entity_id=t.entity_id or "",
                    type="failure", duration_sec=t.duration, ratio=ratio,
                    suggestion=self._suggest(t, "failure"),
                ))

        score = max(0, 100 - len(bottlenecks) * 15)
        return BottleneckReport(bottlenecks=bottlenecks, overall_health_score=score)
```

### 7.4 绩效摘要生成

**位置**: `hmta-service/app/profiler/performance_summary.py`

```python
class PerformanceSummary:
    def summarize(self, traces, fsm_history, total_duration) -> dict:
        return {
            "overview": self._overview(traces, total_duration),
            "by_entity": self._by_entity(traces),
            "by_entity_type": self._by_type(traces),
            "by_intent": self._by_intent(traces),
            "human_interaction": self._human_interaction(traces),
            "natural_language": self._to_natural_language(traces, total_duration),
        }

    def _to_natural_language(self, traces, total_duration) -> str:
        """生成可注入 LLM Prompt 的自然语言绩效摘要"""
        lines = [f"上一轮任务执行绩效：\n任务总耗时 {total_duration:.1f} 秒。\n"]

        # 按实体聚合
        by_entity = {}
        for t in traces:
            if t.entity_id:
                by_entity.setdefault(t.entity_id, []).append(t)

        for eid, entity_traces in by_entity.items():
            count = len(entity_traces)
            success = sum(1 for t in entity_traces if t.status == "success")
            avg_dur = sum(t.duration for t in entity_traces) / count
            rate = (success / count * 100) if count > 0 else 0
            intents = ", ".join(set(t.intent or "?" for t in entity_traces))
            lines.append(f"  {eid}: {count}个任务 (intent: {intents}), "
                         f"成功率 {rate:.0f}%, 平均耗时 {avg_dur:.1f}s")

        lines.append("\n请基于以上绩效优化本轮任务方案。")
        return "\n".join(lines)
```

### 7.5 Task Profiler 主入口

**位置**: `hmta-service/app/profiler/task_profiler.py`

```python
class TaskProfiler:
    def __init__(self):
        self.gantt_gen = GanttGenerator()
        self.bottleneck = BottleneckAnalyzer()
        self.summary = PerformanceSummary()

    def analyze(self, trace_collector: TraceCollector, fsm_manager: FSMManager,
                mission_start: float) -> ProfileResult:
        traces = trace_collector.completed_traces
        total_duration = (time.time() - mission_start) if traces else 0

        gantt = self.gantt_gen.generate(traces, mission_start)
        bottleneck = self.bottleneck.analyze(traces, total_duration)
        summary = self.summary.summarize(traces, fsm_manager.history, total_duration)

        return ProfileResult(
            gantt=gantt,
            bottlenecks=bottleneck,
            summary=summary,
            natural_language_summary=summary["natural_language"],
        )
```

### 7.6 结果发布 (Zenoh)

分析完成后通过 Zenoh 发布，Theia 后端转发到前端：

```python
# 在 engine.py 中，树执行完成后
profile = task_profiler.analyze(trace_collector, fsm_manager, mission_start)

zenoh.session.put("zho/bt/profiler/gantt", profile.gantt.model_dump_json())
zenoh.session.put("zho/bt/profiler/bottlenecks", profile.bottlenecks.model_dump_json())
zenoh.session.put("zho/bt/profiler/summary", json.dumps(profile.summary))
```

### 7.7 与贝叶斯闭环的集成

Task Profiler 分析完成后，在 Python 侧直接驱动贝叶斯更新：

```python
# 迁移到 Python 的 BayesianCompetence + UtilityCalculator
for trace in traces:
    if trace.entity_id and trace.intent:
        bayesian.record_outcome(
            entity_id=trace.entity_id,
            capability=trace.intent,
            success=(trace.status == "success"),
            had_intervention=("humanGate" in trace.node_name),
        )

# 下次 LangGraph Task Planner 调用时，
# 从 BayesianCompetence 获取最新的可靠性和效用分数
```

## Zenoh Topic 约定 (分析侧)

| Topic | 方向 | 用途 |
|-------|------|------|
| `zho/bt/profiler/gantt` | HMTA → Theia | 甘特图数据 JSON |
| `zho/bt/profiler/bottlenecks` | HMTA → Theia | 瓶颈分析报告 |
| `zho/bt/profiler/summary` | HMTA → Theia | 绩效摘要 (含自然语言) |

## 验收标准

- [ ] TraceCollector (py_trees Visitor) 实时记录节点生命周期
- [ ] GanttGenerator 从 trace 数据生成按实体分组的甘特图 JSON
- [ ] BottleneckAnalyzer 识别时间瓶颈、卡住、失败、人工慢
- [ ] PerformanceSummary 输出多维度统计和自然语言摘要
- [ ] 分析结果通过 Zenoh 发布，Theia 转发到前端
- [ ] 自然语言摘要可注入下一轮 LangGraph Prompt
- [ ] 贝叶斯模型在每次任务完成后自动更新
- [ ] 分析过程不影响执行侧运行
