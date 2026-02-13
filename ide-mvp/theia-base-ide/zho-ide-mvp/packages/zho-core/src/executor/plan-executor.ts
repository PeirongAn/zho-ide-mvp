/**
 * Plan Executor - 计划执行引擎
 *
 * 将 ApprovedPlan 的 AtomicAction 逐步转为 Zenoh ActionSignal 下发
 */

import { injectable, inject, optional } from '@theia/core/shared/inversify';
import { Emitter, Event } from '@theia/core/lib/common';
import { ZenohClient } from '../zenoh/client';

// ===== 类型定义 =====

export interface AtomicAction {
    seq: number;
    type: string;
    targetEntity: string;
    params: Record<string, any>;
    expectedDuration: number;
}

export interface ActionSignal {
    planId: string;
    stepSeq: number;
    targetEntity: string;
    actionType: string;
    params: Record<string, any>;
    timestamp: number;
}

export type ExecutionState = 'IDLE' | 'EXECUTING' | 'PAUSED' | 'COMPLETED' | 'FAILED' | 'ABORTED';

export interface ExecutionStatus {
    planId: string;
    state: ExecutionState;
    currentStep: number;
    totalSteps: number;
    progress: number;         // 0 ~ 100
    startedAt: number;
    message?: string;
}

export interface ExecutionEvent {
    planId: string;
    type: 'started' | 'step_started' | 'step_completed' | 'step_failed' | 'completed' | 'failed' | 'aborted';
    stepSeq?: number;
    message?: string;
}

@injectable()
export class PlanExecutor {

    protected currentPlanId: string | null = null;
    protected currentSteps: AtomicAction[] = [];
    protected currentStepIndex: number = 0;
    protected executionState: ExecutionState = 'IDLE';
    protected startedAt: number = 0;
    protected abortRequested: boolean = false;

    // 事件
    protected readonly onExecutionEventEmitter = new Emitter<ExecutionEvent>();
    readonly onExecutionEvent: Event<ExecutionEvent> = this.onExecutionEventEmitter.event;

    protected readonly onStatusChangeEmitter = new Emitter<ExecutionStatus>();
    readonly onStatusChange: Event<ExecutionStatus> = this.onStatusChangeEmitter.event;

    @inject(ZenohClient) @optional()
    protected zenohClient?: ZenohClient;

    /**
     * 执行已批准的计划
     */
    async execute(planId: string, steps: AtomicAction[]): Promise<boolean> {
        if (this.executionState === 'EXECUTING') {
            console.warn('[PlanExecutor] Already executing a plan');
            return false;
        }

        this.currentPlanId = planId;
        this.currentSteps = steps;
        this.currentStepIndex = 0;
        this.executionState = 'EXECUTING';
        this.startedAt = Date.now();
        this.abortRequested = false;

        console.log(`[PlanExecutor] Starting execution of plan ${planId} (${steps.length} steps)`);

        this.fireEvent('started', undefined, `Executing plan ${planId}`);
        this.emitStatus();

        try {
            for (let i = 0; i < steps.length; i++) {
                if (this.abortRequested) {
                    this.executionState = 'ABORTED';
                    this.fireEvent('aborted', i, 'Execution aborted by user');
                    this.emitStatus();
                    return false;
                }

                this.currentStepIndex = i;
                const step = steps[i];

                this.fireEvent('step_started', i, `Step ${i + 1}/${steps.length}: ${step.type} -> ${step.targetEntity}`);
                this.emitStatus();

                // 下发 ActionSignal
                await this.sendActionSignal(planId, step);

                // 等待步骤预期时间
                await this.waitForStepCompletion(step);

                this.fireEvent('step_completed', i, `Step ${i + 1} completed`);
            }

            this.executionState = 'COMPLETED';
            this.fireEvent('completed', undefined, `Plan ${planId} completed successfully`);
            this.emitStatus();
            return true;

        } catch (error) {
            this.executionState = 'FAILED';
            this.fireEvent('failed', this.currentStepIndex, `Execution failed: ${error}`);
            this.emitStatus();
            return false;
        }
    }

    /**
     * 中止执行
     */
    abort(): void {
        if (this.executionState === 'EXECUTING') {
            this.abortRequested = true;
            console.log(`[PlanExecutor] Abort requested for plan ${this.currentPlanId}`);
        }
    }

    /**
     * 获取当前执行状态
     */
    getStatus(): ExecutionStatus {
        return {
            planId: this.currentPlanId || '',
            state: this.executionState,
            currentStep: this.currentStepIndex,
            totalSteps: this.currentSteps.length,
            progress: this.currentSteps.length > 0
                ? Math.round((this.currentStepIndex / this.currentSteps.length) * 100)
                : 0,
            startedAt: this.startedAt,
        };
    }

    /**
     * 下发 ActionSignal 到 Zenoh
     */
    protected async sendActionSignal(planId: string, step: AtomicAction): Promise<void> {
        const signal: ActionSignal = {
            planId,
            stepSeq: step.seq,
            targetEntity: step.targetEntity,
            actionType: step.type,
            params: step.params,
            timestamp: Date.now(),
        };

        // 通过 Zenoh 发布到设备命令通道
        if (this.zenohClient?.isConnected()) {
            const topic = `zho/device/${step.targetEntity}/cmd`;
            await this.zenohClient.publish(topic, JSON.stringify(signal));
            console.log(`[PlanExecutor] ActionSignal sent: ${step.type} -> ${step.targetEntity}`);
        } else {
            console.log(`[PlanExecutor] [Simulated] ActionSignal: ${step.type} -> ${step.targetEntity}`);
        }

        // 同时发布到计划执行通道（供 UI 监控）
        if (this.zenohClient?.isConnected()) {
            const execTopic = `zho/plan/${planId}/execution`;
            await this.zenohClient.publish(execTopic, JSON.stringify({
                stepSeq: step.seq,
                actionType: step.type,
                targetEntity: step.targetEntity,
                state: 'executing',
                timestamp: Date.now(),
            }));
        }
    }

    /**
     * 等待步骤完成（简化：等待预期时间）
     * 实际应由 FeedbackMonitor 驱动
     */
    protected async waitForStepCompletion(step: AtomicAction): Promise<void> {
        // 使用步骤预期时间的一半作为模拟等待
        // 实际生产中应由反馈驱动
        const waitTime = Math.min(step.expectedDuration * 0.5, 5000);
        await new Promise(resolve => setTimeout(resolve, waitTime));
    }

    // ===== 辅助方法 =====

    protected fireEvent(type: ExecutionEvent['type'], stepSeq?: number, message?: string): void {
        this.onExecutionEventEmitter.fire({
            planId: this.currentPlanId || '',
            type,
            stepSeq,
            message,
        });
    }

    protected emitStatus(): void {
        this.onStatusChangeEmitter.fire(this.getStatus());
    }

    dispose(): void {
        this.onExecutionEventEmitter.dispose();
        this.onStatusChangeEmitter.dispose();
    }
}
