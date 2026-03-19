import * as React from 'react';
import { injectable, inject, postConstruct } from '@theia/core/shared/inversify';
import { ReactWidget } from '@theia/core/lib/browser/widgets/react-widget';
import { Message } from '@theia/core/lib/browser/widgets/widget';
import { ExtractableWidget } from '@theia/core/lib/browser/widgets';
import { Disposable } from '@theia/core/lib/common';
import { PERFORMANCE_PANEL_ID, PERFORMANCE_PANEL_LABEL, DashboardConfig, MetricComponentConfig } from '../common/protocol';
import { DashboardLayout, ComponentData } from './components/DashboardLayout';
import { FeedbackCard } from './components/FeedbackCard';
import { CapabilityGauge } from './components/CapabilityGauge';
import { PlanExpectationView } from './components/PlanExpectationView';
import { GanttChart } from './components/GanttChart';
import type { GanttData } from './components/GanttChart';
import type { CapabilityReliabilityInfo } from './components/CapabilityGauge';
import { NodePanelService } from 'zho-node-panel/lib/browser/node-panel-service';
import type { TaskContext, TaskContextEvent, AutoFeedbackMetrics, DashboardConfig as TaskDashboardConfig } from 'zho-core/lib/common/task-context';
import type { PlanExpectation } from 'zho-core/lib/common/plan-expectation';

import './style.css';

interface TaskRecord {
    taskContextId: string;
    taskName: string;
    taskType: string;
    entityName: string;
    estimatedSeconds: number;
    actualSeconds?: number;
    decisionLatencyMs?: number;
    humanInterventions: number;
    machineSteps: number;
    outcome?: 'success' | 'partial' | 'failed';
}

const DASHBOARD_CONFIG: DashboardConfig = {
    layout: 'grid-2x2',
    taskId: '',
    taskName: '任务绩效',
    components: [
        {
            id: 'progress',
            type: 'ProgressRing',
            title: '任务完成度',
            unit: '%',
            thresholds: { warning: 40, critical: 20 },
        },
        {
            id: 'eta',
            type: 'Countdown',
            title: '预估剩余',
        },
        {
            id: 'steps',
            type: 'StepTracker',
            title: '执行进度',
        },
        {
            id: 'time-compare',
            type: 'BarChart',
            title: '用时对比 (秒)',
            unit: 's',
            params: { legend1: '预估', legend2: '实际' },
        },
    ],
};

const AVG_SPEED_UNITS_PER_SEC = 150;

function estimatePathDuration(waypoints: Array<{ x: number; y: number; z: number }>): number {
    let totalDist = 0;
    for (let i = 1; i < waypoints.length; i++) {
        const dx = waypoints[i].x - waypoints[i - 1].x;
        const dy = waypoints[i].y - waypoints[i - 1].y;
        const dz = waypoints[i].z - waypoints[i - 1].z;
        totalDist += Math.sqrt(dx * dx + dy * dy + dz * dz);
    }
    return Math.max(1, Math.round(totalDist / AVG_SPEED_UNITS_PER_SEC));
}

const PHASE_PROGRESS: Record<string, number> = {
    created: 5,
    planning: 15,
    awaiting_approval: 35,
    approved: 45,
    executing: 50,
    completed: 100,
    failed: 0,
    rejected: 0,
};

const PHASE_LABELS: Record<string, string> = {
    created: '已创建',
    planning: '规划中',
    awaiting_approval: '待审批',
    approved: '已批准',
    executing: '执行中',
    completed: '已完成',
    failed: '失败',
    rejected: '已拒绝',
};

@injectable()
export class PerformancePanelWidget extends ReactWidget implements ExtractableWidget {
    static readonly ID = PERFORMANCE_PANEL_ID;
    static readonly LABEL = PERFORMANCE_PANEL_LABEL;

    isExtractable: boolean = true;
    secondaryWindow: Window | undefined = undefined;

    @inject(NodePanelService)
    protected readonly nodePanelService!: NodePanelService;

