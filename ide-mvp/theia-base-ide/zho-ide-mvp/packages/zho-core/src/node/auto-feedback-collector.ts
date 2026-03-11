/**
 * AutoFeedbackCollector — 任务完成时自动采集执行指标
 *
 * 从 TaskContext、waypointTracker、FeedbackMonitor 中提取定量指标，
 * 生成 TaskFeedbackReport.auto 部分，供后续人类评分和能力调整使用。
 */

import type { TaskContext, TaskFeedbackReport, AutoFeedbackMetrics } from '../common/task-context';

const TASK_TYPE_TO_CAPABILITY: Record<string, string> = {
    path_planning: 'navigation',
    patrol: 'patrol',
    inspection: 'inspection',
    transport: 'transport',
    navigate: 'navigation',
};

export interface WaypointTrackerSnapshot {
    total: number;
    reached: number;
}

export interface DeviationSnapshot {
    maxDeviation: number;
    avgDeviation: number;
}

export class AutoFeedbackCollector {

    private waypointSnapshots = new Map<string, WaypointTrackerSnapshot>();
    private deviationSnapshots = new Map<string, DeviationSnapshot>();

    recordWaypointSnapshot(taskContextId: string, total: number, reached: number): void {
        this.waypointSnapshots.set(taskContextId, { total, reached });
    }

    recordDeviationSnapshot(taskContextId: string, maxDeviation: number, avgDeviation: number): void {
        this.deviationSnapshots.set(taskContextId, { maxDeviation, avgDeviation });
    }

    collect(ctx: TaskContext): TaskFeedbackReport | null {
        const entity = ctx.entities.find(e => e.role === 'primary');
        if (!entity) return null;

        const capId = this.inferCapabilityId(ctx);
        const execution = ctx.execution;

        const plannedSec = execution?.estimatedDurationSec ?? 0;
        const actualSec = execution?.actualDurationSec ?? 0;
        const timeEfficiency = plannedSec > 0 ? actualSec / plannedSec : 1;

        const wpSnap = this.waypointSnapshots.get(ctx.id);
        const waypointsPlanned = wpSnap?.total ?? this.extractWaypointCount(ctx);
        const waypointsReached = wpSnap?.reached ?? (execution?.outcome === 'success' ? waypointsPlanned : 0);
        const completionRate = waypointsPlanned > 0 ? waypointsReached / waypointsPlanned : (execution?.outcome === 'success' ? 1 : 0);

        const devSnap = this.deviationSnapshots.get(ctx.id);

        const auto: AutoFeedbackMetrics = {
            outcome: execution?.outcome ?? 'failed',
            plannedDurationSec: plannedSec,
            actualDurationSec: actualSec,
            timeEfficiency,
            waypointsPlanned,
            waypointsReached,
            completionRate,
            maxDeviation: devSnap?.maxDeviation,
            avgDeviation: devSnap?.avgDeviation,
        };

        const report: TaskFeedbackReport = {
            taskContextId: ctx.id,
            entityId: entity.entityId,
            capabilityId: capId,
            timestamp: Date.now(),
            auto,
        };

        this.waypointSnapshots.delete(ctx.id);
        this.deviationSnapshots.delete(ctx.id);

        return report;
    }

    private inferCapabilityId(ctx: TaskContext): string {
        if (ctx.input.capabilityId && typeof ctx.input.capabilityId === 'string') {
            return ctx.input.capabilityId;
        }
        return TASK_TYPE_TO_CAPABILITY[ctx.taskType] ?? ctx.taskType;
    }

    private extractWaypointCount(ctx: TaskContext): number {
        const wps = ctx.planResult?.waypoints ?? ctx.input.waypoints;
        if (Array.isArray(wps)) return wps.length;
        return 0;
    }
}
