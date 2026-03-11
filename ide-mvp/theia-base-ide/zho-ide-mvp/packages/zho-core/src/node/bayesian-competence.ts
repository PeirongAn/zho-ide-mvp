/**
 * BayesianCompetence — 基于 Beta 分布建模实体对特定任务类型的可靠性
 *
 * Beta(α, β) 分布：
 *  - α = 成功次数 + 先验成功 (prior_alpha)
 *  - β = 失败次数 + 先验失败 (prior_beta)
 *  - E[p] = α / (α + β)              期望成功率
 *  - Var[p] = αβ / ((α+β)²(α+β+1))   方差（不确定性）
 *  - confidence = 1 - Var / maxVar     置信度（样本越多越高）
 *
 * 非信息先验 Beta(1,1) = 均匀分布，表示"完全不确定"
 * 弱先验 Beta(2,1) 表示"倾向于成功但没有强证据"
 */

export interface BayesianEstimate {
    alpha: number;
    beta: number;
    expectation: number;
    variance: number;
    confidence: number;
    sampleCount: number;
    successRate: number;
    failureRate: number;
}

export interface BayesianCompetenceProfile {
    entityId: string;
    taskType: string;
    estimate: BayesianEstimate;
    interventionRate: number;
    suggestHumanGate: boolean;
    riskLevel: 'low' | 'medium' | 'high' | 'critical';
}

export interface OutcomeRecord {
    success: boolean;
    hadIntervention: boolean;
    timestamp: number;
}

const DEFAULT_PRIOR_ALPHA = 2;
const DEFAULT_PRIOR_BETA = 1;
const MAX_VARIANCE = 0.25;
const HUMAN_GATE_THRESHOLD = 0.6;
const HIGH_RISK_THRESHOLD = 0.4;
const CRITICAL_RISK_THRESHOLD = 0.25;
const INTERVENTION_PENALTY_THRESHOLD = 0.3;

export class BayesianCompetence {

    private outcomeStore = new Map<string, OutcomeRecord[]>();
    private priorAlpha: number;
    private priorBeta: number;

    constructor(priorAlpha = DEFAULT_PRIOR_ALPHA, priorBeta = DEFAULT_PRIOR_BETA) {
        this.priorAlpha = priorAlpha;
        this.priorBeta = priorBeta;
    }

    private key(entityId: string, taskType: string): string {
        return `${entityId}::${taskType}`;
    }

    recordOutcome(entityId: string, taskType: string, success: boolean, hadIntervention = false): void {
        const k = this.key(entityId, taskType);
        const records = this.outcomeStore.get(k) ?? [];
        records.push({ success, hadIntervention, timestamp: Date.now() });
        this.outcomeStore.set(k, records);
    }

    importOutcomes(entityId: string, taskType: string, outcomes: OutcomeRecord[]): void {
        const k = this.key(entityId, taskType);
        this.outcomeStore.set(k, [...outcomes]);
    }

    getEstimate(entityId: string, taskType: string): BayesianEstimate {
        const k = this.key(entityId, taskType);
        const records = this.outcomeStore.get(k) ?? [];

        const successes = records.filter(r => r.success).length;
        const failures = records.length - successes;

        const alpha = this.priorAlpha + successes;
        const beta = this.priorBeta + failures;
        const sum = alpha + beta;

        const expectation = alpha / sum;
        const variance = (alpha * beta) / (sum * sum * (sum + 1));
        const confidence = Math.max(0, Math.min(1, 1 - variance / MAX_VARIANCE));

        return {
            alpha,
            beta,
            expectation,
            variance,
            confidence,
            sampleCount: records.length,
            successRate: records.length > 0 ? successes / records.length : 1.0,
            failureRate: records.length > 0 ? failures / records.length : 0,
        };
    }

    getInterventionRate(entityId: string, taskType: string): number {
        const k = this.key(entityId, taskType);
        const records = this.outcomeStore.get(k) ?? [];
        if (records.length === 0) return 0;
        return records.filter(r => r.hadIntervention).length / records.length;
    }

    getProfile(entityId: string, taskType: string): BayesianCompetenceProfile {
        const estimate = this.getEstimate(entityId, taskType);
        const interventionRate = this.getInterventionRate(entityId, taskType);

        const effectiveReliability = estimate.expectation * (1 - interventionRate * 0.3);
        const suggestHumanGate =
            effectiveReliability < HUMAN_GATE_THRESHOLD ||
            estimate.confidence < 0.3 ||
            interventionRate > INTERVENTION_PENALTY_THRESHOLD;

        let riskLevel: 'low' | 'medium' | 'high' | 'critical';
        if (effectiveReliability >= 0.8) {
            riskLevel = 'low';
        } else if (effectiveReliability >= HIGH_RISK_THRESHOLD) {
            riskLevel = 'medium';
        } else if (effectiveReliability >= CRITICAL_RISK_THRESHOLD) {
            riskLevel = 'high';
        } else {
            riskLevel = 'critical';
        }

        return {
            entityId,
            taskType,
            estimate,
            interventionRate,
            suggestHumanGate,
            riskLevel,
        };
    }

    /**
     * 将贝叶斯估计格式化为 LLM 可理解的文本摘要
     */
    formatForPrompt(entityId: string, taskType: string): string {
        const profile = this.getProfile(entityId, taskType);
        const e = profile.estimate;
        const parts = [
            `Beta(${e.alpha.toFixed(1)},${e.beta.toFixed(1)})`,
            `E=${(e.expectation * 100).toFixed(1)}%`,
            `σ²=${e.variance.toFixed(4)}`,
            `conf=${(e.confidence * 100).toFixed(0)}%`,
            `n=${e.sampleCount}`,
        ];

        if (profile.interventionRate > 0) {
            parts.push(`interv=${(profile.interventionRate * 100).toFixed(0)}%`);
        }

        parts.push(`risk=${profile.riskLevel}`);

        if (profile.suggestHumanGate) {
            parts.push('⚠建议人工审批');
        }

        return parts.join(', ');
    }
}
