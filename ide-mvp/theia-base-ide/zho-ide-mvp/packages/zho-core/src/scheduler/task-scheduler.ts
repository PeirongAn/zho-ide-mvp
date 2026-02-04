/**
 * TaskScheduler - 任务调度器
 */

import { injectable, inject } from '@theia/core/shared/inversify';
import { Emitter, Event } from '@theia/core/lib/common';
import { Task, TaskResult } from '../connector/types';
import { ConnectorManager } from '../connector/connector-manager';
import { TaskQueue } from './task-queue';
import { ConflictDetector } from './conflict-detector';
import {
    ITaskScheduler,
    QueuedTask,
    TaskHandle,
    SchedulingStrategy,
    HistoryOptions,
    SchedulerStats,
    SchedulerConfig,
    SchedulerContext,
    Conflict,
    DEFAULT_SCHEDULER_CONFIG
} from './types';

/**
 * 任务调度器实现
 */
@injectable()
export class TaskScheduler implements ITaskScheduler {

    private queue: TaskQueue;
    private conflictDetector: ConflictDetector;
    private config: SchedulerConfig;

    // 运行状态
    private running: Map<string, Task> = new Map();
    private taskPromises: Map<string, { resolve: (r: TaskResult) => void; reject: (e: Error) => void }> = new Map();
    private history: TaskResult[] = [];
    private resourceUsage: Map<string, string[]> = new Map();
    private connectorLoad: Map<string, number> = new Map();

    // 统计
    private stats = {
        completedCount: 0,
        failedCount: 0,
        totalWaitTime: 0,
        totalExecutionTime: 0
    };

    // 调度循环
    private scheduleTimer?: NodeJS.Timeout;
    private isProcessing = false;

    // 事件发射器
    private readonly taskQueuedEmitter = new Emitter<QueuedTask>();
    private readonly taskStartedEmitter = new Emitter<Task>();
    private readonly taskCompletedEmitter = new Emitter<TaskResult>();
    private readonly taskFailedEmitter = new Emitter<TaskResult>();
    private readonly conflictDetectedEmitter = new Emitter<Conflict>();

    readonly onTaskQueued: Event<QueuedTask> = this.taskQueuedEmitter.event;
    readonly onTaskStarted: Event<Task> = this.taskStartedEmitter.event;
    readonly onTaskCompleted: Event<TaskResult> = this.taskCompletedEmitter.event;
    readonly onTaskFailed: Event<TaskResult> = this.taskFailedEmitter.event;
    readonly onConflictDetected: Event<Conflict> = this.conflictDetectedEmitter.event;

    // 依赖注入
    @inject(ConnectorManager)
    private connectorManager!: ConnectorManager;

    constructor(config?: Partial<SchedulerConfig>) {
        this.config = { ...DEFAULT_SCHEDULER_CONFIG, ...config };
        this.queue = new TaskQueue(this.config.defaultStrategy);
        this.conflictDetector = new ConflictDetector();
        
        // 启动调度循环
        this.startScheduleLoop();
    }

    // ===== 任务提交 =====

    async submit(task: Task): Promise<TaskHandle> {
        // 生成任务 ID（如果没有）
        if (!task.id) {
            task.id = this.generateTaskId();
        }

        // 设置默认值
        task.priority = task.priority ?? 5;
        task.timeout = task.timeout ?? this.config.defaultTimeout;
        task.createdAt = task.createdAt ?? Date.now();

        // 检测冲突
        const context = this.getContext();
        const conflicts = this.conflictDetector.detect(task, context);
        
        for (const conflict of conflicts) {
            this.conflictDetectedEmitter.fire(conflict);
        }

        // 入队
        const queuedTask = this.queue.enqueue(task, this.config.defaultMaxRetries);
        console.log(`[Scheduler] Task queued: ${task.id} (${task.type}), position: ${queuedTask.position}`);
        this.taskQueuedEmitter.fire(queuedTask);

        // 创建 Promise
        const handle = this.createTaskHandle(task.id);

        // 触发调度
        this.scheduleNext();

        return handle;
    }

    async submitBatch(tasks: Task[]): Promise<TaskHandle[]> {
        const handles: TaskHandle[] = [];
        
        for (const task of tasks) {
            const handle = await this.submit(task);
            handles.push(handle);
        }

        return handles;
    }

    // ===== 任务控制 =====

