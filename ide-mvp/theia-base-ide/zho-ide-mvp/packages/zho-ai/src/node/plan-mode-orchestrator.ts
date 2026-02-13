/**
 * Plan Mode Orchestrator - 端到端编排控制器
 *
 * 串联 A~E 五个子模块，实现完整的 Plan Mode 数据流：
 * 操作员输入 → 意图解析 → 上下文 → 规划 → 审批 → 执行 → 重规划
 */

import { injectable, inject, optional } from '@theia/core/shared/inversify';
import { Emitter, Event } from '@theia/core/lib/common';
import { IntentResolver } from './intent-resolver';
import { PlanSynthesizer } from './planner/plan-synthesizer';
import {
    MissionGoal,
    ProposedPlan,
    PlanDecision,
    EntityContext,
    SpatialPointEvent,
    SpatialInputResult,
    GeoPoint,
} from '../common/plan-protocol';

// ===== 外部依赖接口 =====

/**
 * 上下文索引器接口（来自 zho-core）
 */
export interface IContextIndexer {
    getContext(entityIds: string[]): any[];
    getAllContexts(): any[];
}

/**
 * 决策门控接口（来自 zho-task-panel）
 */
export interface IDecisionGate {
    submitForApproval(plan: ProposedPlan): Promise<PlanDecision>;
}

/**
 * 执行器接口（来自 zho-core）
 */
export interface IPlanExecutor {
    execute(planId: string, steps: any[]): Promise<boolean>;
    abort(): void;
}

// ===== 编排器类型 =====

export type OrchestratorState =
    | 'IDLE'
    | 'PARSING_INTENT'
    | 'GATHERING_CONTEXT'
    | 'PLANNING'
    | 'AWAITING_APPROVAL'
    | 'EXECUTING'
    | 'REPLANNING'
    | 'COMPLETED'
    | 'FAILED';

export interface OrchestratorEvent {
    state: OrchestratorState;
    planId?: string;
    goalId?: string;
    message: string;
    timestamp: number;
}

/**
 * Plan Mode Orchestrator
 *
 * 端到端流程：
 * 1. 接收用户输入
 * 2. IntentResolver 解析为 MissionGoal
 * 3. 如果是 IMMEDIATE → 直接执行
 * 4. 如果是 PLANNING → 进入完整 Plan Mode 流程:
 *    a. ContextIndexer 获取实体上下文
 *    b. PlanSynthesizer 生成 ProposedPlan
 *    c. DecisionGate 等待人类审批
 *    d. Approve → PlanExecutor 执行
 *    e. Modify → PlanSynthesizer 重新合成
 *    f. Reject → 结束
 * 5. 执行期间 FeedbackMonitor + DeviationDetector 监控
 * 6. 偏差超阈值 → ReplanTrigger 触发重规划
 */
@injectable()
export class PlanModeOrchestrator {

    protected state: OrchestratorState = 'IDLE';
    protected currentGoal: MissionGoal | null = null;
    protected currentPlan: ProposedPlan | null = null;

    // 事件
    protected readonly onStateChangeEmitter = new Emitter<OrchestratorEvent>();
    readonly onStateChange: Event<OrchestratorEvent> = this.onStateChangeEmitter.event;

    // 子模块
    @inject(IntentResolver)
    protected intentResolver!: IntentResolver;

    @inject(PlanSynthesizer)
    protected planSynthesizer!: PlanSynthesizer;

    // 外部依赖（可选注入，也可手动设置）
    protected contextIndexer?: IContextIndexer;
    protected decisionGate?: IDecisionGate;
    protected planExecutor?: IPlanExecutor;

    /**
     * 设置外部依赖（用于跨包注入）
     */
    setDependencies(deps: {
        contextIndexer?: IContextIndexer;
        decisionGate?: IDecisionGate;
        planExecutor?: IPlanExecutor;
    }): void {
        if (deps.contextIndexer) this.contextIndexer = deps.contextIndexer;
        if (deps.decisionGate) this.decisionGate = deps.decisionGate;
        if (deps.planExecutor) this.planExecutor = deps.planExecutor;
    }

    /**
     * 处理用户输入 — 主入口
     */
    async processInput(input: string): Promise<{
        goal: MissionGoal;
        plan?: ProposedPlan;
        decision?: PlanDecision;
        executed?: boolean;
    }> {
        // Step 1: 意图解析
        this.setState('PARSING_INTENT', '正在解析意图...');
        const goal = await this.intentResolver.resolve(input);
        this.currentGoal = goal;

        console.log(`[Orchestrator] Goal: ${goal.action} (type: ${goal.type}, confidence: ${goal.confidence.toFixed(2)})`);

        // Step 2: 分支 — IMMEDIATE vs PLANNING
        if (goal.type === 'IMMEDIATE') {
            return this.handleImmediate(goal);
        } else {
            return this.handlePlanning(goal);
        }
    }

