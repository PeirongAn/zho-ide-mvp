/**
 * Plan Service 后端实现
 *
 * 桥接 Theia RPC 和 PlanModeOrchestrator
 */

import { injectable, inject, optional } from '@theia/core/shared/inversify';
import { ILogger } from '@theia/core/lib/common';
import { PlanService, PlanServiceClient, PlanServiceResult } from '../common/plan-service';
import { DecisionType, ProposedPlan, MissionGoal } from '../common/plan-protocol';
import { IntentResolver } from './intent-resolver';
import { PlanSynthesizer } from './planner/plan-synthesizer';

@injectable()
export class PlanServiceImpl implements PlanService {

    protected client: PlanServiceClient | undefined;

    @inject(ILogger)
    protected readonly logger!: ILogger;

    @inject(IntentResolver)
    protected readonly intentResolver!: IntentResolver;

    @inject(PlanSynthesizer)
    protected readonly planSynthesizer!: PlanSynthesizer;

    // 当前状态
    protected state: string = 'IDLE';
    protected currentGoal: MissionGoal | null = null;
    protected currentPlan: ProposedPlan | null = null;

    setClient(client: PlanServiceClient | undefined): void {
        this.client = client;
    }

    dispose(): void {
        // cleanup
    }

    async processInput(input: string): Promise<PlanServiceResult> {
        try {
            return this.processViaLocalPipeline(input);
        } catch (error) {
            const message = `处理失败: ${error}`;
            this.setState('FAILED', message);
            return { success: false, message };
        }
    }

    /**
     * 本地管线处理（IntentResolver → PlanSynthesizer）
     */
    protected async processViaLocalPipeline(input: string): Promise<PlanServiceResult> {
        this.setState('PARSING_INTENT', '正在解析意图...');

        const goal = await this.intentResolver.resolve(input);
        this.currentGoal = goal;

        this.logger.info(`[PlanService] Goal: ${goal.action} (type: ${goal.type}, confidence: ${goal.confidence.toFixed(2)})`);

        if (goal.type === 'IMMEDIATE') {
            return this.handleImmediate(goal);
        } else {
            return this.handlePlanning(goal);
        }
    }

    async submitDecision(
        planId: string,
        decision: DecisionType,
        reason?: string,
        modifiedParams?: Record<string, any>
    ): Promise<PlanServiceResult> {
        if (!this.currentPlan || this.currentPlan.id !== planId) {
            return { success: false, message: `计划 ${planId} 不存在或已过期` };
        }

        const decisionRecord = {
            planId,
            decision,
            operator: 'user',
            modifiedParams,
            reason,
            timestamp: Date.now(),
        };

        switch (decision) {
            case 'APPROVE': {
                this.setState('EXECUTING', '计划已批准，开始执行...');
                // 通知前端执行开始
                if (this.client) {
                    const steps = this.currentPlan.steps;
                    for (let i = 0; i < steps.length; i++) {
                        this.client.onExecutionProgress(
                            planId, i + 1, steps.length,
                            `执行步骤 ${i + 1}/${steps.length}: ${steps[i].type} → ${steps[i].targetEntity}`
                        );
                    }
                    this.client.onExecutionCompleted(planId, true, '计划执行完成');
                }
                this.setState('COMPLETED', '计划执行完成');
                return {
                    success: true,
                    message: '计划已批准并执行',
                    decision: decisionRecord,
                    executed: true,
                    type: 'PLANNING',
                };
            }

            case 'MODIFY': {
                this.setState('REPLANNING', '根据修改参数重新规划...');
                if (this.currentGoal) {
                    const modifiedGoal = {
                        ...this.currentGoal,
                        params: { ...this.currentGoal.params, ...modifiedParams },
                    };
                    const contexts = this.getDefaultContexts(modifiedGoal);
                    const newPlan = await this.planSynthesizer.synthesize(modifiedGoal, contexts);
                    this.currentPlan = newPlan;

                    if (this.client) {
                        this.client.onPlanProposed(newPlan, modifiedGoal);
                    }

                    this.setState('AWAITING_APPROVAL', '修改后的计划已生成，等待审批...');
                    return {
                        success: true,
                        message: '修改后的计划已生成',
                        plan: newPlan,
                        goal: modifiedGoal,
                        decision: decisionRecord,
                        type: 'PLANNING',
                    };
                }
                return { success: false, message: '无法修改：缺少原始目标' };
            }

            case 'REJECT': {
                this.setState('IDLE', `计划被拒绝: ${reason || '无理由'}`);
                this.currentPlan = null;
                return {
                    success: true,
                    message: `计划已拒绝: ${reason || '无理由'}`,
                    decision: decisionRecord,
                    type: 'PLANNING',
                };
            }

            default:
                return { success: false, message: `未知决策类型: ${decision}` };
        }
    }