    async cancel(taskId: string): Promise<void> {
        // 从队列中移除
        const queued = this.queue.remove(taskId);
        if (queued) {
            console.log(`[Scheduler] Task cancelled from queue: ${taskId}`);
            this.rejectTask(taskId, new Error('Task cancelled'));
            return;
        }

        // 取消正在执行的任务
        const running = this.running.get(taskId);
        if (running) {
            const connector = this.connectorManager.get(running.targetConnectorId || '');
            if (connector) {
                await connector.cancel(taskId);
            }
            this.completeTask(taskId, {
                taskId,
                status: 'cancelled',
                success: false,
                error: 'Task cancelled',
                startedAt: running.createdAt,
                completedAt: Date.now(),
                durationMs: Date.now() - running.createdAt
            });
        }
    }

    async pause(taskId: string): Promise<void> {
        // 暂停实现 - 从队列中移除但保留
        const queued = this.queue.remove(taskId);
        if (queued) {
            queued.metadata = { ...queued.metadata, paused: true };
            console.log(`[Scheduler] Task paused: ${taskId}`);
        }
    }

    async resume(taskId: string): Promise<void> {
        // 恢复实现 - 重新入队
        // 需要保存暂停的任务状态
        console.log(`[Scheduler] Task resume not fully implemented: ${taskId}`);
    }

    async retry(taskId: string): Promise<TaskHandle> {
        // 从历史中找到失败的任务
        const failedResult = this.history.find(r => r.taskId === taskId && !r.success);
        if (!failedResult) {
            throw new Error(`Task not found or not failed: ${taskId}`);
        }

        // 重新提交
        const newTask: Task = {
            id: this.generateTaskId(),
            type: (failedResult as any).type || 'unknown',
            name: (failedResult as any).name || 'Retry',
            params: (failedResult as any).params || {},
            priority: (failedResult as any).priority || 5,
            createdAt: Date.now(),
            metadata: { retryOf: taskId }
        };

        return this.submit(newTask);
    }

    setPriority(taskId: string, priority: number): void {
        this.queue.updatePriority(taskId, priority);
        console.log(`[Scheduler] Task priority updated: ${taskId} -> ${priority}`);
    }

    // ===== 调度策略 =====

    setStrategy(strategy: SchedulingStrategy): void {
        this.queue.setStrategy(strategy);
        console.log(`[Scheduler] Strategy changed to: ${strategy}`);
    }

    getStrategy(): SchedulingStrategy {
        return this.queue.getStrategy();
    }

    // ===== 监控 =====

    getQueue(): QueuedTask[] {
        return this.queue.getAll();
    }

    getRunning(): Task[] {
        return Array.from(this.running.values());
    }

    getHistory(options?: HistoryOptions): TaskResult[] {
        let results = [...this.history];

        if (options) {
            if (options.status) {
                const statuses = Array.isArray(options.status) ? options.status : [options.status];
                results = results.filter(r => statuses.includes(r.status));
            }

            if (options.taskType) {
                results = results.filter(r => (r as any).type === options.taskType);
            }

            if (options.fromTime) {
                results = results.filter(r => r.completedAt >= options.fromTime!);
            }

            if (options.toTime) {
                results = results.filter(r => r.completedAt <= options.toTime!);
            }

            if (options.offset) {
                results = results.slice(options.offset);
            }

            if (options.limit) {
                results = results.slice(0, options.limit);
            }
        }

        return results;
    }

    getStats(): SchedulerStats {
        const completed = this.stats.completedCount;
        const failed = this.stats.failedCount;
        const total = completed + failed;

        return {
            queueLength: this.queue.length,
            runningCount: this.running.size,
            completedCount: completed,
            failedCount: failed,
            avgWaitTime: total > 0 ? this.stats.totalWaitTime / total : 0,
            avgExecutionTime: total > 0 ? this.stats.totalExecutionTime / total : 0,
            successRate: total > 0 ? completed / total : 0
        };
    }

    // ===== 私有方法 =====

    private startScheduleLoop(): void {
        // 每 100ms 检查一次是否有任务可以执行
        this.scheduleTimer = setInterval(() => {
            this.scheduleNext();
        }, 100);
    }

    private stopScheduleLoop(): void {
        if (this.scheduleTimer) {
            clearInterval(this.scheduleTimer);
            this.scheduleTimer = undefined;
        }
    }