    /**
     * 处理空间打点输入 — 指环/手柄打点入口
     *
     * 跳过文本意图解析，直接从 3D 坐标构建 MissionGoal，
     * 然后进入现有的规划/执行 pipeline。
     *
     * @param event UE5 传来的空间打点事件
     * @returns 包含 goal、plan、decision、executed 的结果
     */
    async processSpatialPoint(event: SpatialPointEvent): Promise<SpatialInputResult> {
        // UE5 坐标转换: UE5 使用厘米 (Z-up)，系统内部使用米 (Y-up)
        const location = this.convertUE5ToInternal(event.point);

        // 确定目标实体
        const targetEntityId = event.targetEntity || this.resolveNearestEntity(location, event.targetEntityType || 'robot');
        const targetEntityType = event.targetEntityType || 'robot';

        // 直接构建 MissionGoal（无需文本解析，置信度为 1.0）
        const goal: MissionGoal = {
            id: this.generateGoalId(),
            type: 'IMMEDIATE',          // 打点指令通常是即时的单步移动
            action: 'move',
            targets: [{
                id: targetEntityId,
                type: targetEntityType,
            }],
            location,
            params: {
                source: event.source,
                hitActor: event.hitActor,
                hitNormal: event.hitNormal,
                spatialInput: true,      // 标记为空间输入来源
            },
            confidence: 1.0,             // 空间打点是明确的坐标，置信度为 1
            rawInput: `spatial_point(${location.x.toFixed(2)}, ${location.y.toFixed(2)}, ${location.z.toFixed(2)})`,
            timestamp: event.timestamp || Date.now(),
        };

        this.currentGoal = goal;

        console.log(`[Orchestrator] Spatial point: move ${targetEntityId} to (${location.x.toFixed(2)}, ${location.y.toFixed(2)}, ${location.z.toFixed(2)}) [source: ${event.source}]`);

        // 进入执行 pipeline（打点移动使用 IMMEDIATE 路径）
        this.setState('EXECUTING', `空间打点: ${targetEntityId} → (${location.x.toFixed(1)}, ${location.y.toFixed(1)}, ${location.z.toFixed(1)})`);

        if (this.planExecutor) {
            const executed = await this.planExecutor.execute(`spatial-${goal.id}`, [{
                seq: 0,
                type: 'MOVE',
                targetEntity: targetEntityId,
                params: {
                    targetX: location.x,
                    targetY: location.y,
                    targetZ: location.z,
                    source: 'spatial_point',
                },
                expectedDuration: this.estimateMoveDuration(location, targetEntityId),
            }]);

            this.setState(executed ? 'COMPLETED' : 'FAILED',
                executed ? `${targetEntityId} 已到达目标位置` : `${targetEntityId} 移动失败`);
            return { goal, executed };
        }

        this.setState('COMPLETED', '空间打点指令已发送（无执行器）');
        return { goal, executed: true };
    }

    /**
     * UE5 坐标 → 系统内部坐标
     * UE5: 厘米，Z-up | 系统内部: 米，保持与 DeviceActor 一致的坐标系
     */
    protected convertUE5ToInternal(ue5Point: GeoPoint): GeoPoint {
        const UE5_SCALE = 100.0; // 1m = 100 UE units (与 DeviceActor.cpp 中的 Scale 一致)
        return {
            x: ue5Point.x / UE5_SCALE,
            y: ue5Point.y / UE5_SCALE,
            z: ue5Point.z / UE5_SCALE,
        };
    }

    /**
     * 查找距离目标位置最近的实体（作为默认目标）
     */
    protected resolveNearestEntity(location: GeoPoint, entityType: string): string {
        if (this.contextIndexer) {
            const allContexts = this.contextIndexer.getAllContexts() as EntityContext[];
            const candidates = allContexts.filter(c => c.entityType === entityType);

            if (candidates.length > 0) {
                // 按距离排序，取最近的
                candidates.sort((a, b) => {
                    const distA = Math.hypot(a.pose.x - location.x, a.pose.y - location.y, a.pose.z - location.z);
                    const distB = Math.hypot(b.pose.x - location.x, b.pose.y - location.y, b.pose.z - location.z);
                    return distA - distB;
                });
                return candidates[0].entityId;
            }
        }
        // 默认 fallback
        return `${entityType}-01`;
    }

    /**
     * 根据当前位置和目标位置估算移动时间
     */
    protected estimateMoveDuration(targetLocation: GeoPoint, entityId: string): number {
        const DEFAULT_SPEED = 1.5; // 机器狗默认速度 m/s
        const DEFAULT_DURATION = 10000; // 默认 10 秒

        if (this.contextIndexer) {
            const contexts = this.contextIndexer.getContext([entityId]) as EntityContext[];
            if (contexts.length > 0) {
                const ctx = contexts[0];
                const distance = Math.hypot(
                    ctx.pose.x - targetLocation.x,
                    ctx.pose.y - targetLocation.y,
                    ctx.pose.z - targetLocation.z,
                );
                const speed = Math.min(ctx.constraints.maxSpeed, DEFAULT_SPEED);
                return Math.max(2000, Math.round((distance / speed) * 1000));
            }
        }
        return DEFAULT_DURATION;
    }

    /**
     * 生成唯一的 Goal ID
     */
    protected goalIdCounter: number = 0;
    protected generateGoalId(): string {
        return `goal-${Date.now()}-${++this.goalIdCounter}`;
    }