    protected currentTaskContext?: TaskContext;
    protected executeStartTime?: number;
    protected estimatedSeconds = 0;
    protected taskHistory: TaskRecord[] = [];
    protected disposables: Disposable[] = [];
    protected tickTimer?: ReturnType<typeof setInterval>;

    protected pendingFeedback?: {
        taskContextId: string;
        taskName: string;
        entityName: string;
        entityId: string;
        autoMetrics: AutoFeedbackMetrics;
    };
    protected capabilityReliabilities: CapabilityReliabilityInfo[] = [];
    protected allEntityCapabilities: Map<string, { entityName: string; capabilities: CapabilityReliabilityInfo[] }> = new Map();
    protected recentFeedbackSummary: Array<{ taskContextId: string; entityId: string; outcome: string; timestamp: number }> = [];
    protected planExpectation?: PlanExpectation;

    // ── Gantt profiler state (Zenoh: zho/bt/profiler/gantt) ─────────────
    protected ganttData: GanttData | null = null;

    // ── Runtime monitoring state ──────────────────────────────────────────
    protected runtimeConnected: boolean = false;
    protected entityLiveness: Map<string, { alive: boolean; lastSeen: number }> = new Map();
    protected reallocationEvents: Array<{ timestamp: number; task: string; from: string; to: string; reason: string }> = [];
    protected ideCallbackCount: number = 0;
    protected runtimeAlerts: Array<{ timestamp: number; severity: string; message: string }> = [];

    @postConstruct()
    protected init(): void {
        this.id = PerformancePanelWidget.ID;
        this.title.label = PerformancePanelWidget.LABEL;
        this.title.caption = PerformancePanelWidget.LABEL;
        this.title.closable = true;
        this.title.iconClass = 'codicon codicon-dashboard';

        this.disposables.push(
            this.nodePanelService.onTaskContextEvent(e => this.handleTaskContextEvent(e)),
            this.nodePanelService.onPathPlanResult(r => this.handlePathPlanResultFallback(r)),
            this.nodePanelService.onExecutePathResult(r => this.handleExecuteResultFallback(r)),
            this.nodePanelService.onEntityEvent(e => this.handleEntityEvent(e)),
            this.nodePanelService.onTaskReset(() => this.handleTaskReset()),
        );

        if (this.nodePanelService.onTaskFeedbackRequest) {
            this.disposables.push(
                this.nodePanelService.onTaskFeedbackRequest(req => this.handleFeedbackRequest(req)),
            );
        }
        if (this.nodePanelService.onCapabilityUpdated) {
            this.disposables.push(
                this.nodePanelService.onCapabilityUpdated(data => this.handleCapabilityUpdated(data)),
            );
        }
        if (this.nodePanelService.onCapabilityStatus) {
            this.disposables.push(
                this.nodePanelService.onCapabilityStatus(data => this.handleCapabilityStatus(data)),
            );
        }
        if (this.nodePanelService.onPlanExpectation) {
            this.disposables.push(
                this.nodePanelService.onPlanExpectation(data => this.handlePlanExpectation(data)),
            );
        }

        if ((this.nodePanelService as any).onProfilerGantt) {
            this.disposables.push(
                (this.nodePanelService as any).onProfilerGantt((data: any) => {
                    this.ganttData = data as GanttData;
                    this.update();
                }),
            );
        }

        if ((this.nodePanelService as any).onRuntimeStatus) {
            this.disposables.push(
                (this.nodePanelService as any).onRuntimeStatus((data: any) => this.handleRuntimeStatus(data)),
            );
        }
        if ((this.nodePanelService as any).onRuntimeAlert) {
            this.disposables.push(
                (this.nodePanelService as any).onRuntimeAlert((data: any) => this.handleRuntimeAlert(data)),
            );
        }

        this.tickTimer = setInterval(() => {
            if (!this.currentTaskContext) return;
            const phase = this.currentTaskContext.phase;
            if (phase === 'executing') {
                this.checkAutoComplete();
                this.update();
            }
        }, 1000);

        this.update();
    }

