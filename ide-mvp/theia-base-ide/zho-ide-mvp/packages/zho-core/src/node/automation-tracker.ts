import { Emitter, Event } from '@theia/core';
import { WorkflowExecution } from './workflow-types';
import { WorkflowRegistry } from './workflow-registry';

export interface AutomationEvent {
    type: 'graduated' | 'demoted' | 'execution_complete';
    workflowId: string;
    workflowName: string;
    newLevel?: 'hitl' | 'hotl';
    execution?: WorkflowExecution;
}

export class AutomationTracker {
    private executions = new Map<string, WorkflowExecution>();
    private executionSeq = 0;

    private readonly onEventEmitter = new Emitter<AutomationEvent>();
    readonly onEvent: Event<AutomationEvent> = this.onEventEmitter.event;

    constructor(private registry: WorkflowRegistry) {}

    createExecution(
        workflowId: string,
        entityId: string,
        entityCategory: 'human' | 'machine' | 'object',
        input: Record<string, unknown>
    ): WorkflowExecution {
        const wf = this.registry.getById(workflowId);
        const execution: WorkflowExecution = {
            executionId: `exec-${Date.now()}-${this.executionSeq++}`,
            workflowId,
            workflowName: wf?.name || workflowId,
            entityId,
            entityCategory,
            status: 'pending_approval',
            input,
            startedAt: Date.now(),
        };
        this.executions.set(execution.executionId, execution);
        return execution;
    }

    getExecution(executionId: string): WorkflowExecution | undefined {
        return this.executions.get(executionId);
    }

    getPendingApprovals(): WorkflowExecution[] {
        return Array.from(this.executions.values())
            .filter(e => e.status === 'pending_approval');
    }

    approve(executionId: string, by: 'human' | 'auto' = 'human'): WorkflowExecution | undefined {
        const exec = this.executions.get(executionId);
        if (!exec || exec.status !== 'pending_approval') return undefined;
        exec.status = 'approved';
        exec.approvedBy = by;
        return exec;
    }

    reject(executionId: string): WorkflowExecution | undefined {
        const exec = this.executions.get(executionId);
        if (!exec || exec.status !== 'pending_approval') return undefined;
        exec.status = 'rejected';
        exec.completedAt = Date.now();
        return exec;
    }

    markExecuting(executionId: string): void {
        const exec = this.executions.get(executionId);
        if (exec) exec.status = 'executing';
    }

    markCompleted(executionId: string, output?: Record<string, unknown>): void {
        const exec = this.executions.get(executionId);
        if (!exec) return;

        exec.status = 'completed';
        exec.completedAt = Date.now();
        exec.output = output;

        const result = this.registry.recordSuccess(exec.workflowId);
        if (result.graduated) {
            this.onEventEmitter.fire({
                type: 'graduated',
                workflowId: exec.workflowId,
                workflowName: exec.workflowName,
                newLevel: 'hotl',
                execution: exec,
            });
        }

        this.onEventEmitter.fire({
            type: 'execution_complete',
            workflowId: exec.workflowId,
            workflowName: exec.workflowName,
            execution: exec,
        });
    }

    markFailed(executionId: string, error?: string): void {
        const exec = this.executions.get(executionId);
        if (!exec) return;

        exec.status = 'failed';
        exec.completedAt = Date.now();
        exec.output = error ? { error } : undefined;

        const result = this.registry.recordFailure(exec.workflowId);
        if (result.demoted) {
            this.onEventEmitter.fire({
                type: 'demoted',
                workflowId: exec.workflowId,
                workflowName: exec.workflowName,
                newLevel: 'hitl',
                execution: exec,
            });
        }
    }

    /**
     * Decide whether a workflow should be auto-approved based on automation level.
     */
    shouldAutoApprove(workflowId: string): boolean {
        const wf = this.registry.getById(workflowId);
        return wf?.automationLevel === 'hotl';
    }

    dispose(): void {
        this.onEventEmitter.dispose();
    }
}
