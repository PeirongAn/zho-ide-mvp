/**
 * BT Feedback Collector
 *
 * Collects node-level performance metrics from completed BehaviorTree executions
 * and formats them for LLM prompt injection to enable evolution-driven re-planning.
 */

import type { TaskFeedbackReport } from '../common/task-context';
import type { FeedbackStore } from './feedback-store';
import type { CapabilityAdjuster } from './capability-adjuster';
import type { BayesianCompetence } from './bayesian-competence';

export interface BTNodeFeedback {
    nodeId: string;
    nodeName: string;
    nodeType: string;
    executorId?: string;
    action?: string;
    status: 'success' | 'failure' | 'running' | 'idle';
    plannedDurationSec: number;
    actualDurationSec: number;
    timeEfficiency: number;
    failureReason?: string;
    waypointsPlanned: number;
    waypointsReached: number;
    completionRate: number;
    /** 执行期间人工干预次数 */
    interventionCount: number;
}

export interface BTPlanFeedback {
    treeId: string;
    treeName: string;
    timestamp: number;
    totalNodes: number;
    completedNodes: number;
    failedNodes: number;
    overallSuccess: boolean;
    totalDurationSec: number;
    nodeFeedbacks: BTNodeFeedback[];
}

export class BTFeedbackCollector {

    constructor(
        private readonly feedbackStore: FeedbackStore,
        private readonly capabilityAdjuster?: CapabilityAdjuster
    ) {}

    /**
     * Collects per-node feedback from a completed (or failed) BehaviorTree.
     */
    collectTreeFeedback(tree: any): BTPlanFeedback {
        const nodes = tree.nodes ?? {};
        const actionNodes = Object.values(nodes).filter((n: any) => n.type === 'action');
        const nodeFeedbacks: BTNodeFeedback[] = [];
        let completedCount = 0;
        let failedCount = 0;
        let earliest = Infinity;
        let latest = 0;

        for (const node of actionNodes as any[]) {
            const estimatedDur = node.estimatedDurationSec ?? 60;
            const startTime = node.startedAt ?? Date.now() - estimatedDur * 1000;
            const endTime = node.status === 'success' || node.status === 'failure'
                ? (node.completedAt ?? Date.now()) : Date.now();
            const actualDur = Math.max(1, (endTime - startTime) / 1000);
            const isSuccess = node.status === 'success';
            const waypoints = node.params?.waypoints ?? [];

            if (startTime < earliest) earliest = startTime;
            if (endTime > latest) latest = endTime;

            if (isSuccess) completedCount++;
            if (node.status === 'failure') failedCount++;

            const interventionCount = node.interventionCount ?? 0;

            const feedback: BTNodeFeedback = {
                nodeId: node.id,
                nodeName: node.name || node.id,
                nodeType: node.type,
                executorId: node.executorId,
                action: node.action,
                status: isSuccess ? 'success' : (node.status === 'failure' ? 'failure' : node.status ?? 'idle'),
                plannedDurationSec: estimatedDur,
                actualDurationSec: Math.round(actualDur),
                timeEfficiency: estimatedDur / Math.max(1, actualDur),
                failureReason: node.failureReason,
                waypointsPlanned: waypoints.length,
                waypointsReached: isSuccess ? waypoints.length : 0,
                completionRate: isSuccess ? 1 : 0,
                interventionCount,
            };
            nodeFeedbacks.push(feedback);

            if (node.executorId) {
                const report: TaskFeedbackReport = {
                    taskContextId: `bt_${tree.id}_${node.id}`,
                    entityId: node.executorId,
                    capabilityId: (node.action ?? 'unknown').toLowerCase(),
                    timestamp: Date.now(),
                    auto: {
                        outcome: isSuccess ? 'success' : 'failed',
                        plannedDurationSec: estimatedDur,
                        actualDurationSec: Math.round(actualDur),
                        timeEfficiency: feedback.timeEfficiency,
                        waypointsPlanned: waypoints.length,
                        waypointsReached: isSuccess ? waypoints.length : 0,
                        completionRate: isSuccess ? 1 : 0,
                    },
                    interventionCount,
                };
                this.feedbackStore.append(report);

                this.syncToBayesian(node.executorId, (node.action ?? 'unknown').toLowerCase(), isSuccess, interventionCount > 0);
            }
        }

        const totalDur = earliest < Infinity ? (latest - earliest) / 1000 : 0;

        const planFeedback: BTPlanFeedback = {
            treeId: tree.id,
            treeName: tree.name || tree.id,
            timestamp: Date.now(),
            totalNodes: actionNodes.length,
            completedNodes: completedCount,
            failedNodes: failedCount,
            overallSuccess: failedCount === 0 && completedCount === actionNodes.length,
            totalDurationSec: Math.round(totalDur),
            nodeFeedbacks,
        };

        if (this.capabilityAdjuster) {
            this.adjustCapabilities(nodeFeedbacks);
        }

        return planFeedback;
    }