    protected onActivateRequest(msg: Message): void {
        super.onActivateRequest(msg);
        this.update();
    }

    protected handleTaskContextEvent(event: TaskContextEvent): void {
        const tc = event.taskContext;
        this.currentTaskContext = tc;

        if (tc.execution?.estimatedDurationSec) {
            this.estimatedSeconds = tc.execution.estimatedDurationSec;
        }

        if (event.eventType === 'execution_started' && tc.execution?.startedAt) {
            this.executeStartTime = tc.execution.startedAt;
        }

        if (tc.planResult && !this.estimatedSeconds) {
            const wps = tc.planResult.waypoints as any[];
            if (wps && wps.length > 1) {
                this.estimatedSeconds = estimatePathDuration(wps);
            }
        }

        if (event.eventType === 'completed') {
            this.archiveCurrentTask(tc);
        }

        this.update();
    }

    protected handleTaskReset(): void {
        if (this.currentTaskContext) {
            this.archiveCurrentTask(this.currentTaskContext);
        }
        this.currentTaskContext = undefined;
        this.executeStartTime = undefined;
        this.estimatedSeconds = 0;
        this.waypointsReached = 0;
        this.totalWaypoints = 0;
        this.update();
    }

    protected handlePathPlanResultFallback(result: any): void {
        if (this.estimatedSeconds > 0) return;
        if (result.status !== 'success' || !result.waypoints?.length) return;
        const wps = result.waypoints as Array<{ x: number; y: number; z: number }>;
        this.estimatedSeconds = estimatePathDuration(wps);
        this.update();
    }

    protected handleExecuteResultFallback(result: any): void {
        if (result.status === 'success' || result.status === 'published') {
            if (!this.executeStartTime) {
                this.executeStartTime = Date.now();
            }
            if (result.waypointCount) {
                this.totalWaypoints = result.waypointCount;
                this.waypointsReached = 0;
            }
            if (!this.estimatedSeconds) {
                if (result.waypoints?.length > 1) {
                    this.estimatedSeconds = estimatePathDuration(result.waypoints);
                } else if (result.estimatedSeconds) {
                    this.estimatedSeconds = result.estimatedSeconds;
                } else if (result.waypointCount) {
                    this.estimatedSeconds = Math.max(1, result.waypointCount * 2);
                }
            }
            this.update();
        }
    }

    protected handleEntityEvent(event: any): void {
        if (!this.currentTaskContext || this.currentTaskContext.phase !== 'executing') return;

        if (event.eventType === 'path_complete') {
            this.markCurrentTaskCompleted();
            return;
        }

        if (event.eventType === 'waypoint_reached') {
            this.waypointsReached++;
            if (this.totalWaypoints > 0) {
                const pct = Math.min(0.99, this.waypointsReached / this.totalWaypoints);
                if (this.currentTaskContext.execution) {
                    this.currentTaskContext.execution.progress = pct;
                }
            }
            if (this.totalWaypoints > 0 && this.waypointsReached >= this.totalWaypoints) {
                this.markCurrentTaskCompleted();
                return;
            }
            this.update();
        }
    }

    private waypointsReached = 0;
    private totalWaypoints = 0;

    private markCurrentTaskCompleted(): void {
        if (!this.currentTaskContext) return;
        this.currentTaskContext.phase = 'completed';
        if (this.currentTaskContext.execution) {
            this.currentTaskContext.execution.progress = 1;
            this.currentTaskContext.execution.outcome = 'success';
            if (this.executeStartTime) {
                this.currentTaskContext.execution.actualDurationSec = (Date.now() - this.executeStartTime) / 1000;
            }
        }
        this.archiveCurrentTask(this.currentTaskContext);
        this.waypointsReached = 0;
        this.totalWaypoints = 0;
        this.update();
    }

    private checkAutoComplete(): void {
        if (!this.currentTaskContext || this.currentTaskContext.phase !== 'executing') return;
        if (!this.executeStartTime || !this.estimatedSeconds) return;
        const elapsed = (Date.now() - this.executeStartTime) / 1000;
        if (elapsed - this.estimatedSeconds > 2) {
            this.markCurrentTaskCompleted();
        }
    }

