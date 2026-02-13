# 能力 5：上帝视角任务绩效评估 / 绩效面板 详细设计

> 基于 Coze 工作流 + Ollama 大模型的动态绩效仪表板，根据任务上下文自动推理绩效指标并生成对应 UI。

---

## 1. 模块概述与边界

### 1.1 职责定义

| 做什么 | 不做什么 |
|---|---|
| 根据任务上下文推理应关注的绩效指标 | 不做任务规划（由能力 3 承担） |
| 动态生成 DashboardSpec（指标 + UI 布局） | 不管理设备连接（由能力 4 承担） |
| 前端动态渲染仪表板（组件库 + 栅格布局） | 不维护元数据（由能力 1 承担） |
| 每个组件自行订阅 Zenoh 实时数据刷新 | 不做 3D 渲染（由能力 2 承担） |
| 支持多种触发时机（任务开始/阶段切换/完成/空闲） | 不存储历史绩效数据（未来由 InfluxDB 承担） |
| 维护自主等级全局指标 | |

### 1.2 核心设计哲学：动态生成而非静态配置

传统绩效面板是预先配置好固定指标。K3 IDE 的绩效面板采用 **AI 驱动的动态生成**：

```
任务上下文 → Coze 工作流 → Ollama 推理指标 → DashboardSpec → 前端动态渲染
                                                    │
                                         不同任务 → 不同面板
```

**不同任务自动生成不同的绩效面板**：

| 任务类型 | AI 推理出的指标 | 生成的 UI 组件 |
|---|---|---|
| 仓库巡检 | 巡检覆盖率、电量趋势、步骤进度、ETA | ProgressRing + LineChart + StepTracker + Countdown |
| 物料搬运 | 搬运量、载荷利用率、往返次数、碰撞检测 | StatCard + GaugeChart + BarChart + StatCard |
| 多机协同搜索 | 区域覆盖热力图、设备分布、通信质量、发现率 | HeatMap + StatCard + LineChart + PieChart |
| 空间打点移动 | 距离/ETA、路径偏差、电量 | Countdown + LineChart + GaugeChart |
| 无任务（空闲） | 系统健康、资源利用率、自主等级、任务完成率 | StatCard + BarChart + GaugeChart + PieChart |

### 1.3 模块间依赖关系

```
   能力 4 (Zenoh Bus)     能力 1 (元数据)      能力 3 (Plan Mode)
       ▲                      ▲                     ▲
       │ 订阅实时数据          │ 查询设备状态         │ 任务上下文
       │ 发布 DashboardSpec   │                     │ 执行事件
       │                      │                     │
  ┌────┴──────────────────────┴─────────────────────┴────┐
  │                    能力 5 (绩效评估)                    │
  └──────────────────────────────────────────────────────┘
       ▲                      ▲
       │ 指标推理              │ 工作流编排
    Ollama LLM              Coze 工作流
```

---

## 2. 内部架构

```
┌───────────────────── 能力 5: 绩效评估面板 ──────────────────────┐
│                                                                  │
│  ┌─────────────────── 后端 (zho-core / zho-ai) ──────────────┐ │
│  │                                                             │ │
│  │  ┌────────────────────────────────────────────────────┐    │ │
│  │  │  DashboardOrchestrator (编排层)                      │    │ │
│  │  │                                                    │    │ │
│  │  │  • 监听任务生命周期事件                               │    │ │
│  │  │  • 触发 Coze 工作流生成 DashboardSpec                │    │ │
│  │  │  • 发布 DashboardSpec → Zenoh                       │    │ │
│  │  └──────────────┬─────────────────────────────────────┘    │ │
│  │                 │                                           │ │
│  │  ┌──────────────▼──────────┐  ┌─────────────────────────┐ │ │
│  │  │ MetricInferenceEngine   │  │ MetricComputer           │ │ │
│  │  │ (Coze Node 1)           │  │ (Coze Node 2)            │ │ │
│  │  │                         │  │                          │ │ │
│  │  │ • 调用 Ollama 推理      │  │ • 绑定 Zenoh Topic       │ │ │
│  │  │ • 输出指标列表          │  │ • 计算衍生指标            │ │ │
│  │  │ • 选择 UI 组件          │  │ • 发布到 metrics/*       │ │ │
│  │  │ • 生成布局方案          │  │                          │ │ │
│  │  └─────────────────────────┘  └─────────────────────────┘ │ │
│  └─────────────────────────────────────────────────────────────┘ │
│                                                                  │
│  ┌─────────────────── 前端 (新增 zho-perf-panel) ────────────┐ │
│  │                                                             │ │
│  │  ┌───────────────────────────────────────────────────────┐ │ │
│  │  │ DynamicDashboardRenderer (动态仪表板渲染器)             │ │ │
│  │  │                                                       │ │ │
│  │  │ • 订阅 Zenoh: zho/dashboard/config                    │ │ │
│  │  │ • 解析 DashboardSpec → 实例化 React 组件               │ │ │
│  │  │ • 管理栅格布局                                         │ │ │
│  │  └───────────────────────────────────────────────────────┘ │ │
│  │                                                             │ │
│  │  ┌───────────────────────────────────────────────────────┐ │ │
│  │  │ UI 组件库 (9 个可复用组件)                              │ │ │
│  │  │                                                       │ │ │
│  │  │ ProgressRing │ LineChart │ BarChart │ StepTracker      │ │ │
│  │  │ StatCard │ HeatMap │ Countdown │ GaugeChart │ PieChart │ │ │
│  │  │                                                       │ │ │
│  │  │ 每个组件:                                              │ │ │
│  │  │ • 接收 props (label, dataSource, thresholds)          │ │ │
│  │  │ • 自行订阅 Zenoh Topic 获取实时数据                    │ │ │
│  │  │ • 内置告警着色逻辑                                     │ │ │
│  │  └───────────────────────────────────────────────────────┘ │ │
│  └─────────────────────────────────────────────────────────────┘ │
└──────────────────────────────────────────────────────────────────┘
```

