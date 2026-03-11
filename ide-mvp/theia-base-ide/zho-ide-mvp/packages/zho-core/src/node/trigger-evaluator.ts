/**
 * TriggerEvaluator — 甘特图方案的触发条件评估引擎
 *
 * 注册一个 GanttPlan 后，监听实体事件和任务完成事件，
 * 自动评估触发条件并触发回调。
 */

import { injectable } from '@theia/core/shared/inversify';
import { Emitter, Event } from '@theia/core/lib/common';

export interface GanttTriggerCondition {
    type: 'immediate' | 'event' | 'dependency' | 'compound';
    event?: string;
    entityId?: string;
    dependencies?: string[];
    operator?: 'and' | 'or';
    expression?: string;
}

export interface GanttTaskRef {
    id: string;
    name: string;
    executorType: 'human' | 'machine';
    executorId: string;
    action: string;
    params: Record<string, any>;
    trigger: GanttTriggerCondition;
    status: string;
}

export interface TaskTriggeredEvent {
    planId: string;
    taskId: string;
    task: GanttTaskRef;
}

export interface EntityEventData {
    entityId: string;
    eventType: string;
    data?: Record<string, string>;
    timestamp?: number;
}

@injectable()
export class TriggerEvaluator {

    private activePlanId?: string;
    private tasks: Map<string, GanttTaskRef> = new Map();
    private completedTasks: Set<string> = new Set();
    private triggeredTasks: Set<string> = new Set();
    private receivedEvents: EntityEventData[] = [];

    private readonly onTaskTriggeredEmitter = new Emitter<TaskTriggeredEvent>();
    readonly onTaskTriggered: Event<TaskTriggeredEvent> = this.onTaskTriggeredEmitter.event;

    private readonly onPlanCompletedEmitter = new Emitter<string>();
    readonly onPlanCompleted: Event<string> = this.onPlanCompletedEmitter.event;

    activatePlan(planId: string, tasks: GanttTaskRef[]): void {
        this.reset();
        this.activePlanId = planId;

        for (const task of tasks) {
            const safeTask = {
                ...task,
                trigger: task.trigger || { type: 'immediate' as const },
            };
            this.tasks.set(safeTask.id, safeTask);
        }

        console.log(`[TriggerEvaluator] Activated plan ${planId} with ${tasks.length} tasks`);

        try {
            this.evaluateAll();
        } catch (err) {
            console.error(`[TriggerEvaluator] Error during initial evaluation:`, err);
        }
    }

    deactivate(): void {
        this.reset();
    }

    onEntityEvent(event: EntityEventData): void {
        if (!this.activePlanId) return;

        this.receivedEvents.push(event);

        for (const [taskId, task] of this.tasks) {
            if (this.triggeredTasks.has(taskId) || this.completedTasks.has(taskId)) continue;

            const trigger = task.trigger || { type: 'immediate' as const };
            if (trigger.type === 'event') {
                if (this.evaluateEventTrigger(trigger, event)) {
                    this.triggerTask(taskId, task);
                }
            } else if (trigger.type === 'compound') {
                if (this.evaluateCompoundTrigger(trigger)) {
                    this.triggerTask(taskId, task);
                }
            }
        }
    }

    onTaskCompleted(taskId: string): void {
        if (!this.activePlanId) return;

        this.completedTasks.add(taskId);
        const task = this.tasks.get(taskId);
        if (task) {
            task.status = 'completed';
        }

        console.log(`[TriggerEvaluator] Task completed: ${taskId}`);

        // Evaluate dependency triggers
        for (const [tid, t] of this.tasks) {
            if (this.triggeredTasks.has(tid) || this.completedTasks.has(tid)) continue;

            if (t.trigger.type === 'dependency') {
                if (this.evaluateDependencyTrigger(t.trigger)) {
                    this.triggerTask(tid, t);
                }
            } else if (t.trigger.type === 'compound') {
                if (this.evaluateCompoundTrigger(t.trigger)) {
                    this.triggerTask(tid, t);
                }
            }
        }

        // Check if all tasks are completed
        const allCompleted = Array.from(this.tasks.values()).every(
            t => t.status === 'completed' || t.status === 'skipped' || t.status === 'failed'
        );
        if (allCompleted && this.activePlanId) {
            this.onPlanCompletedEmitter.fire(this.activePlanId);
        }
    }

    onTaskFailed(taskId: string): void {
        if (!this.activePlanId) return;
        const task = this.tasks.get(taskId);
        if (task) {
            task.status = 'failed';
        }
    }

    getTriggeredTasks(): string[] {
        return Array.from(this.triggeredTasks);
    }

    isActive(): boolean {
        return !!this.activePlanId;
    }

    private evaluateAll(): void {
        for (const [taskId, task] of this.tasks) {
            if (this.triggeredTasks.has(taskId) || this.completedTasks.has(taskId)) continue;

            const trigger = task.trigger || { type: 'immediate' as const };
            let shouldTrigger = false;

            switch (trigger.type) {
                case 'immediate':
                    shouldTrigger = true;
                    break;
                case 'dependency':
                    shouldTrigger = this.evaluateDependencyTrigger(trigger);
                    break;
                case 'event':
                    shouldTrigger = this.receivedEvents.some(e => this.evaluateEventTrigger(trigger, e));
                    break;
                case 'compound':
                    shouldTrigger = this.evaluateCompoundTrigger(trigger);
                    break;
                default:
                    console.warn(`[TriggerEvaluator] Unknown trigger type "${(trigger as any).type}" for task ${taskId}, treating as immediate`);
                    shouldTrigger = true;
                    break;
            }

            if (shouldTrigger) {
                this.triggerTask(taskId, task);
            }
        }
    }

    private evaluateEventTrigger(trigger: GanttTriggerCondition, event: EntityEventData): boolean {
        if (!trigger.event) return false;

        const eventMatch = event.eventType === trigger.event ||
            event.eventType.includes(trigger.event) ||
            trigger.event.includes(event.eventType);

        if (trigger.entityId) {
            return eventMatch && event.entityId === trigger.entityId;
        }
        return eventMatch;
    }

    private evaluateDependencyTrigger(trigger: GanttTriggerCondition): boolean {
        if (!trigger.dependencies || trigger.dependencies.length === 0) return true;
        return trigger.dependencies.every(depId => this.completedTasks.has(depId));
    }

    private evaluateCompoundTrigger(trigger: GanttTriggerCondition): boolean {
        const op = trigger.operator || 'and';

        const depsMet = !trigger.dependencies || trigger.dependencies.length === 0 ||
            trigger.dependencies.every(depId => this.completedTasks.has(depId));

        const eventMet = !trigger.event ||
            this.receivedEvents.some(e => this.evaluateEventTrigger(trigger, e));

        if (op === 'and') return depsMet && eventMet;
        if (op === 'or') return depsMet || eventMet;
        return false;
    }

    private triggerTask(taskId: string, task: GanttTaskRef): void {
        this.triggeredTasks.add(taskId);
        task.status = 'triggered';

        console.log(`[TriggerEvaluator] Task triggered: ${taskId} (${task.name}) → ${task.executorType}:${task.executorId}`);

        this.onTaskTriggeredEmitter.fire({
            planId: this.activePlanId!,
            taskId,
            task: { ...task },
        });
    }

    private reset(): void {
        this.activePlanId = undefined;
        this.tasks.clear();
        this.completedTasks.clear();
        this.triggeredTasks.clear();
        this.receivedEvents = [];
    }

    dispose(): void {
        this.reset();
        this.onTaskTriggeredEmitter.dispose();
        this.onPlanCompletedEmitter.dispose();
    }
}