    private archiveCurrentTask(tc: TaskContext): void {
        const existing = this.taskHistory.find(h => h.taskContextId === tc.id);
        if (existing) return;

        const primary = tc.entities.find(e => e.role === 'primary');
        const record: TaskRecord = {
            taskContextId: tc.id,
            taskName: tc.taskName,
            taskType: tc.taskType,
            entityName: primary?.displayName || primary?.entityId || 'unknown',
            estimatedSeconds: this.estimatedSeconds,
            actualSeconds: tc.execution?.actualDurationSec ?? (
                this.executeStartTime ? Math.round((Date.now() - this.executeStartTime) / 1000) : undefined
            ),
            decisionLatencyMs: tc.decision?.latencyMs,
            humanInterventions: tc.allocation.humanInterventions.length,
            machineSteps: tc.allocation.machineSteps.length,
            outcome: tc.execution?.outcome ?? (tc.phase === 'completed' ? 'success' : 'failed'),
        };
        this.taskHistory.push(record);
        if (this.taskHistory.length > 20) this.taskHistory.shift();
    }

    private getProgress(): number {
        const tc = this.currentTaskContext;
        if (!tc) return 0;

        if (tc.phase === 'executing' && this.executeStartTime && this.estimatedSeconds > 0) {
            const elapsed = (Date.now() - this.executeStartTime) / 1000;
            const execProgress = Math.min(99, Math.round((elapsed / this.estimatedSeconds) * 100));
            return Math.max(PHASE_PROGRESS['executing'], execProgress);
        }

        return PHASE_PROGRESS[tc.phase] ?? 0;
    }

    private getStepInfo(): { current: number; total: number; labels: string[] } {
        const tc = this.currentTaskContext;
        if (!tc) return { current: 0, total: 0, labels: ['等待任务...'] };

        const phases: string[] = ['created', 'planning', 'awaiting_approval', 'approved', 'executing', 'completed'];
        const labels = phases.map(p => PHASE_LABELS[p] || p);
        const currentIdx = phases.indexOf(tc.phase);
        return {
            current: currentIdx >= 0 ? currentIdx + 1 : 0,
            total: phases.length,
            labels,
        };
    }

