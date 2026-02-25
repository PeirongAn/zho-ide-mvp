import * as React from 'react';
import { injectable, inject, postConstruct } from '@theia/core/shared/inversify';
import { ReactWidget } from '@theia/core/lib/browser/widgets/react-widget';
import { Message } from '@theia/core/lib/browser/widgets/widget';
import { Disposable } from '@theia/core/lib/common';
import { PERFORMANCE_PANEL_ID, PERFORMANCE_PANEL_LABEL, DashboardConfig } from '../common/protocol';
import { DashboardLayout, ComponentData } from './components/DashboardLayout';
import { NodePanelService } from 'zho-node-panel/lib/browser/node-panel-service';

import './style.css';

interface PathExecution {
    entityId: string;
    entityName: string;
    waypointCount: number;
    estimatedSeconds: number;
    /** 路径规划完成时间 — 用于审批耗时 */
    planTime: number;
    /** 用户点"转化"后实际执行开始时间 */
    executeTime?: number;
    endTime?: number;
    actualSeconds?: number;
    status: 'pending' | 'running' | 'completed' | 'failed';
}

const DASHBOARD_CONFIG: DashboardConfig = {
    layout: 'grid-2x2',
    taskId: '',
    taskName: '路径执行绩效',
    components: [
        {
            id: 'progress',
            type: 'ProgressRing',
            title: '路径完成度',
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
            title: '路径点进度',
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

@injectable()
export class PerformancePanelWidget extends ReactWidget {
    static readonly ID = PERFORMANCE_PANEL_ID;
    static readonly LABEL = PERFORMANCE_PANEL_LABEL;

    @inject(NodePanelService)
    protected readonly nodePanelService!: NodePanelService;

    protected current?: PathExecution;
    protected history: PathExecution[] = [];
    protected disposables: Disposable[] = [];
    protected tickTimer?: ReturnType<typeof setInterval>;

    @postConstruct()
    protected init(): void {
        this.id = PerformancePanelWidget.ID;
        this.title.label = PerformancePanelWidget.LABEL;
        this.title.caption = PerformancePanelWidget.LABEL;
        this.title.closable = true;
        this.title.iconClass = 'codicon codicon-dashboard';

        this.disposables.push(
            this.nodePanelService.onPathPlanResult(r => this.handlePathPlanResult(r)),
            this.nodePanelService.onEntityEvent(e => this.handleEntityEvent(e)),
            this.nodePanelService.onExecutePathResult(r => this.handleExecuteResult(r)),
        );

        this.tickTimer = setInterval(() => {
            if (!this.current) return;
            if (this.current.status === 'running') {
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

    /**
     * 路径规划完成 → 记录数据，但不开始计时（status = pending）
     */
    protected handlePathPlanResult(result: any): void {
        if (result.status !== 'success' || !result.waypoints?.length) return;

        const waypoints = result.waypoints as Array<{ x: number; y: number; z: number }>;
        const entityId = result.entityId || 'unknown';

        this.current = {
            entityId,
            entityName: entityId,
            waypointCount: waypoints.length,
            estimatedSeconds: estimatePathDuration(waypoints),
            planTime: Date.now(),
            status: 'pending',
        };
        this.update();
    }

    /**
     * UE 回传实体事件（如果有的话）
     */
    protected handleEntityEvent(event: any): void {
        if (!this.current || this.current.status !== 'running') return;
        if (event.entityId !== this.current.entityId) return;

        if (event.eventType === 'path_complete') {
            this.finishCurrent('completed');
        }
    }

    /**
     * 执行路径结果 → 成功时开始计时，失败时标记失败
     */
    protected handleExecuteResult(result: any): void {
        if (!this.current) return;

        if (result.status === 'success' || result.status === 'published') {
            this.current.status = 'running';
            this.current.executeTime = Date.now();
            this.update();
        } else if (result.status === 'failed') {
            this.finishCurrent('failed');
        }
    }

    /**
     * 预估时间到达后自动标记完成（因为 UE 暂未回传进度事件）
     */
    private checkAutoComplete(): void {
        if (!this.current || this.current.status !== 'running' || !this.current.executeTime) return;
        const elapsed = (Date.now() - this.current.executeTime) / 1000;
        const overrun = elapsed - this.current.estimatedSeconds;
        if (overrun > 2) {
            this.finishCurrent('completed');
        }
    }

    private finishCurrent(status: 'completed' | 'failed'): void {
        if (!this.current) return;
        this.current.status = status;
        this.current.endTime = Date.now();
        if (this.current.executeTime) {
            this.current.actualSeconds = Math.round((this.current.endTime - this.current.executeTime) / 1000);
        }
        this.history.push({ ...this.current });
        if (this.history.length > 10) this.history.shift();
        this.update();
    }

    /** 基于时间插值的进度百分比 */
    private getTimeProgress(): number {
        if (!this.current) return 0;
        if (this.current.status === 'completed') return 100;
        if (this.current.status === 'failed') return 0;
        if (this.current.status === 'pending') return 0;
        if (!this.current.executeTime) return 0;

        const elapsed = (Date.now() - this.current.executeTime) / 1000;
        const ratio = elapsed / this.current.estimatedSeconds;
        return Math.min(99, Math.round(ratio * 100));
    }

    /** 基于时间插值的路径点进度 */
    private getWaypointProgress(): number {
        if (!this.current || !this.current.executeTime) return 0;
        if (this.current.status === 'completed') return this.current.waypointCount;
        if (this.current.status !== 'running') return 0;

        const elapsed = (Date.now() - this.current.executeTime) / 1000;
        const ratio = elapsed / this.current.estimatedSeconds;
        return Math.min(this.current.waypointCount, Math.floor(ratio * this.current.waypointCount));
    }

    protected buildDataMap(): Map<string, ComponentData> {
        const dm = new Map<string, ComponentData>();
        const cur = this.current;

        if (!cur) {
            dm.set('progress', { metricId: 'progress', value: 0, alertLevel: 'normal' });
            dm.set('eta', { metricId: 'eta', remainingSeconds: 0 });
            dm.set('steps', { metricId: 'steps', currentStep: 0, totalSteps: 0, stepLabels: ['等待任务...'] });
            dm.set('time-compare', { metricId: 'time-compare', series: [] });
            return dm;
        }

        const progress = this.getTimeProgress();
        dm.set('progress', {
            metricId: 'progress',
            value: progress,
            alertLevel: cur.status === 'failed' ? 'critical'
                : progress < 20 ? 'warning' : 'normal',
        });

        let remaining = 0;
        if (cur.status === 'running' && cur.executeTime) {
            const elapsed = Math.round((Date.now() - cur.executeTime) / 1000);
            remaining = Math.max(0, cur.estimatedSeconds - elapsed);
        } else if (cur.status === 'pending') {
            remaining = cur.estimatedSeconds;
        }
        dm.set('eta', {
            metricId: 'eta',
            remainingSeconds: remaining,
            alertLevel: remaining > 0 && remaining < 10 ? 'warning' : 'normal',
        });

        const stepCount = Math.min(cur.waypointCount, 8);
        const stepInterval = cur.waypointCount > stepCount
            ? Math.floor(cur.waypointCount / stepCount) : 1;
        const stepLabels: string[] = [];
        for (let i = 0; i < stepCount; i++) {
            stepLabels.push(`P${i * stepInterval + 1}`);
        }
        const currentWp = this.getWaypointProgress();
        const currentStep = stepCount > 0
            ? Math.min(stepCount, Math.floor(currentWp / stepInterval))
            : 0;

        dm.set('steps', {
            metricId: 'steps',
            currentStep,
            totalSteps: stepCount,
            stepLabels,
        });

        const series: Array<{ label: string; value: number; value2?: number }> = [];
        const recentHistory = this.history.slice(-5);
        for (const h of recentHistory) {
            series.push({
                label: h.entityName.length > 8 ? h.entityName.slice(0, 8) : h.entityName,
                value: h.estimatedSeconds,
                value2: h.actualSeconds ?? 0,
            });
        }
        if (cur.status === 'running' && cur.executeTime) {
            const elapsed = Math.round((Date.now() - cur.executeTime) / 1000);
            series.push({
                label: '当前',
                value: cur.estimatedSeconds,
                value2: elapsed,
            });
        }
        dm.set('time-compare', { metricId: 'time-compare', series });

        return dm;
    }

    protected render(): React.ReactNode {
        const dataMap = this.buildDataMap();
        const config = { ...DASHBOARD_CONFIG };

        if (this.current) {
            config.taskName = `路径执行: ${this.current.entityName}`;
            const statusLabels: Record<string, string> = {
                pending: '待执行',
                running: '执行中',
                completed: '已完成',
                failed: '失败',
            };
            config.taskId = statusLabels[this.current.status] || '';
        }

        return (
            <div className="perf-panel">
                <DashboardLayout config={config} dataMap={dataMap} />
            </div>
        );
    }

    dispose(): void {
        if (this.tickTimer) clearInterval(this.tickTimer);
        this.disposables.forEach(d => d.dispose());
        this.disposables = [];
        super.dispose();
    }
}