    /**
     * 处理即时指令
     */
    protected async handleImmediate(goal: MissionGoal): Promise<{
        goal: MissionGoal;
        executed: boolean;
    }> {
        this.setState('EXECUTING', `即时执行: ${goal.action}`);

        if (this.planExecutor) {
            // 构建单步计划直接执行
            const executed = await this.planExecutor.execute(`immediate-${goal.id}`, [{
                seq: 0,
                type: goal.action.toUpperCase().replace('.', '_'),
                targetEntity: goal.targets[0]?.id || 'unknown',
                params: goal.params,
                expectedDuration: 5000,
            }]);

            this.setState(executed ? 'COMPLETED' : 'FAILED',
                executed ? '即时指令执行完成' : '即时指令执行失败');
            return { goal, executed };
        }

        this.setState('COMPLETED', '即时指令已发送（无执行器）');
        return { goal, executed: true };
    }

    /**
     * 处理规划指令 — 完整 Plan Mode 流程
     */
    protected async handlePlanning(goal: MissionGoal): Promise<{
        goal: MissionGoal;
        plan?: ProposedPlan;
        decision?: PlanDecision;
        executed?: boolean;
    }> {
        // Step 3a: 获取上下文
        this.setState('GATHERING_CONTEXT', '正在获取实体上下文...');
        const contexts = this.gatherContexts(goal);

        // Step 3b: 生成计划
        this.setState('PLANNING', '正在生成计划...');
        const plan = await this.planSynthesizer.synthesize(goal, contexts);
        this.currentPlan = plan;

        console.log(`[Orchestrator] Plan generated: ${plan.id} (${plan.steps.length} steps, confidence: ${plan.confidence.toFixed(2)})`);

        // 如果计划有关键性失败，直接返回
        if (plan.state === 'FAILED') {
            this.setState('FAILED', '计划生成失败：存在关键性约束违规');
            return { goal, plan };
        }

        // Step 3c: 提交审批
        if (this.decisionGate) {
            this.setState('AWAITING_APPROVAL', '等待操作员审批...');
            const decision = await this.decisionGate.submitForApproval(plan);

            console.log(`[Orchestrator] Decision: ${decision.decision}`);

            switch (decision.decision) {
                case 'APPROVE': {
                    // Step 3d: 执行
                    this.setState('EXECUTING', '计划已批准，开始执行...');
                    const executed = this.planExecutor
                        ? await this.planExecutor.execute(plan.id, plan.steps)
                        : true;

                    this.setState(executed ? 'COMPLETED' : 'FAILED',
                        executed ? '计划执行完成' : '计划执行失败');
                    return { goal, plan, decision, executed };
                }

                case 'MODIFY': {
                    // Step 3e: 重新规划
                    this.setState('REPLANNING', '根据修改参数重新规划...');
                    const modifiedPlan = await this.planSynthesizer.resynthesize(
                        plan, goal, contexts, decision.modifiedParams || {}
                    );
                    this.currentPlan = modifiedPlan;

                    // 递归处理（修改后的计划可能需要再次审批）
                    // 这里简化为直接返回，实际应回到审批步骤
                    this.setState('COMPLETED', '修改后的计划已生成');
                    return { goal, plan: modifiedPlan, decision };
                }

                case 'REJECT': {
                    this.setState('COMPLETED', `计划被拒绝: ${decision.reason || '无理由'}`);
                    return { goal, plan, decision };
                }
            }
        }

        // 无审批门控 — 自动执行
        this.setState('EXECUTING', '无审批门控，自动执行...');
        if (this.planExecutor) {
            const executed = await this.planExecutor.execute(plan.id, plan.steps);
            this.setState(executed ? 'COMPLETED' : 'FAILED',
                executed ? '计划执行完成' : '计划执行失败');
            return { goal, plan, executed };
        }

        this.setState('COMPLETED', '计划已生成（无执行器）');
        return { goal, plan };
    }

    /**
     * 获取实体上下文
     */
    protected gatherContexts(goal: MissionGoal): EntityContext[] {
        if (this.contextIndexer) {
            const entityIds = goal.targets.map(t => t.id);
            return this.contextIndexer.getContext(entityIds) as EntityContext[];
        }

        // 无上下文索引器时返回默认上下文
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

    /**
     * 获取当前状态
     */
    getState(): OrchestratorState {
        return this.state;
    }

    /**
     * 获取当前计划
     */
    getCurrentPlan(): ProposedPlan | null {
        return this.currentPlan;
    }

    /**
     * 获取当前目标
     */
    getCurrentGoal(): MissionGoal | null {
        return this.currentGoal;
    }

    // ===== 辅助方法 =====

    protected setState(state: OrchestratorState, message: string): void {
        this.state = state;
        this.onStateChangeEmitter.fire({
            state,
            planId: this.currentPlan?.id,
            goalId: this.currentGoal?.id,
            message,
            timestamp: Date.now(),
        });
        console.log(`[Orchestrator] ${state}: ${message}`);
    }

    dispose(): void {
        this.onStateChangeEmitter.dispose();
    }
}