**子模块清单**：

| 子模块 | 包 | 类型 | 职责 |
|---|---|---|---|
| `DashboardOrchestrator` | zho-ai / zho-core | 后端 | 监听任务事件，触发仪表板生成 |
| `MetricInferenceEngine` | zho-ai | 后端 | 调用 Ollama 推理指标 + UI 组件 |
| `MetricComputer` | zho-core | 后端 | 计算衍生指标，发布到 Zenoh |
| `DynamicDashboardRenderer` | zho-perf-panel | 前端 | 动态渲染仪表板 |
| `UI 组件库 (9 个)` | zho-perf-panel | 前端 | 可复用的绩效可视化组件 |
| `PerformancePanelWidget` | zho-perf-panel | 前端 | Theia ReactWidget 容器 |

---

## 3. 前端设计

### 3.1 PerformancePanelWidget

**文件**: `packages/zho-perf-panel/src/browser/perf-panel-widget.tsx`

**注册位置**: Theia 底部面板 (BottomPanel)

**UI 结构**（以"仓库巡检"任务为例）:

```
┌──────────────────────────────────────────────────────────────────┐
│ ▎ 任务绩效: 仓库巡检 — dog-A                         [grid-2x2] │
├──────────────────────────────────────────────────────────────────┤
│                                                                  │
│  ┌──────────────────────┐  ┌──────────────────────────────────┐ │
│  │   巡检覆盖率          │  │  电量趋势                        │ │
│  │                      │  │                                  │ │
│  │      ╭───╮           │  │   100%  ╲                        │ │
│  │      │72%│           │  │   80%    ╲___                    │ │
│  │      ╰───╯           │  │   60%        ╲___  ← 当前 62%    │ │
│  │                      │  │   40%                             │ │
│  │  ProgressRing        │  │  LineChart                        │ │
│  └──────────────────────┘  └──────────────────────────────────┘ │
│                                                                  │
│  ┌──────────────────────┐  ┌──────────────────────────────────┐ │
│  │   执行步骤            │  │  预计完成时间                     │ │
│  │                      │  │                                  │ │
│  │  ①─②─③─④─⑤         │  │      ┌───────┐                   │ │
│  │     ▲ Step 2/5      │  │      │ 02:30 │                   │ │
│  │                      │  │      └───────┘                   │ │
│  │  StepTracker         │  │  Countdown                       │ │
│  └──────────────────────┘  └──────────────────────────────────┘ │
│                                                                  │
└──────────────────────────────────────────────────────────────────┘
```

### 3.2 DynamicDashboardRenderer

**文件**: `packages/zho-perf-panel/src/browser/dashboard-renderer.tsx`

```typescript
@injectable()
export class DynamicDashboardRenderer {

    /** 当前 DashboardSpec */
    protected currentSpec: DashboardSpec | null = null;

    /** 订阅 Zenoh 获取新配置 */
    async start(): Promise<void> {
        // 通过 Theia RPC 订阅后端的 DashboardSpec 推送
        this.backendService.onDashboardConfigChanged((spec: DashboardSpec) => {
            this.currentSpec = spec;
            this.renderDashboard(spec);
        });
    }

    /** 根据 DashboardSpec 渲染仪表板 */
    renderDashboard(spec: DashboardSpec): React.ReactNode {
        const sortedPanels = spec.panels.sort((a, b) => a.priority - b.priority);
        const layoutClass = this.getLayoutClass(spec.layout);

        return (
            <div className={`dashboard-grid ${layoutClass}`}>
                {sortedPanels.map((panel, idx) => (
                    <div key={idx}
                         className="dashboard-cell"
                         style={{ gridColumn: `span ${panel.gridSpan || 1}` }}>
                        {this.instantiateComponent(panel)}
                    </div>
                ))}
            </div>
        );
    }

    /** 根据 PanelSpec 实例化对应 React 组件 */
    protected instantiateComponent(panel: PanelSpec): React.ReactNode {
        const ComponentMap: Record<string, React.ComponentType<any>> = {
            ProgressRing,
            LineChart,
            BarChart,
            StepTracker,
            StatCard,
            HeatMap,
            Countdown,
            GaugeChart,
            PieChart,
        };

        const Component = ComponentMap[panel.component];
        if (!Component) {
            return <div>Unknown: {panel.component}</div>;
        }

        return <Component {...panel.props} />;
    }

    /** 布局方案 → CSS Grid 类名 */
    protected getLayoutClass(layout: string): string {
        switch (layout) {
            case 'grid-2x2': return 'grid-cols-2 grid-rows-2';
            case 'grid-2x3': return 'grid-cols-3 grid-rows-2';
            case 'grid-3x3': return 'grid-cols-3 grid-rows-3';
            case 'single-focus': return 'grid-cols-1';
            case 'summary': return 'grid-cols-4';
            default: return 'grid-cols-2';
        }
    }
}
```

### 3.3 UI 组件库

每个组件遵循统一接口：

```typescript
/** 组件通用 Props */
interface MetricComponentProps {
    /** 组件标签 */
    label: string;
    /** Zenoh Topic — 组件自行订阅获取数据 */
    dataSource: string;
    /** 数据字段（从消息中提取） */
    field?: string;
    /** 时间窗口（趋势图用） */
    window?: string;
    /** 阈值（用于告警着色） */
    thresholds?: { warn: number; danger: number };
}
```

**9 个组件详细说明**:

