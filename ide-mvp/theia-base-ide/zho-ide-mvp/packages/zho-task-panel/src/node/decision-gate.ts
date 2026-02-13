/**
 * Decision Gate - 决策门控服务
 *
 * 管理计划的挂起/审批状态，实现人机指挥权交接
 */

import { injectable } from '@theia/core/shared/inversify';
import { Emitter, Event } from '@theia/core/lib/common';

// 使用本地定义避免跨包依赖问题
export type PlanState =
    | 'PROPOSED'
    | 'PENDING_APPROVAL'
    | 'APPROVED'
    | 'REJECTED'
    | 'MODIFIED'
    | 'EXECUTING'
    | 'COMPLETED'
    | 'FAILED';

export type DecisionType = 'APPROVE' | 'MODIFY' | 'REJECT';

export interface ProposedPlanSummary {
    id: string;
    missionGoalId: string;
    confidence: number;
    stepCount: number;
    estimatedDuration: number;
    estimatedEnergyCost: number;
    state: PlanState;
    criticalIssues: number;
    warnings: number;
    createdAt: number;
}

export interface PlanDecision {
    planId: string;
    decision: DecisionType;
    operator: string;
    modifiedParams?: Record<string, any>;
    reason?: string;
    timestamp: number;
}

/**
 * 决策事件
 */
export interface DecisionGateEvent {
    type: 'plan_submitted' | 'plan_decided' | 'plan_expired';
    planId: string;
    decision?: PlanDecision;
}

@injectable()
export class DecisionGate {

    /** 待审批计划 */
    protected pendingPlans: Map<string, any> = new Map();
    /** 决策历史 */
    protected decisionHistory: PlanDecision[] = [];
    /** 计划超时时间 (ms) */
    protected approvalTimeout: number = 300000; // 5 分钟

    protected cleanupTimer?: NodeJS.Timeout;

    // 事件
    protected readonly onDecisionEventEmitter = new Emitter<DecisionGateEvent>();
    readonly onDecisionEvent: Event<DecisionGateEvent> = this.onDecisionEventEmitter.event;

    // 决策回调 (Coze Workflow Resume)
    protected decisionCallbacks: Map<string, (decision: PlanDecision) => void> = new Map();

    constructor() {
        // 定期检查过期计划
        this.cleanupTimer = setInterval(() => this.checkExpired(), 30000);
    }

    /**
     * 提交计划等待审批
     *
     * @returns Promise 会在操作员做出决策后 resolve
     */
    submitForApproval(plan: any): Promise<PlanDecision> {
        plan.state = 'PENDING_APPROVAL';
        this.pendingPlans.set(plan.id, plan);

        console.log(`[DecisionGate] Plan ${plan.id} submitted for approval (confidence: ${plan.confidence?.toFixed(2)})`);

        this.onDecisionEventEmitter.fire({
            type: 'plan_submitted',
            planId: plan.id,
        });

        // 返回 Promise，在操作员决策后 resolve
        return new Promise<PlanDecision>((resolve) => {
            this.decisionCallbacks.set(plan.id, resolve);
        });
    }

    /**
     * 处理操作员决策
     */
    handleDecision(decision: PlanDecision): void {
        const plan = this.pendingPlans.get(decision.planId);
        if (!plan) {
            console.warn(`[DecisionGate] Plan ${decision.planId} not found in pending queue`);
            return;
        }

        // 更新计划状态
        switch (decision.decision) {
            case 'APPROVE':
                plan.state = 'APPROVED';
                break;
            case 'MODIFY':
                plan.state = 'MODIFIED';
                break;
            case 'REJECT':
                plan.state = 'REJECTED';
                break;
        }

        // 记录决策历史
        this.decisionHistory.push(decision);

        // 从待审批队列移除
        this.pendingPlans.delete(decision.planId);

        console.log(`[DecisionGate] Plan ${decision.planId} ${decision.decision} by ${decision.operator}`);

        // 触发事件
        this.onDecisionEventEmitter.fire({
            type: 'plan_decided',
            planId: decision.planId,
            decision,
        });

        // 回调（恢复 Coze Workflow）
        const callback = this.decisionCallbacks.get(decision.planId);
        if (callback) {
            callback(decision);
            this.decisionCallbacks.delete(decision.planId);
        }
    }

    /**
     * 获取所有待审批计划
     */
    getPendingPlans(): ProposedPlanSummary[] {
        return Array.from(this.pendingPlans.values()).map(plan => this.summarize(plan));
    }

    /**
     * 获取指定计划详情
     */
    getPlanDetail(planId: string): any | undefined {
        return this.pendingPlans.get(planId);
    }

    /**
     * 获取决策历史
     */
    getDecisionHistory(limit: number = 50): PlanDecision[] {
        return this.decisionHistory.slice(-limit);
    }

    /**
     * 获取待审批数量
     */
    getPendingCount(): number {
        return this.pendingPlans.size;
    }

    /**
     * 计划摘要
     */
    protected summarize(plan: any): ProposedPlanSummary {
        const constraints = plan.constraints || [];
        return {
            id: plan.id,
            missionGoalId: plan.missionGoalId,
            confidence: plan.confidence || 0,
            stepCount: plan.steps?.length || 0,
            estimatedDuration: plan.estimatedDuration || 0,
            estimatedEnergyCost: plan.estimatedEnergyCost || 0,
            state: plan.state || 'PROPOSED',
            criticalIssues: constraints.filter((c: any) => !c.passed && c.severity === 'CRITICAL').length,
            warnings: constraints.filter((c: any) => c.severity === 'WARNING').length,
            createdAt: plan.createdAt || Date.now(),
        };
    }

    /**
     * 检查过期计划
     */
    protected checkExpired(): void {
        const now = Date.now();
        for (const [planId, plan] of this.pendingPlans) {
            if (now - (plan.createdAt || 0) > this.approvalTimeout) {
                console.warn(`[DecisionGate] Plan ${planId} expired`);
                this.pendingPlans.delete(planId);

                this.onDecisionEventEmitter.fire({
                    type: 'plan_expired',
                    planId,
                });

                // 自动拒绝过期计划
                const callback = this.decisionCallbacks.get(planId);
                if (callback) {
                    callback({
                        planId,
                        decision: 'REJECT',
                        operator: 'system',
                        reason: 'Approval timeout',
                        timestamp: now,
                    });
                    this.decisionCallbacks.delete(planId);
                }
            }
        }
    }

    dispose(): void {
        if (this.cleanupTimer) {
            clearInterval(this.cleanupTimer);
        }
        this.onDecisionEventEmitter.dispose();
    }
}