    protected buildDataMap(): Map<string, ComponentData> {
        const dm = new Map<string, ComponentData>();
        const tc = this.currentTaskContext;

        if (!tc) {
            dm.set('progress', { metricId: 'progress', value: 0, alertLevel: 'normal' });
            dm.set('eta', { metricId: 'eta', remainingSeconds: 0 });
            dm.set('steps', { metricId: 'steps', currentStep: 0, totalSteps: 0, stepLabels: ['等待任务...'] });
            dm.set('time-compare', { metricId: 'time-compare', series: [] });
            return dm;
        }

        const progress = this.getProgress();
        dm.set('progress', {
            metricId: 'progress',
            value: progress,
            alertLevel: tc.phase === 'failed' || tc.phase === 'rejected' ? 'critical'
                : progress < 20 ? 'warning' : 'normal',
        });

        let remaining = 0;
        if (tc.phase === 'executing' && this.executeStartTime && this.estimatedSeconds) {
            const elapsed = Math.round((Date.now() - this.executeStartTime) / 1000);
            remaining = Math.max(0, this.estimatedSeconds - elapsed);
        } else if (tc.phase === 'approved' || tc.phase === 'awaiting_approval') {
            remaining = this.estimatedSeconds;
        }
        dm.set('eta', {
            metricId: 'eta',
            remainingSeconds: remaining,
            alertLevel: remaining > 0 && remaining < 10 ? 'warning' : 'normal',
        });

        const stepInfo = this.getStepInfo();
        dm.set('steps', {
            metricId: 'steps',
            currentStep: stepInfo.current,
            totalSteps: stepInfo.total,
            stepLabels: stepInfo.labels,
        });

        const series: Array<{ label: string; value: number; value2?: number }> = [];
        const recentHistory = this.taskHistory.slice(-5);
        for (const h of recentHistory) {
            series.push({
                label: h.entityName.length > 8 ? h.entityName.slice(0, 8) : h.entityName,
                value: h.estimatedSeconds,
                value2: h.actualSeconds ?? 0,
            });
        }
        if (tc.phase === 'executing' && this.executeStartTime) {
            const elapsed = Math.round((Date.now() - this.executeStartTime) / 1000);
            series.push({
                label: '当前',
                value: this.estimatedSeconds,
                value2: elapsed,
            });
        }
        dm.set('time-compare', { metricId: 'time-compare', series });

        if (tc?.dashboardConfig) {
            for (const comp of tc.dashboardConfig.components) {
                if (!dm.has(comp.id) && comp.dataKey) {
                    const rawValue = tc.contextFeatures[comp.dataKey] ?? tc.planResult?.[comp.dataKey];
                    dm.set(comp.id, {
                        metricId: comp.id,
                        value: typeof rawValue === 'number' ? rawValue : 0,
                        subtitle: typeof rawValue === 'string' ? rawValue : undefined,
                    });
                }
            }
            if (!dm.has('decision-summary') && tc.decision) {
                dm.set('decision-summary', {
                    metricId: 'decision-summary',
                    subtitle: `${tc.decision.decidedBy === 'auto' ? '自动' : '人工'}${tc.decision.decision === 'approve' ? '批准' : '拒绝'}`,
                    value: tc.decision.latencyMs / 1000,
                });
            }
            if (!dm.has('entity-overview')) {
                dm.set('entity-overview', {
                    metricId: 'entity-overview',
                    value: tc.entities.length,
                    subtitle: tc.entities.map(e => e.displayName || e.entityId).join(', '),
                });
            }
        }

        return dm;
    }

    protected handleFeedbackRequest(req: any): void {
        this.pendingFeedback = {
            taskContextId: req.taskContextId,
            taskName: req.taskName ?? '未知任务',
            entityName: req.entityName ?? '未知实体',
            entityId: req.entityId ?? '',
            autoMetrics: req.autoMetrics,
        };
        this.update();
    }

    protected handleCapabilityUpdated(data: any): void {
        if (data.capabilities && Array.isArray(data.capabilities)) {
            this.capabilityReliabilities = data.capabilities;
            if (data.entityId) {
                this.allEntityCapabilities.set(data.entityId, {
                    entityName: data.entityName || data.entityId,
                    capabilities: data.capabilities,
                });
            }
            this.update();
        }
    }

    protected handleCapabilityStatus(data: any): void {
        if (data.entities && Array.isArray(data.entities)) {
            for (const entity of data.entities) {
                this.allEntityCapabilities.set(entity.entityId, {
                    entityName: entity.entityName || entity.entityId,
                    capabilities: entity.capabilities || [],
                });
            }
        }
        if (data.recentFeedbacks && Array.isArray(data.recentFeedbacks)) {
            this.recentFeedbackSummary = data.recentFeedbacks.slice(-10).map((f: any) => ({
                taskContextId: f.taskContextId,
                entityId: f.entityId,
                outcome: f.auto?.outcome ?? 'unknown',
                timestamp: f.timestamp,
            }));
        }
        this.update();
    }

    protected handleFeedbackSubmit(score: number, tags: string[], comment: string): void {
        if (!this.pendingFeedback) return;
        this.nodePanelService.sendMessage({
            type: 'task_feedback',
            data: {
                taskContextId: this.pendingFeedback.taskContextId,
                entityId: this.pendingFeedback.entityId,
                score,
                tags,
                comment,
            },
        });
        this.pendingFeedback = undefined;
        this.update();
    }

    protected handlePlanExpectation(data: any): void {
        this.planExpectation = data as PlanExpectation;
        this.update();
    }

    protected handleFeedbackDismiss(): void {
        this.pendingFeedback = undefined;
        this.update();
    }