| 组件 | 用途 | 数据源示例 | 视觉表现 |
|---|---|---|---|
| `ProgressRing` | 百分比指标（覆盖率/完成率） | `zho/metrics/coverage` | 环形进度条，按阈值变色 |
| `LineChart` | 时序趋势（电量/速度/偏差） | `zho/device/dog-A/state` field=`battery` | 折线图，window 内的历史数据 |
| `BarChart` | 对比指标（多设备/多批次） | `zho/metrics/utilization` | 柱状图 |
| `StepTracker` | 步骤进度（计划执行步骤） | `zho/plan/{id}/execution` | 线性步骤指示器 ①─②─③ |
| `StatCard` | 单值指标（偏差次数/碰撞数） | `zho/metrics/deviations` | 大字数值 + 趋势箭头 |
| `HeatMap` | 区域覆盖（搜索覆盖热力图） | `zho/metrics/area-coverage` | 二维热力图 |
| `Countdown` | 倒计时/ETA | `zho/metrics/eta` | MM:SS 大字 |
| `GaugeChart` | 仪表盘指标（负载率/电量） | `zho/device/dog-A/state` field=`battery` | 扇形仪表盘 |
| `PieChart` | 占比分布（任务成功率） | `zho/metrics/task-stats` | 饼图/环形图 |

**组件内部数据订阅机制**:

```typescript
/** 示例: ProgressRing 组件 */
const ProgressRing: React.FC<MetricComponentProps> = ({ label, dataSource, field, thresholds }) => {
    const [value, setValue] = React.useState(0);

    React.useEffect(() => {
        // 通过 Theia RPC 订阅 Zenoh Topic
        const dispose = zenohSubscription.subscribe(dataSource, (data: any) => {
            const v = field ? data[field] : data.value;
            setValue(typeof v === 'number' ? v : parseFloat(v));
        });
        return () => dispose();
    }, [dataSource, field]);

    const color = getThresholdColor(value, thresholds);

    return (
        <div className="metric-card">
            <div className="metric-label">{label}</div>
            <svg className="progress-ring" ...>
                {/* 环形进度条 SVG */}
            </svg>
            <div className="metric-value" style={{ color }}>{(value * 100).toFixed(0)}%</div>
        </div>
    );
};
```

### 3.4 告警着色逻辑

```typescript
function getThresholdColor(value: number, thresholds?: { warn: number; danger: number }): string {
    if (!thresholds) return 'var(--theia-foreground)';  // 默认色

    if (value >= thresholds.danger) return '#f44336';   // 红色 — 危险
    if (value >= thresholds.warn)   return '#ff9800';   // 橙色 — 警告
    return '#4caf50';                                    // 绿色 — 正常
}

// 反向阈值（如电量，低 = 危险）
function getInverseThresholdColor(value: number, thresholds?: { warn: number; danger: number }): string {
    if (!thresholds) return 'var(--theia-foreground)';

    if (value <= thresholds.danger) return '#f44336';
    if (value <= thresholds.warn)   return '#ff9800';
    return '#4caf50';
}
```

---

## 4. 后端设计

### 4.1 DashboardOrchestrator (编排层)

**文件**: `packages/zho-ai/src/node/dashboard-orchestrator.ts`（新增）

```typescript
@injectable()
export class DashboardOrchestrator {

    @inject(MetricInferenceEngine)
    protected inferenceEngine!: MetricInferenceEngine;

    @inject(ZenohClient) @optional()
    protected zenohClient?: ZenohClient;

    // 事件
    protected readonly onDashboardConfigEmitter = new Emitter<DashboardSpec>();
    readonly onDashboardConfig: Event<DashboardSpec> = this.onDashboardConfigEmitter.event;

    /**
     * 启动 — 订阅任务生命周期事件
     */
    async start(): Promise<void> {
        // 订阅 Plan Mode 状态变化
        this.orchestrator.onStateChange(async (event) => {
            await this.handleTaskEvent(event);
        });

        // 订阅执行器事件
        this.planExecutor.onExecutionEvent(async (event) => {
            if (event.type === 'completed' || event.type === 'failed') {
                await this.generateDashboard('task_complete', event.planId);
            }
        });

        // 初始状态: 生成空闲仪表板
        await this.generateDashboard('idle');
    }

    /**
     * 处理任务事件 → 触发仪表板生成
     */
    protected async handleTaskEvent(event: OrchestratorEvent): Promise<void> {
        switch (event.state) {
            case 'EXECUTING':
                await this.generateDashboard('task_start', event.planId, event.goalId);
                break;
            case 'REPLANNING':
                await this.generateDashboard('phase_change', event.planId, event.goalId);
                break;
            case 'COMPLETED':
                await this.generateDashboard('task_complete', event.planId);
                break;
        }
    }

    /**
     * 生成仪表板配置
     */
    protected async generateDashboard(
        trigger: DashboardSpec['trigger'],
        planId?: string,
        goalId?: string
    ): Promise<void> {
        // 收集任务上下文
        const taskContext = this.buildTaskContext(trigger, planId, goalId);

        // 调用推理引擎生成 DashboardSpec
        const spec = await this.inferenceEngine.infer(taskContext);

        // 发布到 Zenoh
        if (this.zenohClient?.isConnected()) {
            await this.zenohClient.publish(
                'zho/dashboard/config',
                JSON.stringify(spec)
            );
        }

        // 发射事件（前端通过 RPC 订阅）
        this.onDashboardConfigEmitter.fire(spec);
    }

    /**
     * 构建任务上下文（供 LLM 推理）
     */
    protected buildTaskContext(
        trigger: string,
        planId?: string,
        goalId?: string
    ): TaskContext {
        return {
            trigger,
            planId,
            goalId,
            currentGoal: this.orchestrator.getCurrentGoal(),
            currentPlan: this.orchestrator.getCurrentPlan(),
            entityContexts: this.contextIndexer.getAllContexts(),
            executionStatus: this.planExecutor.getStatus(),
            registryStats: this.centralRegistry.getStats(),
        };
    }
}
```

**触发时机**:

