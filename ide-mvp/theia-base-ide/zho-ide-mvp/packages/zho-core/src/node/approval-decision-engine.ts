/**
 * ApprovalDecisionEngine — 混合审批决策引擎
 *
 * 规则链（优先级从高到低）：
 *  1. PolicyRule   — 检查 ApprovalPolicy.mode（always/never 直接返回）
 *  2. GraduationRule — 已毕业（HOTL）的工作流免审批
 *  3. HistoryRule  — 相似任务历史审批成功率
 *  4. RiskRule     — 基于 contextFeatures 评估风险分
 *  5. CozeRule     — 以上规则 confidence < threshold 时调 Coze 工作流兜底
 */

import type { TaskContext, ApprovalPolicy } from '../common/task-context';
import type { AutomationTracker } from './automation-tracker';

export interface ApprovalDecision {
    needsApproval: boolean;
    confidence: number;
    reason: string;
    decidedBy: 'policy' | 'graduation' | 'history' | 'risk' | 'coze' | 'fallback';
}

interface RuleResult {
    decided: boolean;
    decision?: ApprovalDecision;
}

export interface CozeDecisionClient {
    isAvailable(): Promise<boolean>;
    runWorkflow(workflowId: string, parameters: Record<string, any>): Promise<any>;
}

export class ApprovalDecisionEngine {

    private cozeClient: CozeDecisionClient | null = null;
    private taskHistory: TaskContext[] = [];

    constructor(
        private automationTracker?: AutomationTracker,
    ) {}

    setCozeClient(client: CozeDecisionClient): void {
        this.cozeClient = client;
    }

    setTaskHistory(history: TaskContext[]): void {
        this.taskHistory = history;
    }

    async evaluate(taskContext: TaskContext, policy: ApprovalPolicy): Promise<ApprovalDecision> {
        const rules: (() => Promise<RuleResult>)[] = [
            () => this.policyRule(policy),
            () => this.graduationRule(taskContext),
            () => this.historyRule(taskContext),
            () => this.riskRule(taskContext, policy),
        ];

        for (const rule of rules) {
            const result = await rule();
            if (result.decided && result.decision) {
                if (result.decision.confidence >= 0.7) {
                    return result.decision;
                }
            }
        }

        if (policy.cozeDecisionWorkflowId && this.cozeClient) {
            const cozeResult = await this.cozeRule(taskContext, policy.cozeDecisionWorkflowId);
            if (cozeResult.decided && cozeResult.decision) {
                return cozeResult.decision;
            }
        }

        return {
            needsApproval: true,
            confidence: 0.5,
            reason: '规则链未能确定，默认需要审批',
            decidedBy: 'fallback',
        };
    }

    // ── Rule 1: Policy ──

    private async policyRule(policy: ApprovalPolicy): Promise<RuleResult> {
        if (policy.mode === 'always') {
            return {
                decided: true,
                decision: { needsApproval: true, confidence: 1.0, reason: '策略设定为始终审批', decidedBy: 'policy' },
            };
        }
        if (policy.mode === 'never') {
            return {
                decided: true,
                decision: { needsApproval: false, confidence: 1.0, reason: '策略设定为免审批', decidedBy: 'policy' },
            };
        }
        return { decided: false };
    }

    // ── Rule 2: Graduation ──

    private async graduationRule(ctx: TaskContext): Promise<RuleResult> {
        if (!this.automationTracker) return { decided: false };

        const template = ctx.templateId;
        const isGraduated = this.automationTracker.shouldAutoApprove(template);

        if (isGraduated) {
            return {
                decided: true,
                decision: {
                    needsApproval: false,
                    confidence: 0.9,
                    reason: '工作流已毕业（HOTL），自动审批',
                    decidedBy: 'graduation',
                },
            };
        }
        return { decided: false };
    }

    // ── Rule 3: History ──

    private async historyRule(ctx: TaskContext): Promise<RuleResult> {
        if (this.taskHistory.length === 0) return { decided: false };

        const similar = this.taskHistory.filter(h =>
            h.taskType === ctx.taskType &&
            h.phase === 'completed' &&
            h.decision
        );

        if (similar.length < 3) return { decided: false };

        const autoApproved = similar.filter(h => h.decision?.decidedBy === 'auto' && h.execution?.outcome === 'success');
        const successRate = autoApproved.length / similar.length;

        if (successRate >= 0.8) {
            return {
                decided: true,
                decision: {
                    needsApproval: false,
                    confidence: 0.75 + (successRate - 0.8),
                    reason: `历史 ${similar.length} 次同类任务中 ${(successRate * 100).toFixed(0)}% 自动审批成功`,
                    decidedBy: 'history',
                },
            };
        }

        return { decided: false };
    }

    // ── Rule 4: Risk ──

    private async riskRule(ctx: TaskContext, policy: ApprovalPolicy): Promise<RuleResult> {
        const threshold = policy.riskThreshold ?? 0.6;
        let riskScore = 0;
        let factors = 0;

        const distance = ctx.contextFeatures.distance as number | undefined;
        if (typeof distance === 'number') {
            factors++;
            if (distance > 500) riskScore += 0.3;
            else if (distance > 200) riskScore += 0.15;
            else riskScore += 0.05;
        }

        const entityCount = ctx.entities.length;
        if (entityCount > 1) {
            factors++;
            riskScore += 0.2 * (entityCount - 1);
        } else {
            factors++;
            riskScore += 0.05;
        }

        const isNew = !this.taskHistory.some(h => h.taskType === ctx.taskType);
        if (isNew) {
            factors++;
            riskScore += 0.25;
        } else {
            factors++;
        }

        if (factors === 0) return { decided: false };
        const normalizedRisk = riskScore / factors;

        if (normalizedRisk < threshold * 0.5) {
            return {
                decided: true,
                decision: {
                    needsApproval: false,
                    confidence: 0.7 + (1 - normalizedRisk) * 0.2,
                    reason: `风险评分 ${normalizedRisk.toFixed(2)} 低于阈值`,
                    decidedBy: 'risk',
                },
            };
        }

        if (normalizedRisk > threshold) {
            return {
                decided: true,
                decision: {
                    needsApproval: true,
                    confidence: 0.7 + normalizedRisk * 0.2,
                    reason: `风险评分 ${normalizedRisk.toFixed(2)} 高于阈值 ${threshold}`,
                    decidedBy: 'risk',
                },
            };
        }

        return { decided: false };
    }

    // ── Rule 5: Coze (fallback) ──

    private async cozeRule(ctx: TaskContext, workflowId: string): Promise<RuleResult> {
        if (!this.cozeClient) return { decided: false };

        try {
            const available = await this.cozeClient.isAvailable();
            if (!available) return { decided: false };

            const result = await this.cozeClient.runWorkflow(workflowId, {
                task_context: JSON.stringify({
                    taskType: ctx.taskType,
                    taskName: ctx.taskName,
                    entities: ctx.entities,
                    input: ctx.input,
                    contextFeatures: ctx.contextFeatures,
                    phase: ctx.phase,
                    allocation: ctx.allocation,
                }),
            });

            const output = typeof result?.data?.output === 'string'
                ? JSON.parse(result.data.output)
                : result?.data?.output;

            if (output && typeof output.approve === 'boolean') {
                return {
                    decided: true,
                    decision: {
                        needsApproval: !output.approve,
                        confidence: output.confidence ?? 0.7,
                        reason: output.reason ?? 'Coze 大模型裁决',
                        decidedBy: 'coze',
                    },
                };
            }
        } catch (err) {
            console.warn('[ApprovalEngine] Coze decision workflow failed:', err);
        }

        return { decided: false };
    }
}
