/**
 * Workflow Engine - Multi-step task orchestration
 */

import { injectable } from '@theia/core/shared/inversify';
import { Workflow, WorkflowStep } from '../common/protocol';
import { Emitter, Event } from '@theia/core';

export interface WorkflowEvent {
    workflowId: string;
    stepId?: string;
    type: 'started' | 'step_started' | 'step_completed' | 'step_failed' | 'completed' | 'failed';
    message?: string;
}

@injectable()
export class WorkflowEngine {
    protected workflows: Map<string, Workflow> = new Map();
    protected runningWorkflows: Set<string> = new Set();
    
    protected readonly onWorkflowEventEmitter = new Emitter<WorkflowEvent>();
    readonly onWorkflowEvent: Event<WorkflowEvent> = this.onWorkflowEventEmitter.event;

    /**
     * Register a workflow
     */
    registerWorkflow(workflow: Workflow): void {
        this.workflows.set(workflow.id, { ...workflow, status: 'pending' });
    }

    /**
     * Get a workflow by ID
     */
    getWorkflow(id: string): Workflow | undefined {
        return this.workflows.get(id);
    }

    /**
     * List all workflows
     */
    listWorkflows(): Workflow[] {
        return Array.from(this.workflows.values());
    }

    /**
     * Execute a workflow
     */
    async execute(workflowId: string, stepExecutor: (step: WorkflowStep) => Promise<boolean>): Promise<boolean> {
        const workflow = this.workflows.get(workflowId);
        if (!workflow) {
            throw new Error(`Workflow not found: ${workflowId}`);
        }

        if (this.runningWorkflows.has(workflowId)) {
            throw new Error(`Workflow already running: ${workflowId}`);
        }

        this.runningWorkflows.add(workflowId);
        workflow.status = 'running';
        workflow.currentStep = 0;

        this.onWorkflowEventEmitter.fire({
            workflowId,
            type: 'started',
            message: `Starting workflow: ${workflow.name}`
        });

        try {
            for (let i = 0; i < workflow.steps.length; i++) {
                const step = workflow.steps[i];
                workflow.currentStep = i;
                step.status = 'running';

                this.onWorkflowEventEmitter.fire({
                    workflowId,
                    stepId: step.id,
                    type: 'step_started',
                    message: `Executing step ${i + 1}/${workflow.steps.length}: ${step.action}`
                });

                try {
                    const success = await stepExecutor(step);
                    
                    if (success) {
                        step.status = 'completed';
                        this.onWorkflowEventEmitter.fire({
                            workflowId,
                            stepId: step.id,
                            type: 'step_completed',
                            message: `Step completed: ${step.action}`
                        });
                    } else {
                        throw new Error(`Step failed: ${step.action}`);
                    }
                } catch (error) {
                    step.status = 'failed';
                    this.onWorkflowEventEmitter.fire({
                        workflowId,
                        stepId: step.id,
                        type: 'step_failed',
                        message: `Step failed: ${error instanceof Error ? error.message : String(error)}`
                    });

                    // Mark workflow as failed
                    workflow.status = 'failed';
                    this.runningWorkflows.delete(workflowId);
                    
                    this.onWorkflowEventEmitter.fire({
                        workflowId,
                        type: 'failed',
                        message: `Workflow failed at step ${i + 1}`
                    });
                    
                    return false;
                }

                // Small delay between steps
                await this.delay(500);
            }

            workflow.status = 'completed';
            this.runningWorkflows.delete(workflowId);

            this.onWorkflowEventEmitter.fire({
                workflowId,
                type: 'completed',
                message: `Workflow completed: ${workflow.name}`
            });

            return true;
        } catch (error) {
            workflow.status = 'failed';
            this.runningWorkflows.delete(workflowId);
            throw error;
        }
    }

    /**
     * Cancel a running workflow
     */
    cancel(workflowId: string): void {
        if (this.runningWorkflows.has(workflowId)) {
            this.runningWorkflows.delete(workflowId);
            const workflow = this.workflows.get(workflowId);
            if (workflow) {
                workflow.status = 'failed';
            }
        }
    }

    /**
     * Check if workflow is running
     */
    isRunning(workflowId: string): boolean {
        return this.runningWorkflows.has(workflowId);
    }

    protected delay(ms: number): Promise<void> {
        return new Promise(resolve => setTimeout(resolve, ms));
    }
}

/**
 * Predefined workflows
 */
export const PredefinedWorkflows: Workflow[] = [
    {
        id: 'patrol-simple',
        name: 'Simple Patrol',
        description: 'UAV takes off, flies a square pattern, and lands',
        steps: [
            { id: 'step1', action: 'uav.takeoff', target: 'uav-001', parameters: {} },
            { id: 'step2', action: 'uav.move', target: 'uav-001', parameters: { x: 100, y: 0, z: 50 } },
            { id: 'step3', action: 'uav.move', target: 'uav-001', parameters: { x: 100, y: 100, z: 50 } },
            { id: 'step4', action: 'uav.move', target: 'uav-001', parameters: { x: 0, y: 100, z: 50 } },
            { id: 'step5', action: 'uav.move', target: 'uav-001', parameters: { x: 0, y: 0, z: 50 } },
            { id: 'step6', action: 'uav.land', target: 'uav-001', parameters: {} }
        ]
    },
    {
        id: 'demo-scene',
        name: 'Scene Demo',
        description: 'Demonstrates scene control capabilities',
        steps: [
            { id: 'step1', action: 'scene.weather', target: 'ue5-scene', parameters: { weather: 'sunny' } },
            { id: 'step2', action: 'scene.time', target: 'ue5-scene', parameters: { hour: 8 } },
            { id: 'step3', action: 'scene.time', target: 'ue5-scene', parameters: { hour: 12 } },
            { id: 'step4', action: 'scene.weather', target: 'ue5-scene', parameters: { weather: 'cloudy' } },
            { id: 'step5', action: 'scene.time', target: 'ue5-scene', parameters: { hour: 18 } },
            { id: 'step6', action: 'scene.weather', target: 'ue5-scene', parameters: { weather: 'rainy' } },
            { id: 'step7', action: 'scene.time', target: 'ue5-scene', parameters: { hour: 22 } }
        ]
    }
];
