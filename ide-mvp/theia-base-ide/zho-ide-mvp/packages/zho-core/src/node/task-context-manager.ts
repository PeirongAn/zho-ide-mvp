import { injectable } from '@theia/core/shared/inversify';
import { Emitter, Event } from '@theia/core';
import {
    TaskContext,
    TaskContextEvent,
    TaskContextEventType,
    TaskTemplate,
    TaskPhase,
    TaskEntity,
    TaskDecision,
    StepRecord,
} from '../common/task-context';
import { TaskHistoryStore } from './task-history-store';
import { TaskSimilarityMatcher } from './task-similarity-matcher';

@injectable()
export class TaskContextManager {

    private readonly templates = new Map<string, TaskTemplate>();
    private readonly activeTasks = new Map<string, TaskContext>();
    private readonly history: TaskContext[] = [];
    private seq = 0;

    private readonly historyStore = new TaskHistoryStore();
    private readonly similarityMatcher = new TaskSimilarityMatcher();

    private readonly onTaskEventEmitter = new Emitter<TaskContextEvent>();
    readonly onTaskEvent: Event<TaskContextEvent> = this.onTaskEventEmitter.event;

    // ── Template Registry ──

    registerTemplate(template: TaskTemplate): void {
        this.templates.set(template.id, template);
        console.log(`[TCM] Template registered: ${template.id} (${template.name})`);
    }

    getTemplate(templateId: string): TaskTemplate | undefined {
        return this.templates.get(templateId);
    }

    getTemplates(): TaskTemplate[] {
        return Array.from(this.templates.values());
    }

    // ── Task Lifecycle ──

    createTask(
        templateId: string,
        input: Record<string, unknown>,
        entities: TaskEntity[],
        contextFeatures?: Record<string, unknown>,
    ): TaskContext {
        const template = this.templates.get(templateId);
        if (!template) {
            throw new Error(`[TCM] Unknown template: ${templateId}`);
        }

        const now = Date.now();
        const id = `tc-${templateId}-${now}-${++this.seq}`;

        const ctx: TaskContext = {
            id,
            templateId,
            taskType: template.taskType,
            taskName: template.name,
            phase: 'created',
            createdAt: now,
            updatedAt: now,
            entities,
            input,
            allocation: {
                overallAllocation: template.defaultAllocation,
                humanInterventions: [],
                machineSteps: [],
            },
            contextFeatures: contextFeatures ?? {},
            dashboardConfig: template.defaultDashboardConfig,
        };

        const persistedHistory = this.historyStore.getAll();
        if (persistedHistory.length > 0) {
            const suggestions = this.similarityMatcher.generateSuggestions(ctx, persistedHistory);
            if (suggestions.length > 0) {
                ctx.suggestions = suggestions;
                console.log(`[TCM] Attached ${suggestions.length} suggestion(s) to task ${id}`);
            }
        }

        this.activeTasks.set(id, ctx);
        this.emit(id, 'created');
        return ctx;
    }

    getTask(taskId: string): TaskContext | undefined {
        return this.activeTasks.get(taskId);
    }

    // ── Phase Transitions ──

    transitionPhase(taskId: string, newPhase: TaskPhase): TaskContext {
        const ctx = this.requireTask(taskId);
        ctx.phase = newPhase;
        ctx.updatedAt = Date.now();
        this.emit(taskId, 'phase_changed');
        return ctx;
    }

    // ── Decision ──

    recordDecision(taskId: string, decision: TaskDecision): TaskContext {
        const ctx = this.requireTask(taskId);
        ctx.decision = decision;
        ctx.updatedAt = Date.now();
        this.emit(taskId, 'decision_made');
        return ctx;
    }

    // ── Human Intervention ──

    recordHumanIntervention(taskId: string, action: string, latencyMs?: number): void {
        const ctx = this.requireTask(taskId);
        ctx.allocation.humanInterventions.push({
            action,
            timestamp: Date.now(),
            latencyMs,
        });
        ctx.updatedAt = Date.now();
    }

    // ── Machine Steps ──

    recordMachineStep(taskId: string, step: StepRecord): void {
        const ctx = this.requireTask(taskId);
        ctx.allocation.machineSteps.push(step);
        ctx.updatedAt = Date.now();
    }

    // ── Execution ──

    startExecution(taskId: string, estimatedDurationSec?: number): TaskContext {
        const ctx = this.requireTask(taskId);
        ctx.execution = {
            startedAt: Date.now(),
            estimatedDurationSec,
            progress: 0,
        };
        ctx.phase = 'executing';
        ctx.updatedAt = Date.now();
        this.emit(taskId, 'execution_started');
        return ctx;
    }

    updateProgress(taskId: string, progress: number): void {
        const ctx = this.requireTask(taskId);
        if (ctx.execution) {
            ctx.execution.progress = Math.min(1, Math.max(0, progress));
        }
        ctx.updatedAt = Date.now();
        this.emit(taskId, 'progress_updated');
    }

    // ── Completion ──

    completeTask(taskId: string, outcome: 'success' | 'partial' | 'failed', planResult?: Record<string, unknown>): TaskContext {
        const ctx = this.requireTask(taskId);
        const now = Date.now();

        if (ctx.execution) {
            ctx.execution.completedAt = now;
            ctx.execution.progress = outcome === 'success' ? 1 : ctx.execution.progress;
            ctx.execution.actualDurationSec = (now - ctx.execution.startedAt) / 1000;
            ctx.execution.outcome = outcome;
        }

        ctx.phase = outcome === 'failed' ? 'failed' : 'completed';
        if (planResult) {
            ctx.planResult = planResult;
        }
        ctx.updatedAt = now;

        this.activeTasks.delete(taskId);
        this.history.push({ ...ctx });
        this.historyStore.append(ctx);

        this.emit(taskId, 'completed');
        return ctx;
    }

    setPlanResult(taskId: string, planResult: Record<string, unknown>): void {
        const ctx = this.requireTask(taskId);
        ctx.planResult = planResult;
        ctx.updatedAt = Date.now();
    }

    // ── History ──

    getTaskHistory(): TaskContext[] {
        return [...this.history];
    }

    getHistoryStore(): TaskHistoryStore {
        return this.historyStore;
    }

    // ── Internals ──

    private requireTask(taskId: string): TaskContext {
        const ctx = this.activeTasks.get(taskId);
        if (!ctx) {
            throw new Error(`[TCM] Task not found: ${taskId}`);
        }
        return ctx;
    }

    private emit(taskId: string, eventType: TaskContextEventType): void {
        const ctx = this.activeTasks.get(taskId) ?? this.history.find(h => h.id === taskId);
        if (!ctx) {
            return;
        }
        const event: TaskContextEvent = {
            taskContextId: taskId,
            eventType,
            taskContext: { ...ctx },
            timestamp: Date.now(),
        };
        this.onTaskEventEmitter.fire(event);
    }

    dispose(): void {
        this.onTaskEventEmitter.dispose();
    }
}