    protected handleRuntimeStatus(data: any): void {
        this.runtimeConnected = true;
        if (data.entities && typeof data.entities === 'object') {
            for (const [id, info] of Object.entries(data.entities as Record<string, any>)) {
                this.entityLiveness.set(id, { alive: info.alive ?? true, lastSeen: info.last_seen ?? Date.now() });
            }
        }
        if (data.reallocation_events && Array.isArray(data.reallocation_events)) {
            this.reallocationEvents = data.reallocation_events.slice(-50);
        }
        if (data.ide_callback_count !== undefined) {
            this.ideCallbackCount = data.ide_callback_count;
        }
        this.update();
    }

    protected handleRuntimeAlert(data: any): void {
        this.runtimeConnected = true;
        this.runtimeAlerts.push({
            timestamp: data.timestamp || Date.now(),
            severity: data.severity || 'info',
            message: data.message || JSON.stringify(data),
        });
        if (this.runtimeAlerts.length > 100) this.runtimeAlerts.shift();

        if (data.alert_type === 'entity_offline' && data.entity_id) {
            const existing = this.entityLiveness.get(data.entity_id);
            if (existing) existing.alive = false;
            else this.entityLiveness.set(data.entity_id, { alive: false, lastSeen: Date.now() });
        }
        if (data.alert_type === 'entity_online' && data.entity_id) {
            this.entityLiveness.set(data.entity_id, { alive: true, lastSeen: Date.now() });
        }
        if (data.alert_type === 'reallocation') {
            this.reallocationEvents.push({
                timestamp: data.timestamp || Date.now(),
                task: data.task || '?',
                from: data.from_entity || '?',
                to: data.to_entity || '?',
                reason: data.reason || '?',
            });
        }
        if (data.alert_type === 'ide_callback') {
            this.ideCallbackCount++;
        }
        this.update();
    }

    protected toDashboardConfig(taskDashConfig: TaskDashboardConfig): DashboardConfig {
        const layoutMap: Record<string, string> = {
            'grid-2x2': 'grid-2x2',
            'grid-1x2': 'grid-2x3',
            'stack': 'summary',
        };
        return {
            layout: (layoutMap[taskDashConfig.layout] || 'grid-2x2') as DashboardConfig['layout'],
            components: taskDashConfig.components.map(c => ({
                id: c.id,
                type: c.type as MetricComponentConfig['type'],
                title: c.title,
                unit: c.props?.unit as string | undefined,
                params: c.props as Record<string, any> | undefined,
            })),
        };
    }

