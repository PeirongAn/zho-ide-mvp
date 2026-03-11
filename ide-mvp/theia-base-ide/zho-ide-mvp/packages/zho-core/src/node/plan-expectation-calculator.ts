/**
 * PlanExpectationCalculator — 方案预期指标计算器
 *
 * 在 GanttPlan 生成后，结合 EntitySnapshot、FeedbackStore、CapabilityAdjuster
 * 计算每个实体和任务的预期指标（距离、时长、风险、电量消耗等）。
 */

import type { PlanExpectation, EntityExpectation, TaskExpectation } from '../common/plan-expectation';
import type { EntitySnapshot } from '../context/entity-snapshot';
import type { FeedbackStore } from './feedback-store';
import type { CapabilityAdjuster } from './capability-adjuster';

interface ContextIndexerLike {
    getAllContexts(): EntitySnapshot[];
}

function distance3D(a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }): number {
    const dx = a.x - b.x;
    const dy = a.y - b.y;
    const dz = a.z - b.z;
    return Math.sqrt(dx * dx + dy * dy + dz * dz);
}

function waypointChainDistance(
    startPos: { x: number; y: number; z: number },
    waypoints: Array<{ x: number; y: number; z: number }>,
): number {
    if (waypoints.length === 0) return 0;
    let total = distance3D(startPos, waypoints[0]);
    for (let i = 1; i < waypoints.length; i++) {
        total += distance3D(waypoints[i - 1], waypoints[i]);
    }
    return total;
}

export class PlanExpectationCalculator {

    calculate(
        plan: any,
        contextIndexer: ContextIndexerLike,
        feedbackStore: FeedbackStore,
        capabilityAdjuster: CapabilityAdjuster,
    ): PlanExpectation {
        const allSnapshots = contextIndexer.getAllContexts();
        const snapshotMap = new Map<string, EntitySnapshot>();
        for (const s of allSnapshots) {
            snapshotMap.set(s.entityId, s);
        }
        const lanes: any[] = plan.lanes ?? [];

        const entityExpectations: EntityExpectation[] = [];
        const taskExpectations: TaskExpectation[] = [];

        let totalHumanTasks = 0;
        let totalMachineTasks = 0;
        let maxLaneDuration = 0;
        let riskAccum = 0;
        let riskCount = 0;

        for (const lane of lanes) {
            const executorId: string = lane.executorId;
            const executorType: string = lane.executorType;
            const executorName: string = lane.executorName ?? executorId;
            const tasks: any[] = lane.tasks ?? [];

            if (executorType === 'human') {
                totalHumanTasks += tasks.length;
                for (const task of tasks) {
                    taskExpectations.push({
                        taskId: task.id,
                        taskName: task.name ?? '',
                        entityId: executorId,
                        entityName: executorName,
                        action: task.action ?? '',
                        executorType: 'human',
                        distanceM: 0,
                        llmEstimatedSec: task.estimatedDurationSec ?? 60,
                        calculatedEstimatedSec: task.estimatedDurationSec ?? 60,
                        riskScore: 0,
                        status: 'pending',
                    });
                }
                continue;
            }

            totalMachineTasks += tasks.length;

            const snapshot: EntitySnapshot | undefined = snapshotMap.get(executorId);
            const entityPos = snapshot
                ? { x: snapshot.pose.x, y: snapshot.pose.y, z: snapshot.pose.z }
                : { x: 0, y: 0, z: 0 };

            const maxSpeed = snapshot?.constraints?.maxSpeed ?? 3;
            const maxRange = snapshot?.constraints?.maxRange ?? 4000;
            const battery = snapshot?.battery ?? 1.0;
            const entityType = snapshot?.entityType ?? 'machine';

            let laneTotalDistance = 0;
            let laneTotalDuration = 0;
            let currentPos = { ...entityPos };

            const capsFeedbacks = new Map<string, number>();

            for (const task of tasks) {
                const waypoints: Array<{ x: number; y: number; z: number }> = task.params?.waypoints ?? [];
                const action: string = (task.action ?? 'move').toLowerCase();
                const llmEstimatedSec: number = task.estimatedDurationSec ?? 60;

                const dist = waypointChainDistance(currentPos, waypoints);
                const calculatedSec = maxSpeed > 0 ? dist / maxSpeed : llmEstimatedSec;

                let capReliability = 1.0;
                if (!capsFeedbacks.has(action)) {
                    const feedbacks = feedbackStore.getByCapability(executorId, action);
                    capReliability = capabilityAdjuster.computeReliability(feedbacks);
                    capsFeedbacks.set(action, capReliability);
                } else {
                    capReliability = capsFeedbacks.get(action)!;
                }

                const riskScore = 1 - capReliability;

                taskExpectations.push({
                    taskId: task.id,
                    taskName: task.name ?? '',
                    entityId: executorId,
                    entityName: executorName,
                    action: task.action ?? '',
                    executorType: 'machine',
                    distanceM: Math.round(dist),
                    llmEstimatedSec,
                    calculatedEstimatedSec: Math.round(calculatedSec),
                    riskScore: Math.round(riskScore * 100) / 100,
                    status: 'pending',
                });

                laneTotalDistance += dist;
                laneTotalDuration += calculatedSec;

                if (waypoints.length > 0) {
                    currentPos = { ...waypoints[waypoints.length - 1] };
                }
            }

            const effectiveBattery = Math.max(0, battery - 0.2);
            const effectiveRange = maxRange * effectiveBattery;
            const batteryPct = effectiveRange > 0
                ? Math.min(1, laneTotalDistance / effectiveRange)
                : 0;

            const structCaps = snapshot?.structuredCapabilities ?? [];
            const usedActions = new Set(tasks.map((t: any) => (t.action ?? '').toLowerCase()));
            const capMatch = structCaps.map(cap => {
                const feedbacks = feedbackStore.getByCapability(executorId, cap.id);
                const reliability = capabilityAdjuster.computeReliability(feedbacks);
                return {
                    id: cap.id,
                    name: cap.name,
                    reliability: Math.round(reliability * 100) / 100,
                    used: usedActions.has(cap.id.toLowerCase()),
                };
            });

            const entityRisk = capMatch.length > 0
                ? capMatch.filter(c => c.used).reduce((sum, c) => sum + (1 - c.reliability), 0) /
                  Math.max(1, capMatch.filter(c => c.used).length)
                : 0;

            entityExpectations.push({
                entityId: executorId,
                entityName: executorName,
                entityType,
                assignedTaskCount: tasks.length,
                totalDistanceM: Math.round(laneTotalDistance),
                estimatedTotalDurationSec: Math.round(laneTotalDuration),
                batteryConsumptionPct: Math.round(batteryPct * 100),
                currentBattery: Math.round(battery * 100),
                riskScore: Math.round(entityRisk * 100) / 100,
                maxSpeed,
                capabilityMatch: capMatch,
            });

            riskAccum += entityRisk;
            riskCount++;

            if (laneTotalDuration > maxLaneDuration) {
                maxLaneDuration = laneTotalDuration;
            }
        }

        const overallRisk = riskCount > 0 ? riskAccum / riskCount : 0;

        return {
            planId: plan.id ?? '',
            planName: plan.name ?? '',
            phase: 'generated',
            generatedAt: Date.now(),
            totalEstimatedDurationSec: Math.round(maxLaneDuration),
            overallRiskScore: Math.round(overallRisk * 100) / 100,
            totalTaskCount: totalHumanTasks + totalMachineTasks,
            machineTaskCount: totalMachineTasks,
            humanTaskCount: totalHumanTasks,
            entityExpectations,
            taskExpectations,
        };
    }
}