    /**
     * Collect feedback for a single action node completion.
     */
    collectActionFeedback(tree: any, nodeId: string, entityId: string): BTNodeFeedback | null {
        const node = tree.nodes?.[nodeId];
        if (!node) return null;

        const estimatedDur = node.estimatedDurationSec ?? 60;
        const actualDur = Math.max(1, (Date.now() - (node.startedAt ?? Date.now() - estimatedDur * 1000)) / 1000);
        const waypoints = node.params?.waypoints ?? [];
        const isSuccess = node.status === 'success';

        const interventionCount = node.interventionCount ?? 0;

        const feedback: BTNodeFeedback = {
            nodeId: node.id,
            nodeName: node.name || node.id,
            nodeType: node.type,
            executorId: entityId,
            action: node.action,
            status: isSuccess ? 'success' : (node.status ?? 'running'),
            plannedDurationSec: estimatedDur,
            actualDurationSec: Math.round(actualDur),
            timeEfficiency: estimatedDur / Math.max(1, actualDur),
            failureReason: node.failureReason,
            waypointsPlanned: waypoints.length,
            waypointsReached: isSuccess ? waypoints.length : 0,
            completionRate: isSuccess ? 1 : 0,
            interventionCount,
        };

        const report: TaskFeedbackReport = {
            taskContextId: `bt_${tree.id}_${nodeId}`,
            entityId,
            capabilityId: (node.action ?? 'unknown').toLowerCase(),
            timestamp: Date.now(),
            auto: {
                outcome: isSuccess ? 'success' : 'failed',
                plannedDurationSec: estimatedDur,
                actualDurationSec: Math.round(actualDur),
                timeEfficiency: feedback.timeEfficiency,
                waypointsPlanned: waypoints.length,
                waypointsReached: isSuccess ? waypoints.length : 0,
                completionRate: isSuccess ? 1 : 0,
            },
            interventionCount,
        };
        this.feedbackStore.append(report);

        this.syncToBayesian(entityId, (node.action ?? 'unknown').toLowerCase(), isSuccess, interventionCount > 0);

        return feedback;
    }

    /**
     * Formats recent performance history for LLM prompt injection.
     * Returns a markdown-formatted summary suitable for the `{{performance_history}}` placeholder.
     */
    formatPerformanceHistoryForPrompt(maxRecords = 15): string {
        const recent = this.feedbackStore.getAll?.() ?? [];
        if (recent.length === 0) return '';

        const btRecords = recent.filter((r: TaskFeedbackReport) =>
            r.taskContextId?.startsWith('bt_')
        ).slice(-maxRecords);

        if (btRecords.length === 0) return '';

        const lines = btRecords.map((r: TaskFeedbackReport) => {
            const outcome = r.auto?.outcome ?? 'unknown';
            const dur = r.auto?.actualDurationSec ?? '?';
            const eff = r.auto?.timeEfficiency != null
                ? `(效率: ${(r.auto.timeEfficiency * 100).toFixed(0)}%)`
                : '';
            const reason = '';
            return `- ${r.capabilityId}(${r.entityId}): ${outcome}, 耗时 ${dur}s ${eff}${reason}`;
        });

        const successCount = btRecords.filter(r => r.auto?.outcome === 'success').length;
        const failCount = btRecords.filter(r => r.auto?.outcome === 'failed').length;

        let summary = `## 历史执行绩效 (最近 ${btRecords.length} 条)\n`;
        summary += `成功: ${successCount}, 失败: ${failCount}\n\n`;
        summary += lines.join('\n');

        if (failCount > 0) {
            summary += '\n\n### 建议\n';
            summary += '请根据上述失败记录调整行为树策略，例如：\n';
            summary += '- 对经常失败的动作增加重试或备选方案\n';
            summary += '- 对超时的动作增加 Timeout decorator\n';
            summary += '- 调整任务分配以利用更可靠的执行者\n';
        }

        return summary;
    }

    private syncToBayesian(entityId: string, capId: string, success: boolean, hadIntervention: boolean): void {
        const bayesian: BayesianCompetence | undefined =
            (this.capabilityAdjuster as any)?.getBayesianCompetence?.();
        if (bayesian) {
            bayesian.recordOutcome(entityId, capId, success, hadIntervention);
        }
    }

    private adjustCapabilities(feedbacks: BTNodeFeedback[]): void {
        if (!this.capabilityAdjuster) return;

        const entityMap = new Map<string, BTNodeFeedback[]>();
        for (const fb of feedbacks) {
            if (!fb.executorId) continue;
            const list = entityMap.get(fb.executorId) ?? [];
            list.push(fb);
            entityMap.set(fb.executorId, list);
        }

        for (const [entityId, fbs] of entityMap) {
            const capReports = fbs.map(fb => ({
                capabilityId: fb.action ?? 'unknown',
                reliability: fb.status === 'success' ? 1.0 : 0.0,
                avgDuration: fb.actualDurationSec,
            }));

            try {
                for (const report of capReports) {
                    (this.capabilityAdjuster as any).recordOutcome?.(
                        entityId,
                        report.capabilityId,
                        report.reliability > 0.5
                    );
                }
            } catch (err) {
                console.warn(`[BTFeedbackCollector] adjustCapabilities error for ${entityId}:`, err);
            }
        }
    }
}
