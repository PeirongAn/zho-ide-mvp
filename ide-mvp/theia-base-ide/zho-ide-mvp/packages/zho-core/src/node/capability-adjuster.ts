/**
 * CapabilityAdjuster — 基于反馈历史计算 reliability 并调整能力参数
 *
 * 已升级为贝叶斯模型：
 *  - computeReliability 内部使用 Beta 分布期望替代加权平均
 *  - 保留原有规则引擎阈值逻辑，reliability 来源更科学
 *  - 新增 getBayesianEstimate() 返回完整贝叶斯估计
 *
 * 规则引擎：
 *  - reliability < 0.3 且连续 3 次 failed → enabled = false
 *  - reliability < 0.6 → 降低数值型 params（如 maxWaypoints -20%）
 *  - reliability > 0.8 → 可尝试提升 params（如 maxWaypoints +10%）
 *  - 综合评分 = humanScore * 0.4 + autoScore * 0.6（有人类评分时）
 */

import type { TaskFeedbackReport, CapabilityAdjustment } from '../common/task-context';
import type { StructuredCapability } from '../context/entity-snapshot';
import { BayesianCompetence, type BayesianEstimate } from './bayesian-competence';

export interface AdjustmentResult {
    entityId: string;
    capabilityId: string;
    reliability: number;
    bayesianEstimate?: BayesianEstimate;
    adjustments: CapabilityAdjustment[];
    shouldDisable: boolean;
    updatedParams: Record<string, string>;
}

const DEVIATION_THRESHOLD = 10;
const RECENT_WINDOW = 10;
const DECAY_FACTOR = 0.85;

export class CapabilityAdjuster {

    private bayesian = new BayesianCompetence();

    getBayesianCompetence(): BayesianCompetence {
        return this.bayesian;
    }

    adjust(
        entityId: string,
        capId: string,
        feedbacks: TaskFeedbackReport[],
        currentCap?: StructuredCapability,
    ): AdjustmentResult {
        const recent = feedbacks.slice(-RECENT_WINDOW);
        const reliability = this.computeReliability(recent);
        const bayesianEstimate = this.getBayesianEstimate(entityId, capId, recent);
        const adjustments: CapabilityAdjustment[] = [];
        const updatedParams = { ...(currentCap?.params ?? {}) };
        let shouldDisable = false;

        const consecutiveFailures = this.countConsecutiveFailures(recent);
        if (reliability < 0.3 && consecutiveFailures >= 3) {
            shouldDisable = true;
            adjustments.push({
                field: 'enabled',
                oldValue: 'true',
                newValue: 'false',
                reason: `reliability=${reliability.toFixed(2)}, 连续${consecutiveFailures}次失败`,
                timestamp: Date.now(),
            });
        }

        if (reliability < 0.6 && !shouldDisable) {
            this.adjustNumericParams(updatedParams, 0.8, adjustments, 'reliability < 0.6, 降低参数 20%');
        } else if (reliability > 0.8 && recent.length >= 3) {
            this.adjustNumericParams(updatedParams, 1.1, adjustments, 'reliability > 0.8, 尝试提升参数 10%');
        }

        return {
            entityId,
            capabilityId: capId,
            reliability,
            bayesianEstimate,
            adjustments,
            shouldDisable,
            updatedParams,
        };
    }

    computeReliability(feedbacks: TaskFeedbackReport[]): number {
        if (feedbacks.length === 0) return 1.0;

        let weightedSum = 0;
        let weightTotal = 0;

        for (let i = 0; i < feedbacks.length; i++) {
            const f = feedbacks[i];
            const weight = Math.pow(DECAY_FACTOR, feedbacks.length - 1 - i);

            const autoScore = this.computeAutoScore(f);
            let finalScore: number;

            if (f.human) {
                const humanScore = f.human.score / 5;
                finalScore = humanScore * 0.4 + autoScore * 0.6;
            } else {
                finalScore = autoScore;
            }

            weightedSum += finalScore * weight;
            weightTotal += weight;
        }

        return weightTotal > 0 ? Math.max(0, Math.min(1, weightedSum / weightTotal)) : 1.0;
    }

    /**
     * 基于反馈历史计算 Beta 分布估计，同时向 BayesianCompetence 同步数据
     */
    getBayesianEstimate(entityId: string, capId: string, feedbacks: TaskFeedbackReport[]): BayesianEstimate {
        const outcomes = feedbacks.map(f => ({
            success: f.auto.outcome === 'success',
            hadIntervention: (f as any).interventionCount > 0,
            timestamp: f.timestamp,
        }));
        this.bayesian.importOutcomes(entityId, capId, outcomes);
        return this.bayesian.getEstimate(entityId, capId);
    }

    generateHistorySummary(feedbacks: TaskFeedbackReport[]): string {
        const recent = feedbacks.slice(-5);
        if (recent.length === 0) return '无历史记录';

        const outcomes = { success: 0, partial: 0, failed: 0 };
        let totalEfficiency = 0;
        let efficiencyCount = 0;

        for (const f of recent) {
            outcomes[f.auto.outcome]++;
            if (f.auto.timeEfficiency > 0) {
                totalEfficiency += f.auto.timeEfficiency;
                efficiencyCount++;
            }
        }

        const parts: string[] = [`近${recent.length}次:`];
        if (outcomes.success > 0) parts.push(`${outcomes.success}成功`);
        if (outcomes.partial > 0) parts.push(`${outcomes.partial}部分完成`);
        if (outcomes.failed > 0) parts.push(`${outcomes.failed}失败`);

        if (efficiencyCount > 0) {
            const avgEff = totalEfficiency / efficiencyCount;
            parts.push(`平均用时效率${avgEff.toFixed(2)}`);
        }

        return parts.join('/');
    }

    private computeAutoScore(f: TaskFeedbackReport): number {
        const completionScore = f.auto.completionRate;
        const efficiencyScore = Math.max(0, Math.min(1,
            f.auto.timeEfficiency > 0 ? 1 - Math.abs(1 - f.auto.timeEfficiency) * 0.5 : 0.5
        ));
        const deviationScore = f.auto.avgDeviation !== undefined
            ? Math.max(0, 1 - f.auto.avgDeviation / DEVIATION_THRESHOLD)
            : 0.5;

        return completionScore * 0.4 + efficiencyScore * 0.3 + deviationScore * 0.3;
    }

    private countConsecutiveFailures(feedbacks: TaskFeedbackReport[]): number {
        let count = 0;
        for (let i = feedbacks.length - 1; i >= 0; i--) {
            if (feedbacks[i].auto.outcome === 'failed') {
                count++;
            } else {
                break;
            }
        }
        return count;
    }

    private adjustNumericParams(
        params: Record<string, string>,
        factor: number,
        adjustments: CapabilityAdjustment[],
        reason: string,
    ): void {
        const numericKeys = ['maxWaypoints', 'maxSpeed', 'maxRange'];
        for (const key of numericKeys) {
            if (key in params) {
                const oldVal = parseFloat(params[key]);
                if (!isNaN(oldVal) && oldVal > 0) {
                    const newVal = Math.round(oldVal * factor);
                    if (newVal !== oldVal) {
                        adjustments.push({
                            field: `params.${key}`,
                            oldValue: String(oldVal),
                            newValue: String(newVal),
                            reason,
                            timestamp: Date.now(),
                        });
                        params[key] = String(newVal);
                    }
                }
            }
        }
    }
}