    async getState(): Promise<string> {
        return this.state;
    }

    async getCurrentPlan(): Promise<ProposedPlan | null> {
        return this.currentPlan;
    }

    // ===== 内部方法 =====

    protected async handleImmediate(goal: MissionGoal): Promise<PlanServiceResult> {
        this.setState('EXECUTING', `即时执行: ${goal.action}`);

        // TODO: 通过 Zenoh 发送实际指令
        this.logger.info(`[PlanService] Immediate execution: ${goal.action} → ${goal.targets.map(t => t.id).join(', ')}`);

        this.setState('COMPLETED', '即时指令已发送');

        if (this.client) {
            this.client.onExecutionCompleted(`immediate-${goal.id}`, true, `即时指令已发送: ${goal.action}`);
        }

        return {
            success: true,
            message: `已执行: ${goal.action}`,
            goal,
            executed: true,
            type: 'IMMEDIATE',
        };
    }

    protected async handlePlanning(goal: MissionGoal): Promise<PlanServiceResult> {
        // Step 3a: 获取上下文
        this.setState('GATHERING_CONTEXT', '正在获取实体上下文...');
        const contexts = this.getDefaultContexts(goal);

        // Step 3b: 生成计划
        this.setState('PLANNING', '正在生成计划...');
        const plan = await this.planSynthesizer.synthesize(goal, contexts);
        this.currentPlan = plan;

        this.logger.info(`[PlanService] Plan generated: ${plan.id} (${plan.steps.length} steps, confidence: ${plan.confidence.toFixed(2)})`);

        if (plan.state === 'FAILED') {
            this.setState('FAILED', '计划生成失败：存在关键性约束违规');
            return {
                success: false,
                message: '计划生成失败：存在关键性约束违规',
                goal,
                plan,
                type: 'PLANNING',
            };
        }

        // 通知前端：计划已生成，需要审批
        this.setState('AWAITING_APPROVAL', '等待操作员审批...');
        if (this.client) {
            this.client.onPlanProposed(plan, goal);
        }

        return {
            success: true,
            message: `计划已生成，包含 ${plan.steps.length} 个步骤，等待审批`,
            goal,
            plan,
            type: 'PLANNING',
        };
    }

    protected getDefaultContexts(goal: MissionGoal) {
        return goal.targets.map(t => ({
            entityId: t.id,
            entityType: t.type,
            pose: { x: 0, y: 0, z: 0, yaw: 0 },
            battery: 0.8,
            state: 'IDLE' as const,
            capabilities: [],
            constraints: {
                maxSpeed: 10,
                maxPayload: 5,
                maxRange: 3000,
                maxClimb: 50,
            },
            sensorStatus: {},
            lastUpdated: Date.now(),
        }));
    }

    protected setState(state: string, message: string): void {
        this.state = state;
        this.logger.info(`[PlanService] ${state}: ${message}`);
        if (this.client) {
            this.client.onStateChanged(state, message, this.currentPlan?.id);
        }
    }
}