| 触发事件 | trigger 值 | 说明 |
|---|---|---|
| 新任务开始执行 | `task_start` | 全量生成新仪表板 |
| 任务阶段切换（如重规划） | `phase_change` | 局部更新面板 |
| 任务完成/失败 | `task_complete` | 切换为结果总结面板 |
| 无任务运行 | `idle` | 全局概览（系统健康） |

### 4.2 MetricInferenceEngine (指标推理引擎)

**文件**: `packages/zho-ai/src/node/metric-inference-engine.ts`（新增）

```typescript
@injectable()
export class MetricInferenceEngine {

    @inject(AIService) @optional()
    protected aiService?: AIService;

    /**
     * 根据任务上下文推理绩效指标和 UI 布局
     *
     * Coze 工作流 Node 1: 指标推理 + UI 选择
     */
    async infer(taskContext: TaskContext): Promise<DashboardSpec> {
        const prompt = this.buildPrompt(taskContext);

        if (this.aiService) {
            try {
                const llmResponse = await this.aiService.chat(prompt);
                const spec = this.parseLLMResponse(llmResponse, taskContext);
                if (spec) return spec;
            } catch (error) {
                console.warn('[MetricInference] LLM inference failed, using fallback:', error);
            }
        }

        // 兜底: 基于规则生成
        return this.fallbackGenerate(taskContext);
    }

    /**
     * 构建 LLM Prompt
     */
    protected buildPrompt(ctx: TaskContext): string {
        return `你是一个绩效分析专家。请根据以下任务上下文，推理应该展示哪些绩效指标，并选择合适的 UI 组件。

任务信息:
- 触发原因: ${ctx.trigger}
- 任务动作: ${ctx.currentGoal?.action || '无'}
- 目标实体: ${ctx.currentGoal?.targets?.map(t => t.id).join(', ') || '无'}
- 计划步骤数: ${ctx.currentPlan?.steps?.length || 0}
- 执行进度: ${ctx.executionStatus?.progress || 0}%
- 在线设备数: ${ctx.registryStats?.byStatus?.online || 0}

可选 UI 组件: ProgressRing, LineChart, BarChart, StepTracker, StatCard, HeatMap, Countdown, GaugeChart, PieChart

请返回 JSON 格式的 DashboardSpec:
{
  "layout": "grid-2x2",
  "panels": [
    {
      "component": "组件名",
      "props": { "label": "指标名", "dataSource": "zho/...", "field": "字段名" },
      "priority": 1
    }
  ]
}`;
    }

    /**
     * 解析 LLM 响应为 DashboardSpec
     */
    protected parseLLMResponse(response: string, ctx: TaskContext): DashboardSpec | null {
        try {
            // 提取 JSON 块
            const jsonMatch = response.match(/\{[\s\S]*\}/);
            if (!jsonMatch) return null;

            const parsed = JSON.parse(jsonMatch[0]);

            return {
                taskId: ctx.planId || 'idle',
                trigger: ctx.trigger as DashboardSpec['trigger'],
                layout: parsed.layout || 'grid-2x2',
                panels: parsed.panels || [],
                timestamp: Date.now(),
            };
        } catch {
            return null;
        }
    }

    /**
     * 规则兜底生成
     */
    protected fallbackGenerate(ctx: TaskContext): DashboardSpec {
        const action = ctx.currentGoal?.action || '';
        const panels: PanelSpec[] = [];

        if (ctx.trigger === 'idle' || !ctx.currentGoal) {
            // 空闲: 系统概览
            panels.push(
                { component: 'StatCard', props: { label: '在线设备', dataSource: 'zho/metrics/online-count' }, priority: 1 },
                { component: 'BarChart', props: { label: '资源利用率', dataSource: 'zho/metrics/utilization' }, priority: 2 },
                { component: 'GaugeChart', props: { label: '自主等级', dataSource: 'zho/metrics/autonomy-level' }, priority: 3 },
                { component: 'PieChart', props: { label: '任务完成率', dataSource: 'zho/metrics/task-stats' }, priority: 4 },
            );
            return { taskId: 'idle', trigger: 'idle', layout: 'grid-2x2', panels, timestamp: Date.now() };
        }

        // 通用指标
        const entityId = ctx.currentGoal.targets?.[0]?.id;
        if (entityId) {
            panels.push({
                component: 'GaugeChart',
                props: { label: '电量', dataSource: `zho/device/${entityId}/state`, field: 'battery',
                         thresholds: { warn: 0.3, danger: 0.15 } },
                priority: 10,
            });
        }

        // 根据任务动作添加特定指标
        if (action === 'patrol' || action === 'inspect') {
            panels.push(
                { component: 'ProgressRing', props: { label: '巡检覆盖率', dataSource: 'zho/metrics/coverage' }, priority: 1 },
                { component: 'StepTracker', props: { label: '执行步骤', dataSource: `zho/plan/${ctx.planId}/execution` }, priority: 2 },
                { component: 'Countdown', props: { label: 'ETA', dataSource: 'zho/metrics/eta' }, priority: 3 },
            );
        } else if (action === 'move') {
            panels.push(
                { component: 'Countdown', props: { label: 'ETA', dataSource: 'zho/metrics/eta' }, priority: 1 },
                { component: 'LineChart', props: { label: '路径偏差', dataSource: 'zho/metrics/deviation', window: '5m' }, priority: 2 },
            );
        } else {
            panels.push(
                { component: 'StepTracker', props: { label: '执行步骤', dataSource: `zho/plan/${ctx.planId}/execution` }, priority: 1 },
                { component: 'StatCard', props: { label: '偏差次数', dataSource: 'zho/metrics/deviations' }, priority: 2 },
            );
        }

        const layout = panels.length <= 2 ? 'grid-2x2' : panels.length <= 4 ? 'grid-2x2' : 'grid-2x3';

        return { taskId: ctx.planId || 'unknown', trigger: ctx.trigger as DashboardSpec['trigger'], layout, panels, timestamp: Date.now() };
    }
}
```

