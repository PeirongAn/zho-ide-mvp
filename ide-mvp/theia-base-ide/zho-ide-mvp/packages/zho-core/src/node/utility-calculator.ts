/**
 * UtilityCalculator — 多准则决策（MCDM）效用函数
 *
 * U(T, A) = w1 * P(success) - w2 * Cost - w3 * Risk - w4 * InterventionRate
 *
 * 其中：
 *  - P(success) = Beta 分布期望 E[p]          （贝叶斯成功率）
 *  - Cost       = 归一化执行成本                （时间、认知负载、电量等）
 *  - Risk       = f(Variance, confidence)       （不确定性风险）
 *  - IntervRate = 人工干预率                     （即使成功也需要人介入的比例）
 *
 * 权重可调，默认: w1=0.4, w2=0.2, w3=0.25, w4=0.15
 */

import type { BayesianEstimate, BayesianCompetenceProfile } from './bayesian-competence';

export interface UtilityWeights {
    successWeight: number;
    costWeight: number;
    riskWeight: number;
    interventionWeight: number;
}

export interface CostFactors {
    timeCostNormalized: number;
    energyCostNormalized: number;
    cognitiveLoadNormalized: number;
}

export interface UtilityScore {
    entityId: string;
    taskType: string;
    utility: number;
    components: {
        successTerm: number;
        costTerm: number;
        riskTerm: number;
        interventionTerm: number;
    };
    recommendation: 'preferred' | 'acceptable' | 'risky' | 'avoid';
    explanation: string;
}

export interface AllocationRecommendation {
    taskType: string;
    ranked: UtilityScore[];
    bestEntityId: string;
    bestUtility: number;
    secondBestEntityId?: string;
    margin: number;
}

const DEFAULT_WEIGHTS: UtilityWeights = {
    successWeight: 0.40,
    costWeight: 0.20,
    riskWeight: 0.25,
    interventionWeight: 0.15,
};

export class UtilityCalculator {

    private weights: UtilityWeights;

    constructor(weights?: Partial<UtilityWeights>) {
        this.weights = { ...DEFAULT_WEIGHTS, ...weights };
        this.normalizeWeights();
    }

    private normalizeWeights(): void {
        const sum = this.weights.successWeight
            + this.weights.costWeight
            + this.weights.riskWeight
            + this.weights.interventionWeight;
        if (sum > 0 && Math.abs(sum - 1.0) > 0.001) {
            this.weights.successWeight /= sum;
            this.weights.costWeight /= sum;
            this.weights.riskWeight /= sum;
            this.weights.interventionWeight /= sum;
        }
    }

    setWeights(weights: Partial<UtilityWeights>): void {
        Object.assign(this.weights, weights);
        this.normalizeWeights();
    }

    getWeights(): UtilityWeights {
        return { ...this.weights };
    }

    /**
     * 计算单个实体在特定任务上的效用值
     */
    computeUtility(
        entityId: string,
        taskType: string,
        bayesian: BayesianEstimate,
        cost: CostFactors,
        interventionRate: number,
    ): UtilityScore {
        const successTerm = bayesian.expectation;

        const costTerm = (cost.timeCostNormalized * 0.4
            + cost.energyCostNormalized * 0.3
            + cost.cognitiveLoadNormalized * 0.3);

        const riskTerm = this.computeRiskFromVariance(bayesian.variance, bayesian.confidence);

        const interventionTerm = interventionRate;

        const utility =
            this.weights.successWeight * successTerm
            - this.weights.costWeight * costTerm
            - this.weights.riskWeight * riskTerm
            - this.weights.interventionWeight * interventionTerm;

        const recommendation = this.categorize(utility, bayesian.confidence);
        const explanation = this.explain(entityId, taskType, utility, bayesian, cost, interventionRate, recommendation);

        return {
            entityId,
            taskType,
            utility: Math.round(utility * 10000) / 10000,
            components: {
                successTerm: Math.round(successTerm * 10000) / 10000,
                costTerm: Math.round(costTerm * 10000) / 10000,
                riskTerm: Math.round(riskTerm * 10000) / 10000,
                interventionTerm: Math.round(interventionTerm * 10000) / 10000,
            },
            recommendation,
            explanation,
        };
    }

    /**
     * 从 BayesianCompetenceProfile + CostFactors 便捷计算
     */
    computeFromProfile(profile: BayesianCompetenceProfile, cost: CostFactors): UtilityScore {
        return this.computeUtility(
            profile.entityId,
            profile.taskType,
            profile.estimate,
            cost,
            profile.interventionRate,
        );
    }

    /**
     * 对多个候选实体排序，返回分配建议
     */
    rank(
        taskType: string,
        candidates: Array<{
            profile: BayesianCompetenceProfile;
            cost: CostFactors;
        }>,
    ): AllocationRecommendation {
        const scores = candidates
            .map(c => this.computeFromProfile(c.profile, c.cost))
            .sort((a, b) => b.utility - a.utility);

        const best = scores[0];
        const second = scores[1];

        return {
            taskType,
            ranked: scores,
            bestEntityId: best?.entityId ?? 'none',
            bestUtility: best?.utility ?? 0,
            secondBestEntityId: second?.entityId,
            margin: best && second ? best.utility - second.utility : 0,
        };
    }

    /**
     * 格式化效用分数供 LLM prompt 注入
     */
    formatForPrompt(score: UtilityScore): string {
        const c = score.components;
        return [
            `${score.entityId}/${score.taskType}:`,
            `U=${score.utility.toFixed(3)}`,
            `[成功=${c.successTerm.toFixed(2)},`,
            `成本=${c.costTerm.toFixed(2)},`,
            `风险=${c.riskTerm.toFixed(2)},`,
            `干预=${c.interventionTerm.toFixed(2)}]`,
            `→ ${score.recommendation}`,
        ].join(' ');
    }

    private computeRiskFromVariance(variance: number, confidence: number): number {
        const varianceRisk = Math.min(1, variance / 0.25);
        const confidencePenalty = Math.max(0, 1 - confidence);
        return varianceRisk * 0.6 + confidencePenalty * 0.4;
    }

    private categorize(utility: number, confidence: number): 'preferred' | 'acceptable' | 'risky' | 'avoid' {
        if (confidence < 0.2) return 'risky';
        if (utility >= 0.25) return 'preferred';
        if (utility >= 0.10) return 'acceptable';
        if (utility >= -0.05) return 'risky';
        return 'avoid';
    }

    private explain(
        entityId: string,
        taskType: string,
        utility: number,
        bayesian: BayesianEstimate,
        cost: CostFactors,
        interventionRate: number,
        rec: string,
    ): string {
        const parts: string[] = [];

        if (bayesian.sampleCount === 0) {
            parts.push('无历史数据(先验估计)');
        } else if (bayesian.sampleCount < 5) {
            parts.push(`样本量少(n=${bayesian.sampleCount}), 置信度有限`);
        }

        if (bayesian.expectation < 0.5) {
            parts.push(`成功率偏低(${(bayesian.expectation * 100).toFixed(0)}%)`);
        }

        if (interventionRate > 0.3) {
            parts.push(`干预率高(${(interventionRate * 100).toFixed(0)}%), 建议人工审批`);
        }

        if (cost.cognitiveLoadNormalized > 0.7) {
            parts.push('人工认知负荷高');
        }

        if (cost.energyCostNormalized > 0.8) {
            parts.push('能源消耗大, 关注续航');
        }

        if (parts.length === 0) {
            parts.push(`${entityId}执行${taskType}效用正常`);
        }

        return parts.join('; ');
    }
}
