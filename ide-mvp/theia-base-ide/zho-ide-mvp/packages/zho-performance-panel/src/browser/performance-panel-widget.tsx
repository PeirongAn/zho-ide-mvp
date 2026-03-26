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
import { ProficiencyProposalCard } from './components/ProficiencyProposalCard';
import type { ProficiencyProposal, ConfirmedProposal } from './components/ProficiencyProposalCard';
import { GanttChart } from './components/GanttChart';
import type { GanttData } from './components/GanttChart';
import { BottleneckPanel } from './components/BottleneckPanel';
import type { BottleneckData } from './components/BottleneckPanel';
import type { CapabilityReliabilityInfo } from './components/CapabilityGauge';
import { NodePanelService } from 'zho-node-panel/lib/browser/node-panel-service';
import type { TaskContext, TaskContextEvent, AutoFeedbackMetrics, DashboardConfig as TaskDashboardConfig } from 'zho-core/lib/common/task-context';
import type { PlanExpectation } from 'zho-core/lib/common/plan-expectation';

import './style.css';

type ActiveTab = 'current' | 'history' | 'capability';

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

function fmtMs(ms: number): string {
    if (ms >= 60000) return `${(ms / 60000).toFixed(1)}m`;
    if (ms >= 1000) return `${(ms / 1000).toFixed(1)}s`;
    return `${ms}ms`;
}

@injectable()
export class PerformancePanelWidget extends ReactWidget implements ExtractableWidget {
    static readonly ID = PERFORMANCE_PANEL_ID;
    static readonly LABEL = PERFORMANCE_PANEL_LABEL;

    isExtractable: boolean = true;
    secondaryWindow: Window | undefined = undefined;

    @inject(NodePanelService)
    protected readonly nodePanelService!: NodePanelService;

    protected activeTab: ActiveTab = 'current';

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

    // ── Gantt profiler state ─────────────────────────────────────────────
    protected ganttData: GanttData | null = null;
    protected localGanttMode: boolean = false;
    protected localGanttStartTime: number = 0;

    // ── Live bottleneck analysis (from feedback pipeline after mission end) ─
    protected bottleneckLive: BottleneckData | null = null;

    // ── Mission lifecycle ────────────────────────────────────────────────
    protected missionStartedAt: number | null = null;
    protected missionSummary: any | null = null;

    // ── Proficiency proposals ─────────────────────────────────────────────
    protected proficiencyProposals: { task_id: string; proposals: ProficiencyProposal[] } | null = null;

    // ── Oracle capability judgments ───────────────────────────────────────
    protected oracleTaskId: string = '';
    protected oracleJudgments: Array<{
        judgment_id: string;
        entity_id: string;
        capability_id: string;
        entity_type: 'robot' | 'human';
        judgment_type: string;
        outcome: 'true_positive' | 'false_positive' | 'reachable' | 'unreachable';
        source: string;
        confidence: number;
        details: Record<string, any>;
        timestamp: number;
    }> = [];

    // ── Oracle: parsed mission goal (judgment_type === 'mission_goal_parsed') ──
    protected missionGoalInfo: {
        objective: string;
        mission_goal: Record<string, any>;
        task_count: number;
        entities: string[];
        timestamp: number;
    } | null = null;

    // ── Oracle task-level outcome (judgment_type === 'task_outcome') ───────
    protected missionOutcome: {
        outcome: 'success' | 'failure' | 'timeout';
        intent: string;
        entity_id: string;
        details: Record<string, any>;
        timestamp: number;
    } | null = null;

    // ── Proficiency history log (from unified storage) ────────────────────
    protected proficiencyHistory: Array<{
        entity_id: string;
        capability_id: string;
        previous_value: number;
        confirmed_value: number | null;
        accepted: number | null;
        source: string;
        reason: string;
        timestamp: number;
        metrics_json?: string;
    }> = [];

    // ── Bottleneck history (from unified storage) ─────────────────────────
    protected bottleneckHistory: Array<{
        task_id: string;
        timestamp: number;
        health_score: number;
        total_duration_ms: number;
        bottlenecks_json?: string;
        summary?: string;
    }> = [];

    // ── Real-time task queue intervention tracking ────────────────────────
    protected liveInterventionCount: number = 0;
    protected liveInterventionMs: number = 0;

    // ── Runtime monitoring state ──────────────────────────────────────────
    protected runtimeConnected: boolean = false;
    protected entityLiveness: Map<string, { alive: boolean; lastSeen: number }> = new Map();
    protected reallocationEvents: Array<{ timestamp: number; task: string; from: string; to: string; reason: string }> = [];
    protected ideCallbackCount: number = 0;
    protected runtimeAlerts: Array<{ timestamp: number; severity: string; message: string }> = [];