### 4.3 MetricComputer (指标计算器)

**文件**: `packages/zho-core/src/metrics/metric-computer.ts`（新增）

```typescript
@injectable()
export class MetricComputer {

    @inject(ZenohClient) @optional()
    protected zenohClient?: ZenohClient;

    @inject(ContextIndexer)
    protected contextIndexer!: ContextIndexer;

    protected computeTimer?: NodeJS.Timeout;

    /**
     * 启动定期计算
     */
    async start(): Promise<void> {
        // 每 2 秒计算一次衍生指标
        this.computeTimer = setInterval(() => this.computeAll(), 2000);
    }

    /**
     * 计算并发布所有衍生指标
     */
    protected async computeAll(): Promise<void> {
        await Promise.all([
            this.computeOnlineCount(),
            this.computeUtilization(),
            this.computeAutonomyLevel(),
        ]);
    }

    /** 在线设备数 */
    protected async computeOnlineCount(): Promise<void> {
        const all = this.contextIndexer.getAllContexts();
        const online = all.filter(c => c.state !== 'ERROR').length;
        await this.publish('zho/metrics/online-count', { value: online, total: all.length });
    }

    /** 资源利用率 */
    protected async computeUtilization(): Promise<void> {
        const all = this.contextIndexer.getAllContexts();
        const working = all.filter(c => c.state === 'WORKING').length;
        const rate = all.length > 0 ? working / all.length : 0;
        await this.publish('zho/metrics/utilization', { value: rate, working, total: all.length });
    }

    /** 自主等级 */
    protected async computeAutonomyLevel(): Promise<void> {
        // 基于当前系统状态推算自主等级
        await this.publish('zho/metrics/autonomy-level', { value: 4, label: 'Level 4: 高度自主' });
    }

    /** 发布指标到 Zenoh */
    protected async publish(topic: string, data: any): Promise<void> {
        if (this.zenohClient?.isConnected()) {
            await this.zenohClient.publish(topic, JSON.stringify({
                ...data,
                timestamp: Date.now(),
            }));
        }
    }

    stop(): void {
        if (this.computeTimer) {
            clearInterval(this.computeTimer);
        }
    }
}
```

---

## 5. 算法块设计

### 5.1 Coze 工作流（4 个节点）

```
┌────────┐    ┌─────────────┐    ┌──────────┐    ┌──────────┐
│ Start  │──→│ 指标推理     │──→│ 绑定数据源│──→│ 发布配置  │
│        │    │ (Ollama LLM) │    │ (Zenoh)  │    │ (Zenoh)  │
└────────┘    └─────────────┘    └──────────┘    └──────────┘
                    │                   │               │
                    ▼                   ▼               ▼
              输入: TaskContext    输出: 指标列表     DashboardSpec
              → 推理应关注的      + Zenoh Topic     → zho/dashboard/config
                绩效指标          绑定关系
              → 选择 UI 组件
              → 确定布局
```

**Node 1 - 指标推理**:
- 输入: 任务类型、目标实体、计划步骤、当前状态
- 处理: Ollama LLM 推理
- 输出: `{metrics: [{name, component, dataSource}], layout}`

**Node 2 - 绑定数据源**:
- 输入: 指标列表
- 处理: 将每个指标绑定到具体的 Zenoh Topic
- 输出: 完整的 PanelSpec[]

**Node 3 - 发布配置**:
- 输入: 完整 DashboardSpec
- 处理: 序列化为 JSON
- 输出: Zenoh publish → `zho/dashboard/config`

### 5.2 自主等级模型

```
自主等级评估 (简化模型):

Level 1 (远程遥控):  所有指令均为人工发出
Level 2 (辅助自主):  系统能执行单步指令
Level 3 (条件自主):  系统能自主执行计划，异常时人工接管
Level 4 (高度自主):  系统自主规划 + 执行，人仅监督/审批
Level 5 (完全自主):  系统完全自主，人仅在战略层面介入

当前系统设计目标: Level 4
- Plan Mode 自主生成计划 → ✓
- Decision Gate 人在回路审批 → ✓
- 自动偏差检测与重规划 → ✓
- 仅在重大异常时需要人工干预 → ✓
```

---

## 6. 数据结构

### 6.1 DashboardSpec (核心数据结构)

```typescript
/** 仪表板配置 — 由 Coze 工作流生成，前端动态渲染 */
interface DashboardSpec {
    /** 生成此配置的任务 ID */
    taskId: string;
    /** 触发原因 */
    trigger: 'task_start' | 'phase_change' | 'task_complete' | 'idle';
    /** 布局方案 */
    layout: 'grid-2x2' | 'grid-2x3' | 'grid-3x3' | 'single-focus' | 'summary';
    /** 面板组件列表 */
    panels: PanelSpec[];
    /** 配置生成时间戳 */
    timestamp: number;
}

interface PanelSpec {
    /** 组件类型 — 对应 UI 组件库中的组件 */
    component: 'ProgressRing' | 'LineChart' | 'BarChart' | 'StepTracker'
             | 'StatCard' | 'HeatMap' | 'Countdown' | 'GaugeChart' | 'PieChart';
    /** 组件属性 */
    props: {
        label: string;
        /** Zenoh Topic — 组件自行订阅此 Topic 获取实时数据 */
        dataSource: string;
        /** 数据字段（从 Topic 消息中提取） */
        field?: string;
        /** 时间窗口（用于趋势图） */
        window?: string;
        /** 阈值（用于告警着色） */
        thresholds?: { warn: number; danger: number };
    };
    /** 优先级（1=最高，影响布局位置） */
    priority: number;
    /** 栅格占位 */
    gridSpan?: number;
}
```

### 6.2 TaskContext (推理输入)