    protected render(): React.ReactNode {
        const dataMap = this.buildDataMap();
        const tc = this.currentTaskContext;

        let config: DashboardConfig;
        if (tc?.dashboardConfig) {
            config = this.toDashboardConfig(tc.dashboardConfig);
        } else {
            config = { ...DASHBOARD_CONFIG };
        }

        if (tc) {
            const primary = tc.entities.find(e => e.role === 'primary');
            const entityLabel = primary?.displayName || primary?.entityId || '';
            config.taskName = `${tc.taskName}: ${entityLabel}`;
            config.taskId = PHASE_LABELS[tc.phase] || tc.phase;
        }

        const summaryItems = this.renderSummaryRow();

        const gaugeEntries = this.getGaugeEntries();

        return (
            <div className="perf-panel">
                {this.planExpectation && (
                    <PlanExpectationView expectation={this.planExpectation} />
                )}
                {!this.planExpectation && <DashboardLayout config={config} dataMap={dataMap} />}
                {!this.planExpectation && summaryItems}
                {this.pendingFeedback && (
                    <FeedbackCard
                        taskName={this.pendingFeedback.taskName}
                        entityName={this.pendingFeedback.entityName}
                        autoMetrics={this.pendingFeedback.autoMetrics}
                        onSubmit={(s, t, c) => this.handleFeedbackSubmit(s, t, c)}
                        onDismiss={() => this.handleFeedbackDismiss()}
                    />
                )}
                {this.ganttData && (
                    <div style={{ borderTop: '1px solid #333', marginTop: 8, paddingTop: 8 } as any}>
                        <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 6, color: 'var(--theia-foreground)' } as any}>
                            任务执行甘特图
                        </div>
                        <GanttChart data={this.ganttData} />
                    </div>
                )}
                {gaugeEntries.map(entry => (
                    <CapabilityGauge
                        key={entry.entityId}
                        entityName={entry.entityName}
                        capabilities={entry.capabilities}
                    />
                ))}
                {this.recentFeedbackSummary.length > 0 && this.renderFeedbackHistory()}
                {this.runtimeConnected && this.renderRuntimeDashboard()}
            </div>
        );
    }

    protected renderSummaryRow(): React.ReactNode {
        const tc = this.currentTaskContext;
        if (!tc) return null;

        const decisionMs = tc.decision?.latencyMs;
        const interventions = tc.allocation.humanInterventions.length;
        const machineSteps = tc.allocation.machineSteps.length;
        const totalHistory = this.taskHistory.length;
        const autoApprovals = this.taskHistory.filter(
            h => h.decisionLatencyMs !== undefined && h.decisionLatencyMs < 2000
        ).length;
        const autonomyLevel = totalHistory > 0
            ? Math.round((autoApprovals / totalHistory) * 100)
            : 0;

        return (
            <div className='perf-summary-row'>
                {decisionMs !== undefined && (
                    <div className='perf-stat'>
                        <span className='perf-stat-label'>审批耗时</span>
                        <span className='perf-stat-value'>{(decisionMs / 1000).toFixed(1)}s</span>
                    </div>
                )}
                <div className='perf-stat'>
                    <span className='perf-stat-label'>人工干预</span>
                    <span className='perf-stat-value'>{interventions} 次</span>
                </div>
                <div className='perf-stat'>
                    <span className='perf-stat-label'>机器步骤</span>
                    <span className='perf-stat-value'>{machineSteps} 步</span>
                </div>
                <div className='perf-stat'>
                    <span className='perf-stat-label'>自主等级</span>
                    <span className='perf-stat-value'>{autonomyLevel}%</span>
                </div>
            </div>
        );
    }

    private getGaugeEntries(): Array<{ entityId: string; entityName: string; capabilities: CapabilityReliabilityInfo[] }> {
        if (this.capabilityReliabilities.length > 0) {
            const entityId = this.pendingFeedback?.entityId ?? '';
            const entityName = this.pendingFeedback?.entityName ?? this.getActiveEntityName();
            const existing = this.allEntityCapabilities.get(entityId);
            if (existing) {
                existing.capabilities = this.capabilityReliabilities;
            }
            if (!this.allEntityCapabilities.has(entityId) && entityId) {
                this.allEntityCapabilities.set(entityId, { entityName, capabilities: this.capabilityReliabilities });
            }
        }

        const entries: Array<{ entityId: string; entityName: string; capabilities: CapabilityReliabilityInfo[] }> = [];
        for (const [entityId, data] of this.allEntityCapabilities) {
            if (data.capabilities.length > 0) {
                entries.push({ entityId, entityName: data.entityName, capabilities: data.capabilities });
            }
        }
        return entries;
    }

    protected renderRuntimeDashboard(): React.ReactNode {
        const aliveCount = Array.from(this.entityLiveness.values()).filter(v => v.alive).length;
        const deadCount = Array.from(this.entityLiveness.values()).filter(v => !v.alive).length;

        return (
            <div className="perf-runtime-dashboard" style={{ borderTop: '1px solid #333', marginTop: 8, paddingTop: 8 } as any}>
                <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 6, color: 'var(--theia-foreground)' } as any}>
                    Runtime 监控
                </div>

                {/* Entity liveness heatmap */}
                <div style={{ marginBottom: 8 } as any}>
                    <div style={{ fontSize: 11, color: '#aaa', marginBottom: 4 } as any}>
                        实体存活: {aliveCount} 在线 / {deadCount} 离线
                    </div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 3 } as any}>
                        {Array.from(this.entityLiveness.entries()).map(([id, info]) => (
                            <span key={id} style={{
                                display: 'inline-block', padding: '2px 6px', borderRadius: 3,
                                fontSize: 9, fontWeight: 600,
                                background: info.alive ? '#1b5e20' : '#b71c1c',
                                color: info.alive ? '#81c784' : '#ef9a9a',
                            } as any} title={`${id}: ${info.alive ? 'online' : 'offline'}`}>
                                {id.length > 12 ? id.slice(0, 12) + '…' : id}
                            </span>
                        ))}
                    </div>
                </div>

                {/* Reallocation timeline */}
                {this.reallocationEvents.length > 0 && (
                    <div style={{ marginBottom: 8 } as any}>
                        <div style={{ fontSize: 11, color: '#aaa', marginBottom: 4 } as any}>
                            重分配事件 ({this.reallocationEvents.length})
                        </div>
                        <div style={{ maxHeight: 120, overflowY: 'auto', fontSize: 10 } as any}>
                            {this.reallocationEvents.slice(-10).reverse().map((evt, i) => (
                                <div key={i} style={{ padding: '2px 0', borderBottom: '1px solid #222' } as any}>
                                    <span style={{ color: '#888' } as any}>
                                        {new Date(evt.timestamp).toLocaleTimeString()}
                                    </span>
                                    {' '}
                                    <span style={{ color: '#ffb74d' } as any}>
                                        {evt.task}: {evt.from} → {evt.to}
                                    </span>
                                    <span style={{ color: '#666', marginLeft: 4 } as any}>({evt.reason})</span>
                                </div>
                            ))}
                        </div>
                    </div>
                )}

                {/* IDE callback stats */}
                <div style={{ display: 'flex', gap: 12, fontSize: 11 } as any}>
                    <div>
                        <span style={{ color: '#aaa' } as any}>IDE 回调: </span>
                        <span style={{ color: this.ideCallbackCount > 0 ? '#ff9800' : '#4caf50', fontWeight: 600 } as any}>
                            {this.ideCallbackCount}
                        </span>
                    </div>
                    <div>
                        <span style={{ color: '#aaa' } as any}>告警数: </span>
                        <span style={{ color: this.runtimeAlerts.length > 10 ? '#ef5350' : '#aaa', fontWeight: 600 } as any}>
                            {this.runtimeAlerts.length}
                        </span>
                    </div>
                </div>
            </div>
        );
    }

    protected renderFeedbackHistory(): React.ReactNode {
        const recent = this.recentFeedbackSummary.slice(-5).reverse();
        return (
            <div className="perf-feedback-history">
                <div className="perf-feedback-history-title">近期任务反馈</div>
                {recent.map((f, i) => {
                    const outcomeLabel = f.outcome === 'success' ? '成功' : f.outcome === 'partial' ? '部分完成' : '失败';
                    const outcomeClass = f.outcome === 'success' ? 'fb-outcome-success' : f.outcome === 'failed' ? 'fb-outcome-failed' : 'fb-outcome-partial';
                    const timeStr = new Date(f.timestamp).toLocaleTimeString();
                    return (
                        <div key={i} className="perf-feedback-history-item">
                            <span className="perf-feedback-history-entity">{f.entityId}</span>
                            <span className={`perf-feedback-history-outcome ${outcomeClass}`}>{outcomeLabel}</span>
                            <span className="perf-feedback-history-time">{timeStr}</span>
                        </div>
                    );
                })}
            </div>
        );
    }

    private getActiveEntityName(): string {
        const tc = this.currentTaskContext;
        if (!tc) return '';
        const primary = tc.entities.find(e => e.role === 'primary');
        return primary?.displayName || primary?.entityId || '';
    }

    dispose(): void {
        if (this.tickTimer) clearInterval(this.tickTimer);
        this.disposables.forEach(d => d.dispose());
        this.disposables = [];
        super.dispose();
    }
}
