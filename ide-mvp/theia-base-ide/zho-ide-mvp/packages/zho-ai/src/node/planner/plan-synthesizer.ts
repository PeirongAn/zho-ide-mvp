/**
 * Plan Synthesizer - 计划合成
 *
 * 汇合 TaskDecomposer、ConstraintSolver、ShadowProposer 的输出，
 * 打包为标准 ProposedPlan
 */

import { injectable, inject } from '@theia/core/shared/inversify';
import { TaskDecomposer } from './task-decomposer';
import { ConstraintSolver } from './constraint-solver';
import { ShadowProposer } from './shadow-proposer';
import {
    MissionGoal,
    EntityContext,
    ProposedPlan,
    ConstraintCheck,
} from '../../common/plan-protocol';

@injectable()
export class PlanSynthesizer {

    protected planCounter: number = 0;

    @inject(TaskDecomposer)
    protected taskDecomposer!: TaskDecomposer;

    @inject(ConstraintSolver)
    protected constraintSolver!: ConstraintSolver;

    @inject(ShadowProposer)
    protected shadowProposer!: ShadowProposer;

    /**
     * 从 MissionGoal + EntityContext 合成 ProposedPlan
     */
    async synthesize(
        goal: MissionGoal,
        contexts: EntityContext[]
    ): Promise<ProposedPlan> {
        const planId = this.generatePlanId();

        console.log(`[PlanSynthesizer] Synthesizing plan ${planId} for goal ${goal.id}`);

        // Step 1: 任务分解
        const steps = await this.taskDecomposer.decompose(goal, contexts);
        console.log(`[PlanSynthesizer] Decomposed into ${steps.length} steps`);

        // Step 2: 约束校验
        const constraints = this.constraintSolver.solve(steps, contexts);
        console.log(`[PlanSynthesizer] Constraint checks: ${constraints.length}`);

        // Step 3: 影子推演
        const shadowSimResult = await this.shadowProposer.propose(planId, steps);
        console.log(`[PlanSynthesizer] Shadow sim passed: ${shadowSimResult.passed}`);

        // Step 4: 计算综合指标
        const estimatedDuration = steps.reduce((sum, s) => sum + s.expectedDuration, 0);
        const estimatedEnergyCost = this.estimateEnergyCost(steps, contexts);
        const confidence = this.calculateConfidence(goal, constraints, shadowSimResult.passed);

        // Step 5: 打包为 ProposedPlan
        const plan: ProposedPlan = {
            id: planId,
            missionGoalId: goal.id,
            confidence,
            steps,
            constraints,
            shadowSimResult,
            estimatedDuration,
            estimatedEnergyCost,
            state: this.hasCriticalFailure(constraints) ? 'FAILED' : 'PROPOSED',
            createdAt: Date.now(),
        };

        console.log(`[PlanSynthesizer] Plan ${planId} synthesized: confidence=${confidence.toFixed(2)}, state=${plan.state}`);
        return plan;
    }

    /**
     * 重新合成（Modify 场景）
     */
    async resynthesize(
        _originalPlan: ProposedPlan,
        goal: MissionGoal,
        contexts: EntityContext[],
        modifiedParams: Record<string, any>
    ): Promise<ProposedPlan> {
        // 将修改参数合并到 goal
        const modifiedGoal: MissionGoal = {
            ...goal,
            params: { ...goal.params, ...modifiedParams },
        };

        const newPlan = await this.synthesize(modifiedGoal, contexts);
        return {
            ...newPlan,
            state: 'MODIFIED',
            modifiedAt: Date.now(),
        };
    }

    /**
     * 估算能耗
     */
    protected estimateEnergyCost(
        steps: import('../../common/plan-protocol').AtomicAction[],
        _contexts: EntityContext[]
    ): number {
        // 简化的能耗模型: MOVE 动作消耗最多
        let totalCost = 0;
        for (const step of steps) {
            switch (step.type) {
                case 'MOVE':
                    totalCost += 0.05; // 每次移动消耗 5% 电量
                    break;
                case 'SCAN':
                    totalCost += 0.02; // 扫描消耗 2%
                    break;
                case 'TAKEOFF':
                case 'LAND':
                    totalCost += 0.03; // 起降消耗 3%
                    break;
                default:
                    totalCost += 0.01; // 其他动作 1%
                    break;
            }
        }
        return Math.min(totalCost, 1.0);
    }

    /**
     * 计算综合置信度
     */
    protected calculateConfidence(
        goal: MissionGoal,
        constraints: ConstraintCheck[],
        simPassed: boolean
    ): number {
        let confidence = goal.confidence;

        // 约束校验降分
        const criticalFails = constraints.filter(c => !c.passed && c.severity === 'CRITICAL').length;
        const warnings = constraints.filter(c => c.severity === 'WARNING').length;

        confidence -= criticalFails * 0.3;
        confidence -= warnings * 0.05;

        // 推演未通过降分
        if (!simPassed) {
            confidence -= 0.2;
        }

        return Math.max(0, Math.min(1, confidence));
    }

    /**
     * 检查是否有关键性失败
     */
    protected hasCriticalFailure(constraints: ConstraintCheck[]): boolean {
        return constraints.some(c => !c.passed && c.severity === 'CRITICAL');
    }

    /**
     * 生成计划 ID
     */
    protected generatePlanId(): string {
        return `plan-${Date.now()}-${++this.planCounter}`;
    }
}