```typescript
interface TaskContext {
    trigger: string;
    planId?: string;
    goalId?: string;
    currentGoal: MissionGoal | null;
    currentPlan: ProposedPlan | null;
    entityContexts: EntitySnapshot[];
    executionStatus: ExecutionStatus | null;
    registryStats: RegistryStats;
}
```

### 6.3 Zenoh 指标 Topic

```
zho/
├── dashboard/
│   └── config                    # DashboardSpec (JSON)
│
├── metrics/
│   ├── online-count              # { value: 3, total: 5 }
│   ├── utilization               # { value: 0.6, working: 3, total: 5 }
│   ├── autonomy-level            # { value: 4, label: "Level 4" }
│   ├── coverage                  # { value: 0.72 }
│   ├── eta                       # { value: 150000 } (ms)
│   ├── deviation                 # { value: 0.3 } (m)
│   ├── deviations                # { value: 2 } (count)
│   ├── task-stats                # { success: 12, failed: 1, running: 1 }
│   └── area-coverage             # { grid: [[0.1, 0.5], ...] }
│
└── device/{id}/state             # 设备原始状态 (组件直接订阅)
```

---

## 7. 接口契约

### 7.1 对外暴露接口

| 接口 | 消费方 | 说明 |
|---|---|---|
| `DashboardOrchestrator.onDashboardConfig` | 前端 PerformancePanel | DashboardSpec 推送 |
| `MetricComputer.publish()` | Zenoh 订阅者 | 衍生指标发布 |

### 7.2 依赖的上游接口

| 上游模块 | 接口 | 说明 |
|---|---|---|
| 能力 3 (Orchestrator) | `onStateChange` | 任务生命周期事件 |
| 能力 3 (Orchestrator) | `getCurrentGoal()` | 当前任务目标 |
| 能力 3 (Orchestrator) | `getCurrentPlan()` | 当前计划 |
| 能力 3 (PlanExecutor) | `onExecutionEvent` | 执行进度事件 |
| 能力 3 (PlanExecutor) | `getStatus()` | 执行状态 |
| 能力 1 (ContextIndexer) | `getAllContexts()` | 全量设备状态 |
| 能力 1 (CentralRegistry) | `getStats()` | 资源统计 |
| 能力 4 (ZenohClient) | `publish()` | 发布 DashboardSpec 和指标 |
| 能力 4 (ZenohClient) | `subscribe()` | 订阅设备状态 |
| Ollama (本地 LLM) | HTTP API | 指标推理 |
| Coze (本地工作流) | HTTP API | 工作流编排 |

---

## 8. 数据流转

### 8.1 仪表板生成完整流

```mermaid
sequenceDiagram
    participant Plan as 能力3_PlanMode
    participant DashOrch as DashboardOrchestrator
    participant MIE as MetricInferenceEngine
    participant LLM as Ollama_LLM
    participant Zenoh as Zenoh_Bus
    participant Panel as 绩效面板

    Plan->>Plan: 任务开始执行
    Plan->>DashOrch: onStateChange(EXECUTING)
    DashOrch->>DashOrch: buildTaskContext()
    DashOrch->>MIE: infer(taskContext)
    MIE->>LLM: chat(prompt) — 推理指标
    LLM-->>MIE: JSON {layout, panels}
    MIE->>MIE: parseLLMResponse() → DashboardSpec
    MIE-->>DashOrch: DashboardSpec
    DashOrch->>Zenoh: publish("zho/dashboard/config", spec)
    DashOrch->>Panel: onDashboardConfig(spec)
    
    Panel->>Panel: renderDashboard(spec)
    Panel->>Panel: 实例化组件: ProgressRing, LineChart, ...
    
    loop 每个组件独立
        Panel->>Zenoh: subscribe(panel.props.dataSource)
        Zenoh-->>Panel: 实时数据
        Panel->>Panel: 更新组件显示
    end
```

### 8.2 衍生指标计算流

```mermaid
sequenceDiagram
    participant Robot as 机器人
    participant Zenoh as Zenoh_Bus
    participant CI as ContextIndexer
    participant MC as MetricComputer
    participant Panel as 绩效面板组件

    Robot->>Zenoh: Pub zho/device/dog-A/state
    Zenoh->>CI: handleDeviceState()
    CI->>CI: 更新 EntitySnapshot

    loop 每 2 秒
        MC->>CI: getAllContexts()
        MC->>MC: computeOnlineCount()
        MC->>MC: computeUtilization()
        MC->>MC: computeAutonomyLevel()
        MC->>Zenoh: Pub zho/metrics/online-count
        MC->>Zenoh: Pub zho/metrics/utilization
        MC->>Zenoh: Pub zho/metrics/autonomy-level
    end

    Zenoh->>Panel: Sub zho/metrics/* → 组件实时更新
```

### 8.3 任务完成 → 总结面板

```mermaid
sequenceDiagram
    participant PE as PlanExecutor
    participant DashOrch as DashboardOrchestrator
    participant MIE as MetricInferenceEngine
    participant Panel as 绩效面板

    PE->>PE: 计划执行完成
    PE->>DashOrch: onExecutionEvent(completed)
    DashOrch->>DashOrch: trigger = 'task_complete'
    DashOrch->>MIE: infer(taskContext)
    
    Note over MIE: LLM 推理总结型指标:<br/>任务耗时、能耗、偏差统计、成功率
    
    MIE-->>DashOrch: DashboardSpec{layout:'summary', panels:[...]}
    DashOrch->>Panel: 切换为总结面板
    Panel->>Panel: 渲染: StatCard(耗时) + StatCard(能耗) + PieChart(成功率) + BarChart(偏差)
```

---

## 9. 降级策略（P1-5 补充）

### 9.1 降级场景矩阵