    // ── 规划阶段时间统计 ──────────────────────────────────────────────────
    protected planningSteps: Array<{
        id: string;
        name: string;
        status: 'idle' | 'active' | 'done' | 'error';
        durationMs?: number;
    }> = [
        { id: 'task_planner', name: '任务分解', status: 'idle' },
        { id: 'allocator',    name: '量化分配', status: 'idle' },
        { id: 'bt_builder',   name: '行为树构建', status: 'idle' },
        { id: 'validator',    name: '约束校验', status: 'idle' },
        { id: 'fsm_bb_init',  name: '状态初始化', status: 'idle' },
        { id: 'bt_loaded',    name: '行为树加载', status: 'idle' },
    ];
    protected planningStartedAt?: number;
    protected frontendPlanningTotalMs?: number;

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
                    this.localGanttMode = false;
                    this.ganttData = data as GanttData;
                    this.update();
                }),
            );
        }

        if ((this.nodePanelService as any).onMissionStarted) {
            this.disposables.push(
                (this.nodePanelService as any).onMissionStarted((data: any) => {
                    if (!this.missionStartedAt) {
                        this.missionStartedAt = data.mission_started_at;
                        this.missionSummary = null;
                        this.initLocalGantt();
                        this.update();
                    }
                }),
            );
        }

        if ((this.nodePanelService as any).onMissionSummary) {
            this.disposables.push(
                (this.nodePanelService as any).onMissionSummary((data: any) => {
                    this.missionSummary = data;
                    this.finalizeGantt();
                    this.update();
                }),
            );
        }

        if ((this.nodePanelService as any).onProfilerBottlenecks) {
            this.disposables.push(
                (this.nodePanelService as any).onProfilerBottlenecks((data: any) => {
                    if (data) {
                        this.bottleneckLive = data as BottleneckData;
                        this.activeTab = 'capability';
                        this.update();
                    }
                }),
            );
        }

        if ((this.nodePanelService as any).onProficiencyProposals) {
            this.disposables.push(
                (this.nodePanelService as any).onProficiencyProposals((data: any) => {
                    if (data?.proposals?.length > 0) {
                        this.proficiencyProposals = {
                            task_id: data.task_id || '',
                            proposals: data.proposals,
                        };
                        // Auto-switch to capability tab when proposals arrive
                        this.activeTab = 'capability';
                        this.update();
                    }
                }),
            );
        }

        if ((this.nodePanelService as any).onProficiencyHistory) {
            this.disposables.push(
                (this.nodePanelService as any).onProficiencyHistory((data: any) => {
                    if (Array.isArray(data)) {
                        this.proficiencyHistory = data;
                        this.update();
                    }
                }),
            );
        }

        if ((this.nodePanelService as any).onBottleneckHistory) {
            this.disposables.push(
                (this.nodePanelService as any).onBottleneckHistory((data: any) => {
                    if (Array.isArray(data)) {
                        this.bottleneckHistory = data;
                        this.update();
                    }
                }),
            );
        }

        if ((this.nodePanelService as any).onTaskQueueUpdate) {
            this.disposables.push(
                (this.nodePanelService as any).onTaskQueueUpdate((data: any) => {
                    const tasks: any[] = data?.tasks || [];
                    this.liveInterventionCount = tasks.reduce(
                        (sum: number, t: any) => sum + (t.human_intervention_count || 0), 0,
                    );
                    this.liveInterventionMs = tasks.reduce(
                        (sum: number, t: any) => sum + (t.human_intervention_ms || 0), 0,
                    );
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

        if ((this.nodePanelService as any).onGenerationProgress) {
            this.disposables.push(
                (this.nodePanelService as any).onGenerationProgress((data: any) => {
                    this.handleGenerationProgress(data);
                }),
            );
        }

        if ((this.nodePanelService as any).onOracleJudgments) {
            this.disposables.push(
                (this.nodePanelService as any).onOracleJudgments((data: any) => {
                    if (!data?.judgments) return;
                    this.oracleTaskId = data.task_id || '';
                    for (const j of (data.judgments as any[])) {
                        if (j.judgment_type === 'mission_goal_parsed') {
                            const d = j.details || {};
                            this.missionGoalInfo = {
                                objective: d.objective || '',
                                mission_goal: d.mission_goal || {},
                                task_count: d.task_count || 0,
                                entities: d.entities || [],
                                timestamp: Date.now(),
                            };
                        } else if (j.judgment_type === 'task_outcome') {
                            this.missionOutcome = {
                                outcome: j.outcome,
                                intent: j.capability_id || j.details?.intent || '',
                                entity_id: j.entity_id || '',
                                details: j.details || {},
                                timestamp: Date.now(),
                            };
                        } else if (!this.oracleJudgments.find(x => x.judgment_id === j.judgment_id)) {
                            this.oracleJudgments.push(j);
                        }
                    }
                    this.update();
                }),
            );
        }

        this.tickTimer = setInterval(() => {
            const phase = this.currentTaskContext?.phase;
            if (phase === 'executing') {
                this.checkAutoComplete();
                this.update();
            }
            if (this.planningStartedAt && this.frontendPlanningTotalMs === undefined) {
                if (this.localGanttMode && this.ganttData) {
                    this.ganttData.total_duration_ms = Math.max(1, Date.now() - this.localGanttStartTime);
                }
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
        this.ganttData = null;
        this.localGanttMode = false;
        this.localGanttStartTime = 0;
        this.missionStartedAt = null;
        this.missionSummary = null;
        this.proficiencyProposals = null;
        this.bottleneckLive = null;
        this.oracleJudgments = [];
        this.oracleTaskId = '';
        this.missionGoalInfo = null;
        this.missionOutcome = null;
        this.resetPlanningSteps();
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
        this.finalizeGantt();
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
        if (this.missionSummary) {
            const ms = this.missionSummary;
            series.unshift(
                {
                    label: '规划',
                    value: Math.round(ms.planning_duration_ms / 1000),
                    value2: Math.round(ms.planning_duration_ms / 1000),
                },
                {
                    label: '执行',
                    value: Math.round(ms.total_duration_ms / 1000),
                    value2: Math.round(ms.execution_duration_ms / 1000),
                },
            );
            if (ms.human_intervention_ms > 0) {
                series.push({
                    label: '人工介入',
                    value: Math.round(ms.human_intervention_ms / 1000),
                    value2: Math.round(ms.human_intervention_ms / 1000),
                });
            }
            const totalTasks = ms.total_tasks || 1;
            const completedTasks = ms.completed || 0;
            dm.set('progress', {
                metricId: 'progress',
                value: Math.round((completedTasks / totalTasks) * 100),
                alertLevel: ms.failed > 0 ? 'warning' as const : 'normal' as const,
            });
        } else {
            if (this.frontendPlanningTotalMs !== undefined && this.frontendPlanningTotalMs > 0) {
                series.unshift({
                    label: '规划',
                    value: Math.round(this.frontendPlanningTotalMs / 1000),
                    value2: Math.round(this.frontendPlanningTotalMs / 1000),
                });
            }
            if (this.liveInterventionMs > 0) {
                series.push({
                    label: '人工介入',
                    value: Math.round(this.liveInterventionMs / 1000),
                    value2: Math.round(this.liveInterventionMs / 1000),
                });
            }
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

    protected resetPlanningSteps(): void {
        for (const step of this.planningSteps) {
            step.status = 'idle';
            delete step.durationMs;
        }
        this.planningStartedAt = undefined;
        this.frontendPlanningTotalMs = undefined;
    }

    protected handleGenerationProgress(data: any): void {
        if (!data) return;
        const { node, step: stepField, status, duration_ms } = data;
        const stepId = node || stepField;
        if (!stepId) return;

        const foundStep = this.planningSteps.find(s => s.id === stepId);
        if (foundStep) {
            foundStep.status = status === 'started' ? 'active'
                : status === 'completed' ? 'done'
                : status === 'error' ? 'error'
                : foundStep.status;
            if (duration_ms !== undefined) foundStep.durationMs = duration_ms;
        }

        if (status === 'started' && foundStep && !this.planningStartedAt) {
            this.planningStartedAt = Date.now();
            this.initLocalGantt();
        }

        if (this.localGanttMode && foundStep) {
            this.updateLocalGanttStep(stepId, foundStep, status, duration_ms);
        }

        const lastStep = this.planningSteps.find(s => s.id === 'bt_loaded');
        if (lastStep?.status === 'done' && this.planningStartedAt && !this.frontendPlanningTotalMs) {
            this.frontendPlanningTotalMs = Date.now() - this.planningStartedAt;
        }

        this.update();
    }

    protected initLocalGantt(): void {
        if (this.ganttData && !this.localGanttMode) return;

        const now = Date.now();
        this.localGanttStartTime = this.missionStartedAt ?? now;
        this.localGanttMode = true;
        this.ganttData = {
            task_id: this.currentTaskContext?.id || '',
            start_time: this.localGanttStartTime,
            total_duration_ms: Math.max(1, now - this.localGanttStartTime),
            lanes: [{
                entity_id: 'system',
                entity_type: 'machine' as const,
                display_name: 'system',
                tasks: [],
            }],
        };
    }

    protected updateLocalGanttStep(
        stepId: string,
        step: { name: string; status: string; durationMs?: number },
        eventStatus: string,
        durationMs?: number,
    ): void {
        if (!this.ganttData || !this.localGanttMode) return;

        const now = Date.now();
        const lane = this.ganttData.lanes[0];
        if (!lane) return;

        const nodeId = `planning-${stepId}`;

        if (eventStatus === 'started') {
            const existing = lane.tasks.find(t => t.node_id === nodeId);
            if (!existing) {
                lane.tasks.push({
                    node_id: nodeId,
                    node_name: step.name,
                    entity_id: 'system',
                    intent: stepId,
                    started_at: now,
                    status: 'running' as const,
                });
            }
        } else if (eventStatus === 'completed' || eventStatus === 'error') {
            const task = lane.tasks.find(t => t.node_id === nodeId);
            if (task) {
                task.ended_at = now;
                task.duration_ms = durationMs ?? (now - task.started_at);
                task.status = eventStatus === 'error' ? 'failure' as const : 'success' as const;
            }
        }

        this.ganttData.total_duration_ms = Math.max(1, now - this.localGanttStartTime);
    }

    protected finalizeGantt(): void {
        if (!this.ganttData) return;
        this.localGanttMode = false;
        const now = Date.now();
        for (const lane of this.ganttData.lanes) {
            for (const task of lane.tasks) {
                if (task.status === 'running') {
                    task.ended_at = now;
                    task.duration_ms = now - task.started_at;
                    task.status = 'success';
                }
            }
        }
        this.ganttData.total_duration_ms = Math.max(1, now - this.ganttData.start_time);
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

    protected handleProficiencyConfirm = (taskId: string, confirmations: ConfirmedProposal[]): void => {
        (this.nodePanelService as any).sendMessage({
            type: 'capability_proposal_confirm',
            data: { task_id: taskId, confirmations },
        });
        this.proficiencyProposals = null;
        this.update();
    };

    protected handleProficiencyDismiss = (): void => {
        this.proficiencyProposals = null;
        this.update();
    };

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

    // ─────────────────────────────────────────────────────────────────────
    //  RENDER
    // ─────────────────────────────────────────────────────────────────────

    protected render(): React.ReactNode {
        const tabs: Array<{ id: ActiveTab; label: string; badge?: number }> = [
            { id: 'current', label: '当前绩效' },
            { id: 'history', label: '历史绩效', badge: this.taskHistory.length || undefined },
            {
                id: 'capability',
                label: '能力面板',
                badge: this.proficiencyProposals ? this.proficiencyProposals.proposals.length : undefined,
            },
        ];

        return (
            <div className="perf-panel">
                {/* Tab navigation */}
                <div className="perf-tabs">
                    {tabs.map(tab => (
                        <button
                            key={tab.id}
                            className={`perf-tab-btn${this.activeTab === tab.id ? ' perf-tab-btn--active' : ''}`}
                            onClick={() => { this.activeTab = tab.id; this.update(); }}
                        >
                            {tab.label}
                            {tab.badge !== undefined && tab.badge > 0 && (
                                <span className="perf-tab-badge">{tab.badge}</span>
                            )}
                        </button>
                    ))}
                </div>

                {/* Tab content */}
                <div className="perf-tab-content">
                    {this.activeTab === 'current' && this.renderCurrentTab()}
                    {this.activeTab === 'history' && this.renderHistoryTab()}
                    {this.activeTab === 'capability' && this.renderCapabilityTab()}
                </div>
            </div>
        );
    }

    // ─────────────────────────────────────────────────────────────────────
    //  TAB: 当前绩效
    // ─────────────────────────────────────────────────────────────────────

    protected renderCurrentTab(): React.ReactNode {
        const dataMap = this.buildDataMap();
        const tc = this.currentTaskContext;

        let config: DashboardConfig | undefined;
        if (tc?.dashboardConfig) {
            config = this.toDashboardConfig(tc.dashboardConfig);
            const primary = tc.entities.find(e => e.role === 'primary');
            const entityLabel = primary?.displayName || primary?.entityId || '';
            config.taskName = `${tc.taskName}: ${entityLabel}`;
            config.taskId = PHASE_LABELS[tc.phase] || tc.phase;
        }

        return (
            <div className="perf-tab-section">
                {/* Mission status banner */}
                {this.renderMissionStatusBanner()}

                {/* Oracle task-level outcome banner */}
                {this.renderMissionOutcomeBanner()}

                {/* Metrics summary */}
                {this.renderCurrentMetrics()}

                {/* Plan expectation or dashboard */}
                {this.planExpectation
                    ? <PlanExpectationView expectation={this.planExpectation} />
                    : config && <DashboardLayout config={config} dataMap={dataMap} />
                }

                {/* Planning phase breakdown */}
                {this.renderPlanningBreakdown()}

                {/* Oracle capability judgments */}
                {(this.missionStartedAt || this.oracleJudgments.length > 0) && this.renderOraclePanel()}

                {/* Gantt chart */}
                {this.ganttData && (
                    <div className="perf-section">
                        <div className="perf-section-title">
                            <span className="codicon codicon-graph" />
                            任务执行甘特图
                        </div>
                        <GanttChart data={this.ganttData} />
                    </div>
                )}

                {/* Pending feedback */}
                {this.pendingFeedback && (
                    <FeedbackCard
                        taskName={this.pendingFeedback.taskName}
                        entityName={this.pendingFeedback.entityName}
                        autoMetrics={this.pendingFeedback.autoMetrics}
                        onSubmit={(s, t, c) => this.handleFeedbackSubmit(s, t, c)}
                        onDismiss={() => this.handleFeedbackDismiss()}
                    />
                )}

                {/* Runtime monitoring */}
                {this.runtimeConnected && this.renderRuntimeDashboard()}
            </div>
        );
    }

    protected renderMissionOutcomeBanner(): React.ReactNode {
        const o = this.missionOutcome;
        if (!o) return null;
        const isSuccess = o.outcome === 'success';
        const isTimeout = o.outcome === 'timeout';
        const LABELS: Record<string, string> = { success: '任务成功', failure: '任务失败', timeout: '任务超时' };
        const label = LABELS[o.outcome] ?? o.outcome;
        const icon = isSuccess ? 'codicon-pass-filled' : isTimeout ? 'codicon-watch' : 'codicon-error';
        const modClass = isSuccess ? 'outcome--success' : isTimeout ? 'outcome--timeout' : 'outcome--failure';
        const d = o.details;
        const END_REASON_LABELS: Record<string, string> = {
            mission_goal_met: '目标达成',
            queue_completed:  '队列完成',
            timeout:          '超时',
            operator_abort:   '人工终止',
        };
        return (
            <div className={`perf-mission-outcome ${modClass}`}>
                <div className="perf-mission-outcome-header">
                    <span className={`codicon ${icon} perf-mission-outcome-icon`} />
                    <span className="perf-mission-outcome-label">{label}</span>
                    <button
                        className="perf-mission-outcome-dismiss"
                        onClick={() => { this.missionOutcome = null; this.update(); }}
                        title="关闭"
                    >
                        <span className="codicon codicon-close" />
                    </button>
                </div>
                <div className="perf-mission-outcome-chips">
                    {o.intent && <span className="perf-mission-outcome-chip">意图: {o.intent}</span>}
                    {o.entity_id && <span className="perf-mission-outcome-chip">实体: {o.entity_id}</span>}
                    {(d.task_count > 0) && (
                        <span className="perf-mission-outcome-chip">
                            {d.completed_count}/{d.task_count} 完成
                            {d.failed_count > 0 ? ` · ${d.failed_count} 失败` : ''}
                        </span>
                    )}
                    {d.end_reason && (
                        <span className="perf-mission-outcome-chip">
                            {END_REASON_LABELS[d.end_reason] ?? d.end_reason}
                        </span>
                    )}
                    {d.goal_confirmed && (
                        <span className="perf-mission-outcome-chip perf-mission-outcome-chip--confirmed">人工已确认</span>
                    )}
                </div>
            </div>
        );
    }

    protected renderOraclePanel(): React.ReactNode {
        const OUTCOME_META: Record<string, { label: string; icon: string; color: string }> = {
            true_positive:  { label: '正确检测', icon: 'codicon-pass-filled',    color: '#4caf50' },
            false_positive: { label: '误报',     icon: 'codicon-error',          color: '#ef5350' },
            reachable:      { label: '可到达',   icon: 'codicon-check',          color: '#4caf50' },
            unreachable:    { label: '不可到达', icon: 'codicon-circle-slash',   color: '#ef5350' },
        };
        const SOURCE_LABELS: Record<string, string> = {
            human_operator:  '人工判定',
            ue_ground_truth: 'UE 真值',
            navmesh:         'NavMesh',
            human_confirmed: '人工确认',
            system:          '系统',
            goal_extractor:  '目标解析',
        };

        // Per-(entity, capability) TP/FP aggregation
        const accuracyMap = new Map<string, { tp: number; fp: number; entity: string; cap: string }>();
        for (const j of this.oracleJudgments) {
            const key = `${j.entity_id}::${j.capability_id}`;
            const cur = accuracyMap.get(key) ?? { tp: 0, fp: 0, entity: j.entity_id, cap: j.capability_id };
            if (j.outcome === 'true_positive') cur.tp++;
            else if (j.outcome === 'false_positive') cur.fp++;
            accuracyMap.set(key, cur);
        }

        const recent = [...this.oracleJudgments].reverse().slice(0, 10);

        const g = this.missionGoalInfo;
        const o = this.missionOutcome;
        const goalObj = g?.mission_goal || {};
        const successCond = goalObj.success_condition;
        const hasGoal = !!g;
        const hasDetection = this.oracleJudgments.length > 0;
        const hasOutcome = !!o;

        return (
            <div className="perf-section">
                <div className="perf-section-title perf-section-title--oracle">
                    <span className="codicon codicon-eye" />
                    Oracle 视角
                    {this.oracleJudgments.length > 0 && (
                        <span className="perf-section-badge">{this.oracleJudgments.length} 条判定</span>
                    )}
                </div>

                {/* Phase 1: Mission Goal — shown as soon as task is parsed */}
                {hasGoal ? (
                    <div className="perf-oracle-goal-card">
                        <div className="perf-oracle-goal-header">
                            <span className="codicon codicon-target" />
                            <span className="perf-oracle-goal-title">任务目标</span>
                        </div>
                        <div className="perf-oracle-goal-objective">{g!.objective}</div>
                        <div className="perf-oracle-goal-chips">
                            {successCond?.key && (
                                <span className="perf-oracle-goal-chip">
                                    <span className="codicon codicon-key" style={{ marginRight: 3 } as any} />
                                    成功条件: {successCond.key}{successCond.expected != null ? ` = ${successCond.expected}` : ''}
                                </span>
                            )}
                            {goalObj.requires_confirmation && (
                                <span className="perf-oracle-goal-chip perf-oracle-goal-chip--confirm">
                                    <span className="codicon codicon-person" style={{ marginRight: 3 } as any} />
                                    需人工确认
                                </span>
                            )}
                            {!successCond && (
                                <span className="perf-oracle-goal-chip">
                                    <span className="codicon codicon-checklist" style={{ marginRight: 3 } as any} />
                                    完成全部任务即成功
                                </span>
                            )}
                            {g!.task_count > 0 && (
                                <span className="perf-oracle-goal-chip">
                                    {g!.task_count} 项子任务
                                </span>
                            )}
                            {g!.entities.length > 0 && (
                                <span className="perf-oracle-goal-chip">
                                    {g!.entities.join(', ')}
                                </span>
                            )}
                        </div>
                    </div>
                ) : (
                    <div className="perf-oracle-empty">
                        <span className="codicon codicon-loading codicon-modifier-spin" style={{ marginRight: 6 } as any} />
                        等待任务解析...
                    </div>
                )}

                {/* Phase 2: Detection / Human Decision judgments */}
                {hasDetection && (
                    <>
                        <div className="perf-oracle-accuracy-row">
                            {Array.from(accuracyMap.values()).map(({ entity, cap, tp, fp }) => {
                                const total = tp + fp;
                                const acc = total > 0 ? Math.round((tp / total) * 100) : 0;
                                const valClass = acc >= 70
                                    ? 'perf-oracle-acc-val--good'
                                    : acc >= 40
                                    ? 'perf-oracle-acc-val--warn'
                                    : 'perf-oracle-acc-val--bad';
                                return (
                                    <div key={`${entity}::${cap}`} className="perf-oracle-accuracy-chip">
                                        <span className="perf-oracle-acc-entity">{entity}</span>
                                        <span className="perf-oracle-acc-sep">/</span>
                                        <span className="perf-oracle-acc-cap">{cap}</span>
                                        <span className={`perf-oracle-acc-val ${valClass}`}>{acc}%</span>
                                        <span className="perf-oracle-acc-detail">TP:{tp} FP:{fp}</span>
                                    </div>
                                );
                            })}
                        </div>

                        <div className="perf-oracle-list">
                            {recent.map((j, i) => {
                                const meta = OUTCOME_META[j.outcome] ?? {
                                    label: j.outcome, icon: 'codicon-circle-outline', color: '#aaa',
                                };
                                const timeStr = new Date(j.timestamp * 1000).toLocaleTimeString();
                                const isHumanRight = j.outcome === 'false_positive' && j.source === 'human_operator';
                                const isRobotRight = j.outcome === 'true_positive';
                                return (
                                    <div key={j.judgment_id ?? i} className="perf-oracle-item">
                                        <span
                                            className={`codicon ${meta.icon} perf-oracle-outcome-icon`}
                                            style={{ color: meta.color } as any}
                                        />
                                        <div className="perf-oracle-item-body">
                                            <div className="perf-oracle-item-header">
                                                <span className="perf-oracle-entity">{j.entity_id}</span>
                                                <span className="perf-oracle-cap-dot">·</span>
                                                <span className="perf-oracle-cap">{j.capability_id}</span>
                                                <span
                                                    className="perf-oracle-outcome-label"
                                                    style={{ color: meta.color } as any}
                                                >
                                                    {meta.label}
                                                </span>
                                                {isHumanRight && (
                                                    <span className="perf-oracle-verdict perf-oracle-verdict--human">人做得对</span>
                                                )}
                                                {isRobotRight && (
                                                    <span className="perf-oracle-verdict perf-oracle-verdict--robot">机做得对</span>
                                                )}
                                            </div>
                                            <div className="perf-oracle-item-meta">
                                                <span className="perf-oracle-source">
                                                    {SOURCE_LABELS[j.source] ?? j.source}
                                                </span>
                                                <span className="perf-oracle-time">{timeStr}</span>
                                                {j.confidence < 1.0 && (
                                                    <span className="perf-oracle-confidence">
                                                        置信度 {Math.round(j.confidence * 100)}%
                                                    </span>
                                                )}
                                            </div>
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    </>
                )}

                {/* Phase 3: Task outcome — final success/failure/timeout */}
                {hasOutcome && (() => {
                    const isSuccess = o!.outcome === 'success';
                    const isTimeout = o!.outcome === 'timeout';
                    const RESULT_LABELS: Record<string, string> = { success: '任务成功', failure: '任务失败', timeout: '任务超时' };
                    const rIcon = isSuccess ? 'codicon-pass-filled' : isTimeout ? 'codicon-watch' : 'codicon-error';
                    const rColor = isSuccess ? '#28a745' : isTimeout ? '#ff9800' : '#dc3545';
                    const rClass = isSuccess ? 'outcome--success' : isTimeout ? 'outcome--timeout' : 'outcome--failure';
                    const d = o!.details;
                    const END_REASON_MAP: Record<string, string> = {
                        mission_goal_met: '目标达成', queue_completed: '队列完成',
                        timeout: '超时', operator_abort: '人工终止',
                    };
                    return (
                        <div className={`perf-oracle-result-card ${rClass}`}>
                            <div className="perf-oracle-result-header">
                                <span className={`codicon ${rIcon}`} style={{ color: rColor, fontSize: 16 } as any} />
                                <span className="perf-oracle-result-label" style={{ color: rColor } as any}>
                                    {RESULT_LABELS[o!.outcome] ?? o!.outcome}
                                </span>
                            </div>
                            <div className="perf-oracle-result-chips">
                                {o!.intent && <span className="perf-oracle-result-chip">意图: {o!.intent}</span>}
                                {o!.entity_id && <span className="perf-oracle-result-chip">实体: {o!.entity_id}</span>}
                                {d.task_count > 0 && (
                                    <span className="perf-oracle-result-chip">
                                        {d.completed_count}/{d.task_count} 完成
                                        {d.failed_count > 0 ? ` · ${d.failed_count} 失败` : ''}
                                    </span>
                                )}
                                {d.end_reason && (
                                    <span className="perf-oracle-result-chip">{END_REASON_MAP[d.end_reason] ?? d.end_reason}</span>
                                )}
                                {d.goal_confirmed && (
                                    <span className="perf-oracle-result-chip perf-oracle-result-chip--confirmed">人工已确认</span>
                                )}
                            </div>
                        </div>
                    );
                })()}
            </div>
        );
    }

    protected renderMissionStatusBanner(): React.ReactNode {
        const ms = this.missionSummary;

        if (ms) {
            const goalMet = ms.end_reason === 'mission_goal_met';
            return (
                <div className={`perf-mission-banner perf-mission-banner--${goalMet ? 'success' : 'complete'}`}>
                    <span className="perf-mission-banner-dot" />
                    <span className="perf-mission-banner-label">
                        {goalMet ? '目标达成：检测到炸弹' : '任务队列完成'}
                    </span>
                    <span className="perf-mission-banner-meta">
                        {ms.completed ?? 0} 完成 · {ms.failed ?? 0} 失败 · {ms.skipped ?? 0} 跳过
                    </span>
                </div>
            );
        }

        if (this.missionStartedAt) {
            const elapsedMs = Date.now() - this.missionStartedAt;
            return (
                <div className="perf-mission-banner perf-mission-banner--running">
                    <span className="perf-mission-banner-dot perf-mission-banner-dot--pulse" />
                    <span className="perf-mission-banner-label">任务进行中</span>
                    <span className="perf-mission-banner-meta">
                        {new Date(this.missionStartedAt).toLocaleTimeString()} · 已运行 {fmtMs(elapsedMs)}
                    </span>
                </div>
            );
        }

        return null;
    }

    protected renderCurrentMetrics(): React.ReactNode {
        const tc = this.currentTaskContext;
        const ms = this.missionSummary;

        const interventions = tc?.allocation.humanInterventions.length ?? 0;
        const machineSteps = tc?.allocation.machineSteps.length ?? 0;
        const decisionMs = tc?.decision?.latencyMs;

        const totalHistory = this.taskHistory.length;
        const autoApprovals = this.taskHistory.filter(
            h => h.decisionLatencyMs !== undefined && h.decisionLatencyMs < 2000
        ).length;
        const autonomyLevel = totalHistory > 0 ? Math.round((autoApprovals / totalHistory) * 100) : 0;

        return (
            <div className="perf-metrics-grid">
                {/* Mission timing */}
                {ms ? (
                    <>
                        <div className="perf-metric-card">
                            <div className="perf-metric-label">总任务时间</div>
                            <div className="perf-metric-value">{fmtMs(ms.total_duration_ms)}</div>
                        </div>
                        <div className="perf-metric-card">
                            <div className="perf-metric-label">规划耗时</div>
                            <div className="perf-metric-value perf-metric-value--blue">
                                {fmtMs(ms.planning_duration_ms > 0
                                    ? ms.planning_duration_ms
                                    : (this.frontendPlanningTotalMs ?? 0))}
                            </div>
                        </div>
                        <div className="perf-metric-card">
                            <div className="perf-metric-label">执行耗时</div>
                            <div className="perf-metric-value perf-metric-value--green">
                                {fmtMs(ms.execution_duration_ms)}
                            </div>
                        </div>
                        <div className="perf-metric-card">
                            <div className="perf-metric-label">人工介入</div>
                            <div className={`perf-metric-value${ms.human_intervention_count > 0 ? ' perf-metric-value--orange' : ''}`}>
                                {ms.human_intervention_count} 次
                            </div>
                            <div className="perf-metric-sub">{fmtMs(ms.human_intervention_ms)}</div>
                        </div>
                    </>
                ) : (
                    <>
                        {this.planningStartedAt && this.frontendPlanningTotalMs === undefined && (
                            <div className="perf-metric-card perf-metric-card--active">
                                <div className="perf-metric-label">规划中</div>
                                <div className="perf-metric-value perf-metric-value--blue">
                                    {fmtMs(Date.now() - this.planningStartedAt)}
                                </div>
                            </div>
                        )}
                        {this.frontendPlanningTotalMs !== undefined && (
                            <div className="perf-metric-card">
                                <div className="perf-metric-label">规划耗时</div>
                                <div className="perf-metric-value perf-metric-value--blue">
                                    {fmtMs(this.frontendPlanningTotalMs)}
                                </div>
                            </div>
                        )}
                        {decisionMs !== undefined && (
                            <div className="perf-metric-card">
                                <div className="perf-metric-label">审批耗时</div>
                                <div className="perf-metric-value">{(decisionMs / 1000).toFixed(1)}s</div>
                            </div>
                        )}
                        <div className="perf-metric-card">
                            <div className="perf-metric-label">人工介入</div>
                            <div className={`perf-metric-value${this.liveInterventionCount > 0 ? ' perf-metric-value--orange' : ''}`}>
                                {this.liveInterventionCount > 0
                                    ? `${this.liveInterventionCount} 次`
                                    : `${interventions} 次`}
                            </div>
                            {this.liveInterventionMs > 0 && (
                                <div className="perf-metric-sub">{fmtMs(this.liveInterventionMs)}</div>
                            )}
                        </div>
                    </>
                )}

                {tc && (
                    <>
                        <div className="perf-metric-card">
                            <div className="perf-metric-label">机器步骤</div>
                            <div className="perf-metric-value">{machineSteps}</div>
                        </div>
                        <div className="perf-metric-card">
                            <div className="perf-metric-label">自主等级</div>
                            <div className={`perf-metric-value${autonomyLevel >= 80 ? ' perf-metric-value--green' : autonomyLevel >= 50 ? ' perf-metric-value--orange' : ' perf-metric-value--red'}`}>
                                {autonomyLevel}%
                            </div>
                        </div>
                    </>
                )}
            </div>
        );
    }

    // ─────────────────────────────────────────────────────────────────────
    //  TAB: 历史绩效
    // ─────────────────────────────────────────────────────────────────────

    protected renderHistoryTab(): React.ReactNode {
        const hasTaskHistory = this.taskHistory.length > 0;
        const hasBottleneck = this.bottleneckHistory.length > 0;
        const hasProficiencyLog = this.proficiencyHistory.length > 0;
        const hasFeedback = this.recentFeedbackSummary.length > 0;

        if (!hasTaskHistory && !hasBottleneck && !hasProficiencyLog && !hasFeedback) {
            return (
                <div className="perf-empty-state">
                    <span className="codicon codicon-history" style={{ fontSize: 32, marginBottom: 8, opacity: 0.4 } as any} />
                    <div className="perf-empty-text">暂无历史记录</div>
                    <div className="perf-empty-sub">任务完成后将在此显示绩效历史</div>
                </div>
            );
        }

        return (
            <div className="perf-tab-section">
                {/* Mission summary cards from current/past missions */}
                {this.missionSummary && this.renderMissionSummaryCard()}

                {/* Task history table */}
                {hasTaskHistory && this.renderTaskHistoryTable()}

                {/* Bottleneck history */}
                {hasBottleneck && this.renderBottleneckHistory()}

                {/* Proficiency change log */}
                {hasProficiencyLog && this.renderProficiencyLog()}

                {/* Feedback history */}
                {hasFeedback && this.renderFeedbackHistory()}
            </div>
        );
    }

    protected renderMissionSummaryCard(): React.ReactNode {
        const ms = this.missionSummary;
        if (!ms) return null;

        const tasks: any[] = ms.tasks || [];

        return (
            <div className="perf-section">
                <div className="perf-section-title">
                    <span className="codicon codicon-checklist" />
                    最近任务总结
                </div>
                <div className="perf-history-card">
                    {/* Time breakdown bar */}
                    <div className="perf-time-bar-container">
                        {ms.planning_duration_ms > 0 && (
                            <div
                                className="perf-time-bar-segment perf-time-bar-segment--plan"
                                style={{ flex: ms.planning_duration_ms } as any}
                                title={`规划: ${fmtMs(ms.planning_duration_ms)}`}
                            >
                                规划 {fmtMs(ms.planning_duration_ms)}
                            </div>
                        )}
                        {ms.execution_duration_ms > 0 && (
                            <div
                                className="perf-time-bar-segment perf-time-bar-segment--exec"
                                style={{ flex: ms.execution_duration_ms } as any}
                                title={`执行: ${fmtMs(ms.execution_duration_ms)}`}
                            >
                                执行 {fmtMs(ms.execution_duration_ms)}
                            </div>
                        )}
                        {ms.human_intervention_ms > 0 && (
                            <div
                                className="perf-time-bar-segment perf-time-bar-segment--human"
                                style={{ flex: ms.human_intervention_ms } as any}
                                title={`人工介入: ${fmtMs(ms.human_intervention_ms)}`}
                            >
                                人工 {fmtMs(ms.human_intervention_ms)}
                            </div>
                        )}
                    </div>

                    {/* Sub-task detail table */}
                    {tasks.length > 0 && (
                        <table className="perf-task-table">
                            <thead>
                                <tr>
                                    <th>意图</th>
                                    <th>实体</th>
                                    <th>状态</th>
                                    <th>耗时</th>
                                    <th>介入</th>
                                </tr>
                            </thead>
                            <tbody>
                                {tasks.map((t: any, i: number) => (
                                    <tr key={i}>
                                        <td className="perf-task-intent">{t.intent || t.id || '-'}</td>
                                        <td>{t.entity || '-'}</td>
                                        <td>
                                            <span className={`perf-task-status perf-task-status--${t.status || 'unknown'}`}>
                                                {t.status === 'completed' ? '完成'
                                                    : t.status === 'failed' ? '失败'
                                                    : t.status === 'skipped' ? '跳过'
                                                    : t.status || '-'}
                                            </span>
                                        </td>
                                        <td>{t.elapsed_ms !== undefined ? fmtMs(t.elapsed_ms) : '-'}</td>
                                        <td>{t.human_intervention_count > 0
                                            ? `${t.human_intervention_count}次 / ${fmtMs(t.human_intervention_ms || 0)}`
                                            : '—'}
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    )}
                </div>
            </div>
        );
    }

    protected renderTaskHistoryTable(): React.ReactNode {
        const recent = this.taskHistory.slice().reverse();
        return (
            <div className="perf-section">
                <div className="perf-section-title">
                    <span className="codicon codicon-list-unordered" />
                    任务历史 ({this.taskHistory.length})
                </div>
                <table className="perf-task-table">
                    <thead>
                        <tr>
                            <th>任务</th>
                            <th>实体</th>
                            <th>结果</th>
                            <th>预估</th>
                            <th>实际</th>
                            <th>介入</th>
                        </tr>
                    </thead>
                    <tbody>
                        {recent.map((h, i) => (
                            <tr key={i}>
                                <td className="perf-task-intent" title={h.taskContextId}>{h.taskName}</td>
                                <td>{h.entityName}</td>
                                <td>
                                    <span className={`perf-task-status perf-task-status--${h.outcome || 'unknown'}`}>
                                        {h.outcome === 'success' ? '成功'
                                            : h.outcome === 'partial' ? '部分'
                                            : h.outcome === 'failed' ? '失败' : '?'}
                                    </span>
                                </td>
                                <td>{h.estimatedSeconds > 0 ? `${h.estimatedSeconds}s` : '—'}</td>
                                <td>{h.actualSeconds !== undefined ? `${h.actualSeconds}s` : '—'}</td>
                                <td>{h.humanInterventions}</td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
        );
    }

    protected renderBottleneckHistory(): React.ReactNode {
        const items = this.bottleneckHistory.slice().reverse();
        return (
            <div className="perf-section">
                <div className="perf-section-title">
                    <span className="codicon codicon-warning" />
                    瓶颈历史
                </div>
                <div className="perf-bottleneck-list">
                    {items.map((item, i) => {
                        const score = item.health_score ?? 0;
                        const scoreColor = score >= 0.7 ? '#00B05D' : score >= 0.4 ? '#ffb74d' : '#ef5350';
                        return (
                            <div key={i} className="perf-bottleneck-item">
                                <div className="perf-bottleneck-header">
                                    <span className="perf-bottleneck-task">{item.task_id}</span>
                                    <span className="perf-bottleneck-time">
                                        {new Date(item.timestamp * 1000).toLocaleString()}
                                    </span>
                                </div>
                                <div className="perf-bottleneck-row">
                                    <span>健康分: </span>
                                    <span style={{ color: scoreColor, fontWeight: 600 } as any}>
                                        {(score * 100).toFixed(0)}%
                                    </span>
                                    <span style={{ marginLeft: 12 } as any}>
                                        总耗时: {fmtMs(item.total_duration_ms)}
                                    </span>
                                </div>
                                {item.summary && (
                                    <div className="perf-bottleneck-summary">{item.summary}</div>
                                )}
                            </div>
                        );
                    })}
                </div>
            </div>
        );
    }

    protected renderProficiencyLog(): React.ReactNode {
        return (
            <div className="perf-section">
                <div className="perf-section-title">
                    <span className="codicon codicon-pulse" />
                    熟练度变更记录
                </div>
                <div className="perf-proficiency-log">
                    {this.proficiencyHistory.slice(0, 20).map((entry, i) => {
                        const accepted = entry.accepted === 1;
                        const rejected = entry.accepted === 0;
                        return (
                            <div key={i} className="perf-prof-log-item">
                                <div className="perf-prof-log-header">
                                    <span className="perf-prof-entity">{entry.entity_id}</span>
                                    <span className="perf-prof-cap">{entry.capability_id}</span>
                                    <span className={`perf-prof-status ${accepted ? 'perf-prof-status--ok' : rejected ? 'perf-prof-status--reject' : 'perf-prof-status--pending'}`}>
                                        {accepted ? '已接受' : rejected ? '已拒绝' : '待确认'}
                                    </span>
                                    <span className="perf-prof-time">
                                        {new Date(entry.timestamp * 1000).toLocaleTimeString()}
                                    </span>
                                </div>
                                <div className="perf-prof-log-row">
                                    <span className="perf-prof-change">
                                        {(entry.previous_value * 100).toFixed(0)}%
                                        <span className="codicon codicon-arrow-right" style={{ margin: '0 4px', fontSize: 10 } as any} />
                                        {entry.confirmed_value !== null
                                            ? `${(entry.confirmed_value * 100).toFixed(0)}%`
                                            : '—'}
                                    </span>
                                    {entry.reason && (
                                        <span className="perf-prof-reason">{entry.reason}</span>
                                    )}
                                </div>
                            </div>
                        );
                    })}
                </div>
            </div>
        );
    }

    // ─────────────────────────────────────────────────────────────────────
    //  TAB: 能力面板
    // ─────────────────────────────────────────────────────────────────────

    protected renderCapabilityTab(): React.ReactNode {
        const gaugeEntries = this.getGaugeEntries();
        const hasCapabilities = gaugeEntries.length > 0;
        const hasProposals = !!this.proficiencyProposals;
        const hasBottleneck = !!this.bottleneckLive;

        if (!hasCapabilities && !hasProposals && !hasBottleneck && !this.planExpectation) {
            return (
                <div className="perf-empty-state">
                    <span className="codicon codicon-extensions" style={{ fontSize: 32, marginBottom: 8, opacity: 0.4 } as any} />
                    <div className="perf-empty-text">暂无能力数据</div>
                    <div className="perf-empty-sub">实体执行任务后将在此显示能力评估</div>
                </div>
            );
        }

        return (
            <div className="perf-tab-section">
                {/* Plan expectation (capability allocation overview) */}
                {this.planExpectation && (
                    <div className="perf-section">
                        <div className="perf-section-title">
                            <span className="codicon codicon-eye" />
                            方案预期
                        </div>
                        <PlanExpectationView expectation={this.planExpectation} />
                    </div>
                )}

                {/* Proficiency proposals — confirmation panel */}
                {hasProposals && (
                    <div className="perf-section">
                        <div className="perf-section-title perf-section-title--highlight">
                            <span className="codicon codicon-bell" />
                            待确认熟练度更新
                            <span className="perf-tab-badge" style={{ marginLeft: 6 } as any}>
                                {this.proficiencyProposals!.proposals.length}
                            </span>
                        </div>
                        <ProficiencyProposalCard
                            taskId={this.proficiencyProposals!.task_id}
                            proposals={this.proficiencyProposals!.proposals}
                            onConfirm={this.handleProficiencyConfirm}
                            onDismiss={this.handleProficiencyDismiss}
                        />
                    </div>
                )}

                {/* Bottleneck analysis (from feedback pipeline) */}
                {hasBottleneck && (
                    <div className="perf-section">
                        <div className="perf-section-title perf-section-title--bottleneck">
                            <span className="codicon codicon-warning" />
                            瓶颈分析
                            {this.bottleneckLive!.bottlenecks.length > 0 && (
                                <span className="perf-section-badge perf-section-badge--warn">
                                    {this.bottleneckLive!.bottlenecks.length} 项
                                </span>
                            )}
                            <span className="perf-bottleneck-task-id">
                                {this.bottleneckLive!.task_id}
                            </span>
                        </div>
                        <BottleneckPanel data={this.bottleneckLive} />
                    </div>
                )}

                {/* Current proficiency per entity */}
                {hasCapabilities && (
                    <div className="perf-section">
                        <div className="perf-section-title">
                            <span className="codicon codicon-graph-scatter" />
                            当前能力评估
                        </div>
                        {gaugeEntries.map(entry => (
                            <CapabilityGauge
                                key={entry.entityId}
                                entityName={entry.entityName}
                                capabilities={entry.capabilities}
                            />
                        ))}
                    </div>
                )}
            </div>
        );
    }

    // ─────────────────────────────────────────────────────────────────────
    //  Shared render helpers
    // ─────────────────────────────────────────────────────────────────────

    protected renderPlanningBreakdown(): React.ReactNode {
        const activeSteps = this.planningSteps.filter(s => s.status !== 'idle');
        if (activeSteps.length === 0) return null;

        const anyActive = activeSteps.some(s => s.status === 'active');
        const allDone = activeSteps.every(s => s.status === 'done' || s.status === 'error');
        const sumMs = activeSteps.reduce((acc, s) => acc + (s.durationMs ?? 0), 0);

        return (
            <div className="perf-section">
                <div className="perf-section-title">
                    {anyActive
                        ? <span className="codicon codicon-loading codicon-modifier-spin" />
                        : <span className="codicon codicon-symbol-event" />
                    }
                    规划阶段耗时
                    {allDone && this.frontendPlanningTotalMs !== undefined && (
                        <span className="perf-section-badge perf-section-badge--green">
                            总计 {fmtMs(this.frontendPlanningTotalMs)}
                        </span>
                    )}
                    {anyActive && this.planningStartedAt && (
                        <span className="perf-section-badge perf-section-badge--blue">
                            进行中 {fmtMs(Date.now() - this.planningStartedAt)}
                        </span>
                    )}
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 3 } as any}>
                    {activeSteps.map(step => {
                        const pct = sumMs > 0 && step.durationMs ? Math.round((step.durationMs / sumMs) * 100) : 0;
                        return (
                            <div key={step.id} style={{ fontSize: 11 } as any}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 2 } as any}>
                                    <span style={{
                                        color: step.status === 'done' ? '#2ea043'
                                            : step.status === 'active' ? '#42a5f5'
                                            : step.status === 'error' ? '#ef5350' : '#888',
                                        width: 10, flexShrink: 0, textAlign: 'center',
                                    } as any}>
                                        {step.status === 'done' ? '✓' : step.status === 'active' ? '●' : step.status === 'error' ? '✗' : '○'}
                                    </span>
                                    <span style={{ flex: 1, color: 'var(--theia-foreground)' } as any}>{step.name}</span>
                                    <span style={{ color: '#888', minWidth: 32, textAlign: 'right' } as any}>
                                        {step.durationMs !== undefined ? fmtMs(step.durationMs) : step.status === 'active' ? '…' : ''}
                                    </span>
                                </div>
                                {step.durationMs !== undefined && pct > 0 && (
                                    <div style={{ marginLeft: 16, height: 3, borderRadius: 2, background: '#333', overflow: 'hidden' } as any}>
                                        <div style={{
                                            height: '100%', width: `${pct}%`,
                                            background: step.status === 'error' ? '#ef5350' : '#42a5f5',
                                            borderRadius: 2,
                                        } as any} />
                                    </div>
                                )}
                            </div>
                        );
                    })}
                </div>
            </div>
        );
    }

    protected renderRuntimeDashboard(): React.ReactNode {
        const aliveCount = Array.from(this.entityLiveness.values()).filter(v => v.alive).length;
        const deadCount = Array.from(this.entityLiveness.values()).filter(v => !v.alive).length;

        return (
            <div className="perf-section">
                <div className="perf-section-title">
                    <span className="codicon codicon-pulse" />
                    Runtime 监控
                </div>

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
            <div className="perf-section">
                <div className="perf-section-title">
                    <span className="codicon codicon-comment-discussion" />
                    近期任务反馈
                </div>
                <div className="perf-feedback-history">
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