    private async scheduleNext(): Promise<void> {
        if (this.isProcessing) {
            return;
        }

        this.isProcessing = true;

        try {
            while (this.canScheduleMore()) {
                const task = this.queue.peek();
                if (!task) {
                    break;
                }

                // 检查是否可以执行
                const context = this.getContext();
                const { canExecute, conflicts } = this.conflictDetector.canExecuteNow(task, context);

                if (!canExecute) {
                    // 有阻塞性冲突，发送事件并跳过
                    for (const conflict of conflicts) {
                        this.conflictDetectedEmitter.fire(conflict);
                    }
                    break;
                }

                // 出队并执行
                const queuedTask = this.queue.dequeue();
                if (queuedTask) {
                    await this.executeTask(queuedTask);
                }
            }
        } finally {
            this.isProcessing = false;
        }
    }

    private canScheduleMore(): boolean {
        return this.running.size < this.config.maxConcurrent && !this.queue.isEmpty();
    }

    private async executeTask(task: QueuedTask): Promise<void> {
        // 选择 Connector
        const connector = this.connectorManager.selectBest(task);
        if (!connector) {
            console.error(`[Scheduler] No connector available for task: ${task.id}`);
            this.completeTask(task.id, {
                taskId: task.id,
                status: 'failed',
                success: false,
                error: 'No connector available',
                startedAt: Date.now(),
                completedAt: Date.now(),
                durationMs: 0
            });
            return;
        }

        // 更新运行状态
        task.targetConnectorId = connector.id;
        this.running.set(task.id, task);
        this.updateConnectorLoad(connector.id, 1);

        console.log(`[Scheduler] Task started: ${task.id} on ${connector.id}`);
        this.taskStartedEmitter.fire(task);

        // 执行任务
        try {
            const result = await connector.execute(task);
            this.completeTask(task.id, result);
        } catch (error) {
            this.completeTask(task.id, {
                taskId: task.id,
                status: 'failed',
                success: false,
                error: error instanceof Error ? error.message : String(error),
                startedAt: task.createdAt,
                completedAt: Date.now(),
                durationMs: Date.now() - task.createdAt
            });
        }
    }

    private completeTask(taskId: string, result: TaskResult): void {
        const task = this.running.get(taskId);
        if (task) {
            this.running.delete(taskId);
            if (task.targetConnectorId) {
                this.updateConnectorLoad(task.targetConnectorId, -1);
            }
        }

        // 更新统计
        if (result.success) {
            this.stats.completedCount++;
            this.taskCompletedEmitter.fire(result);
        } else {
            this.stats.failedCount++;
            this.taskFailedEmitter.fire(result);
        }
        this.stats.totalExecutionTime += result.durationMs;

        // 添加到历史
        this.history.unshift(result);
        if (this.history.length > this.config.historyLimit) {
            this.history.pop();
        }

        // 解析 Promise
        const promise = this.taskPromises.get(taskId);
        if (promise) {
            if (result.success) {
                promise.resolve(result);
            } else {
                promise.reject(new Error(result.error || 'Task failed'));
            }
            this.taskPromises.delete(taskId);
        }

        console.log(`[Scheduler] Task ${result.success ? 'completed' : 'failed'}: ${taskId}`);
    }

    private rejectTask(taskId: string, error: Error): void {
        const promise = this.taskPromises.get(taskId);
        if (promise) {
            promise.reject(error);
            this.taskPromises.delete(taskId);
        }
    }

    private createTaskHandle(taskId: string): TaskHandle {
        let resolveFunc: (r: TaskResult) => void;
        let rejectFunc: (e: Error) => void;

        const promise = new Promise<TaskResult>((resolve, reject) => {
            resolveFunc = resolve;
            rejectFunc = reject;
        });

        this.taskPromises.set(taskId, { resolve: resolveFunc!, reject: rejectFunc! });

        return {
            taskId,
            promise,
            cancel: () => this.cancel(taskId),
            getStatus: () => {
                if (this.running.has(taskId)) return 'running';
                if (this.queue.get(taskId)) return 'pending';
                const result = this.history.find(r => r.taskId === taskId);
                return result?.status || 'pending';
            }
        };
    }

    private getContext(): SchedulerContext {
        return {
            queue: this.queue.getAll(),
            running: this.running,
            resourceUsage: this.resourceUsage,
            connectorLoad: this.connectorLoad
        };
    }

    private updateConnectorLoad(connectorId: string, delta: number): void {
        const current = this.connectorLoad.get(connectorId) || 0;
        this.connectorLoad.set(connectorId, Math.max(0, current + delta));
    }

    private generateTaskId(): string {
        return `task-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
    }

    dispose(): void {
        this.stopScheduleLoop();
        this.taskQueuedEmitter.dispose();
        this.taskStartedEmitter.dispose();
        this.taskCompletedEmitter.dispose();
        this.taskFailedEmitter.dispose();
        this.conflictDetectedEmitter.dispose();
    }
}