| 故障场景 | 影响范围 | 降级级别 | 恢复条件 |
|---|---|---|---|
| **LLM (Ollama) 不可用** | 无法推理指标/布局 | L2 规则降级 | Ollama 健康检查恢复 |
| **Coze 工作流不可用** | 整个绩效生成链路中断 | L2 规则降级 | Coze Runtime 健康检查恢复 |
| **Zenoh 部分断连** | 部分指标数据缺失 | L1 局部降级 | 对应 Topic 重新收到消息 |
| **Zenoh 完全断连** | 所有实时数据丢失 | L3 静态降级 | Zenoh Router 恢复 |
| **单个指标数据超时** | 某个面板无数据 | L0 组件降级 | 该 Topic 恢复推送 |
| **前端渲染错误** | 某个 UI 组件崩溃 | L0 组件降级 | 重新加载组件 |

### 9.2 降级实现

#### L0：组件级降级（单个 Panel 数据缺失）

```typescript
// 每个 UI 组件内置数据健康检测
const MetricComponent: React.FC<MetricComponentProps> = ({ label, dataSource, ... }) => {
    const { data, lastUpdated, error } = useZenohSubscription(dataSource);

    // 数据超时检测（默认 10s 无更新）
    const isStale = Date.now() - lastUpdated > 10000;
    const hasError = error !== null;

    if (hasError) {
        return <StalePanel label={label} message="数据源连接失败" icon="⚠️" />;
    }
    if (isStale) {
        return (
            <div className="stale-overlay">
                <OriginalComponent data={data} />
                <div className="stale-badge">数据延迟 {formatDuration(Date.now() - lastUpdated)}</div>
            </div>
        );
    }
    return <OriginalComponent data={data} />;
};
```

**效果**：单个面板显示"数据延迟"徽标，其他面板不受影响。

#### L1：局部降级（部分 Zenoh Topic 断连）

```typescript
// DynamicDashboardRenderer 级别的降级处理
class DashboardDegradationManager {
    /** 检测哪些 Panel 的数据源不可用 */
    checkPanelHealth(spec: DashboardSpec): PanelHealthReport[] {
        return spec.panels.map(panel => {
            const healthy = this.zenohClient.isTopicAlive(panel.props.dataSource);
            return {
                panelId: panel.props.label,
                healthy,
                fallback: healthy ? null : this.getFallbackStrategy(panel),
            };
        });
    }

    /** 面板级降级策略 */
    private getFallbackStrategy(panel: PanelSpec): FallbackAction {
        switch (panel.component) {
            case 'LineChart': case 'BarChart':
                // 趋势图：显示最后已知数据 + "已冻结"标记
                return { action: 'freeze', message: '数据已冻结，等待恢复' };
            case 'StatCard': case 'GaugeChart':
                // 实时数值：显示 "--" 占位
                return { action: 'placeholder', message: '--' };
            case 'ProgressRing': case 'StepTracker':
                // 进度类：保持最后状态
                return { action: 'hold_last', message: '进度暂停更新' };
            default:
                return { action: 'hide', message: '' };
        }
    }
}
```

**效果**：不可用的面板自动降级（冻结/占位），可用的面板正常工作。

#### L2：规则降级（LLM/Coze 不可用）

当 Coze 工作流或 Ollama 不可用时，绩效生成回退到预定义规则：

```typescript
// packages/zho-core/src/performance/rule-based-fallback.ts

@injectable()
export class RuleBasedDashboardFallback {
    /** 根据任务类型返回预定义的 DashboardSpec */
    generateFallback(taskType: string, entities: string[]): DashboardSpec {
        const PRESET_DASHBOARDS: Record<string, DashboardSpec> = {
            'patrol': {
                taskId: 'fallback',
                trigger: 'task_start',
                layout: 'grid-2x2',
                panels: [
                    { component: 'ProgressRing', props: { label: '巡检进度', dataSource: 'zho/metrics/coverage' }, priority: 1 },
                    { component: 'StatCard', props: { label: '在线设备', dataSource: 'zho/metrics/online-count' }, priority: 2 },
                    { component: 'GaugeChart', props: { label: '电量', dataSource: `zho/device/${entities[0]}/state`, field: 'battery' }, priority: 3 },
                    { component: 'LineChart', props: { label: '位移轨迹', dataSource: 'zho/metrics/distance', window: '10m' }, priority: 4 },
                ],
                timestamp: Date.now(),
            },
            'move': {
                taskId: 'fallback',
                trigger: 'task_start',
                layout: 'grid-2x2',
                panels: [
                    { component: 'StepTracker', props: { label: '执行步骤', dataSource: 'zho/metrics/step-progress' }, priority: 1 },
                    { component: 'Countdown', props: { label: '预计到达', dataSource: 'zho/metrics/eta' }, priority: 2 },
                    { component: 'StatCard', props: { label: '偏差', dataSource: 'zho/metrics/deviation' }, priority: 3 },
                    { component: 'GaugeChart', props: { label: '电量', dataSource: `zho/device/${entities[0]}/state`, field: 'battery' }, priority: 4 },
                ],
                timestamp: Date.now(),
            },
            // 默认通用面板
            'default': {
                taskId: 'fallback',
                trigger: 'task_start',
                layout: 'grid-2x2',
                panels: [
                    { component: 'StatCard', props: { label: '在线设备', dataSource: 'zho/metrics/online-count' }, priority: 1 },
                    { component: 'StatCard', props: { label: '利用率', dataSource: 'zho/metrics/utilization' }, priority: 2 },
                    { component: 'LineChart', props: { label: '系统健康度', dataSource: 'zho/metrics/health', window: '30m' }, priority: 3 },
                    { component: 'PieChart', props: { label: '任务完成率', dataSource: 'zho/metrics/completion-rate' }, priority: 4 },
                ],
                timestamp: Date.now(),
            },
        };

        return PRESET_DASHBOARDS[taskType] || PRESET_DASHBOARDS['default'];
    }
}
```

**效果**：使用预定义模板替代 AI 推理，仪表板仍可显示，但不具备智能适配能力。

#### L3：静态降级（Zenoh 完全断连）

```typescript
// Zenoh 完全不可用时的最终兜底
class StaticDashboardFallback {
    generate(): DashboardSpec {
        return {
            taskId: 'static-fallback',
            trigger: 'idle',
            layout: 'single-focus',
            panels: [{
                component: 'StatCard',
                props: {
                    label: '系统状态',
                    dataSource: 'local://health',  // 本地健康检查，非 Zenoh
                },
                priority: 1,
            }],
            timestamp: Date.now(),
        };
    }
}
```

**效果**：仅显示本地系统健康状态卡片和 "Zenoh 连接中断" 告警横幅。

### 9.3 降级决策流程

```
DashboardOrchestrator.onTaskEvent()
    │
    ├─ 尝试 Coze 工作流
    │   │
    │   ├─ 成功 → 正常生成 DashboardSpec
    │   │
    │   └─ 失败 (超时/不可用)
    │       │
    │       ├─ 尝试直接调用 Ollama
    │       │   │
    │       │   ├─ 成功 → 使用 LLM 推理结果生成 DashboardSpec
    │       │   │
    │       │   └─ 失败 (超时/不可用)
    │       │       │
    │       │       └─ 使用 RuleBasedDashboardFallback
    │       │           → 预定义模板 DashboardSpec
    │       │
    │       └─ 记录降级日志 → zho/log/dashboard/fallback
    │
    ├─ 渲染 DashboardSpec
    │   │
    │   ├─ 每个 Panel 独立检查数据源
    │   │   │
    │   │   ├─ 数据正常 → 正常渲染
    │   │   ├─ 数据超时 → L0 组件降级（stale 标记）
    │   │   └─ 数据源不可达 → L1 局部降级（冻结/占位）
    │   │
    │   └─ Zenoh 完全断连 → L3 静态降级
    │
    └─ 降级状态显示在面板顶部横幅
        ├─ 🟢 正常：无横幅
        ├─ 🟡 L0/L1：黄色横幅 "部分数据延迟"
        ├─ 🟠 L2：橙色横幅 "AI 推理不可用，使用预设模板"
        └─ 🔴 L3：红色横幅 "通信中断，仅显示本地状态"
```

### 9.4 降级恢复

```typescript
class DegradationRecoveryManager {
    private degradeLevel: 0 | 1 | 2 | 3 = 0;
    private checkInterval = 5000; // 5s 检查一次

    /** 定期检查恢复条件 */
    async checkRecovery(): Promise<void> {
        const cozeOk = await this.cozeClient.isHealthy();
        const ollamaOk = await this.ollamaService.isAvailable();
        const zenohOk = await this.zenohClient.isConnected();

        const newLevel = this.calculateLevel(cozeOk, ollamaOk, zenohOk);

        if (newLevel < this.degradeLevel) {
            // 恢复：重新触发仪表板生成
            this.degradeLevel = newLevel;
            await this.dashboardOrchestrator.regenerate();
            this.log(`降级恢复: L${this.degradeLevel + 1} → L${newLevel}`);
        }
    }

    private calculateLevel(coze: boolean, ollama: boolean, zenoh: boolean): 0|1|2|3 {
        if (!zenoh) return 3;
        if (!coze && !ollama) return 2;
        if (!coze) return 1; // Ollama 可用但 Coze 不可用
        return 0;
    }
}
```

**恢复策略**：每 5s 检查一次依赖服务状态，一旦恢复则自动重新生成仪表板，无需操作员干预。

---

## 10. 配置与扩展点

### 10.1 配置项

| 配置 | 默认值 | 说明 |
|---|---|---|
| `dashboard.computeInterval` | `2000` (ms) | 衍生指标计算周期 |
| `dashboard.llmTimeout` | `5000` (ms) | LLM 推理超时 |
| `dashboard.enableLLMInference` | `true` | 启用 LLM 指标推理 |
| `dashboard.defaultLayout` | `grid-2x2` | 默认布局 |
| `dashboard.maxPanels` | `9` | 最大面板数 |
| `dashboard.zenohTopic` | `zho/dashboard/config` | DashboardSpec 发布 Topic |
| `dashboard.staleTTL` | `10000` (ms) | 组件数据超时阈值 |
| `dashboard.recoveryCheckInterval` | `5000` (ms) | 降级恢复检查周期 |
| `dashboard.enableFallback` | `true` | 启用降级策略 |

### 10.2 扩展点

#### 新增 UI 组件

在组件库中添加新组件，并注册到 `ComponentMap`：

```typescript
// 1. 实现组件
const RadarChart: React.FC<MetricComponentProps> = ({ label, dataSource, ... }) => {
    // 自行订阅 Zenoh + 渲染
};

// 2. 注册到 ComponentMap
const ComponentMap = {
    ...existingComponents,
    RadarChart,
};

// 3. LLM 可自动选择新组件（prompt 中加入即可）
```

#### 自定义指标计算器

在 `MetricComputer` 中添加新的计算逻辑：

```typescript
// 示例: 碰撞检测指标
protected async computeCollisions(): Promise<void> {
    const feedbacks = this.feedbackMonitor.getRecentFeedbacks();
    const collisions = feedbacks.filter(f => f.status === 'ANOMALY').length;
    await this.publish('zho/metrics/collisions', { value: collisions });
}
```

#### 替换推理引擎

通过 Inversify 替换 `MetricInferenceEngine` 实现：

```typescript
// 使用纯规则引擎（无 LLM）
bind(MetricInferenceEngine).to(RuleBasedInferenceEngine);

// 或使用远程 API
bind(MetricInferenceEngine).to(RemoteInferenceEngine);
```

---

*文档版本: 1.0*
*所属: K3 自研 IDE 详细设计*
*关联: [system-overview-design.md](../system-overview-design.md) 第 3.5 节*
