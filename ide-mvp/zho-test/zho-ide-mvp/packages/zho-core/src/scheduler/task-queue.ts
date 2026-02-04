/**
 * TaskQueue - 任务队列管理
 */

import { QueuedTask, SchedulingStrategy } from './types';
import { Task } from '../connector/types';

/**
 * 任务队列
 * 支持多种调度策略的优先级队列
 */
export class TaskQueue {
    private queue: QueuedTask[] = [];
    private strategy: SchedulingStrategy = 'priority';

    constructor(strategy?: SchedulingStrategy) {
        if (strategy) {
            this.strategy = strategy;
        }
    }

    /**
     * 设置调度策略
     */
    setStrategy(strategy: SchedulingStrategy): void {
        this.strategy = strategy;
        this.reorder();
    }

    /**
     * 获取当前策略
     */
    getStrategy(): SchedulingStrategy {
        return this.strategy;
    }

    /**
     * 入队
     */
    enqueue(task: Task, maxRetries: number = 3): QueuedTask {
        const queuedTask: QueuedTask = {
            ...task,
            queuedAt: Date.now(),
            position: this.queue.length,
            estimatedWait: this.estimateWaitTime(),
            retryCount: 0,
            maxRetries
        };

        this.queue.push(queuedTask);
        this.reorder();
        this.updatePositions();

        return queuedTask;
    }

    /**
     * 出队 - 获取下一个要执行的任务
     */
    dequeue(): QueuedTask | undefined {
        if (this.queue.length === 0) {
            return undefined;
        }

        const task = this.queue.shift();
        this.updatePositions();
        return task;
    }

    /**
     * 查看队首任务（不移除）
     */
    peek(): QueuedTask | undefined {
        return this.queue[0];
    }

    /**
     * 移除指定任务
     */
    remove(taskId: string): QueuedTask | undefined {
        const index = this.queue.findIndex(t => t.id === taskId);
        if (index === -1) {
            return undefined;
        }

        const [removed] = this.queue.splice(index, 1);
        this.updatePositions();
        return removed;
    }

    /**
     * 获取指定任务
     */
    get(taskId: string): QueuedTask | undefined {
        return this.queue.find(t => t.id === taskId);
    }

    /**
     * 更新任务优先级
     */
    updatePriority(taskId: string, priority: number): boolean {
        const task = this.queue.find(t => t.id === taskId);
        if (!task) {
            return false;
        }

        task.priority = priority;
        this.reorder();
        this.updatePositions();
        return true;
    }

    /**
     * 增加重试计数
     */
    incrementRetry(taskId: string): boolean {
        const task = this.queue.find(t => t.id === taskId);
        if (!task) {
            return false;
        }

        task.retryCount++;
        return task.retryCount <= task.maxRetries;
    }

    /**
     * 获取队列长度
     */
    get length(): number {
        return this.queue.length;
    }

    /**
     * 队列是否为空
     */
    isEmpty(): boolean {
        return this.queue.length === 0;
    }

    /**
     * 获取所有任务
     */
    getAll(): QueuedTask[] {
        return [...this.queue];
    }

    /**
     * 清空队列
     */
    clear(): QueuedTask[] {
        const tasks = [...this.queue];
        this.queue = [];
        return tasks;
    }

    /**
     * 按任务类型过滤
     */
    filterByType(taskType: string): QueuedTask[] {
        return this.queue.filter(t => t.type === taskType);
    }

    /**
     * 按目标 Connector 过滤
     */
    filterByConnector(connectorId: string): QueuedTask[] {
        return this.queue.filter(t => t.targetConnectorId === connectorId);
    }

    // ===== 私有方法 =====

    /**
     * 根据策略重新排序
     */
    private reorder(): void {
        switch (this.strategy) {
            case 'fifo':
                // FIFO - 按入队时间排序
                this.queue.sort((a, b) => a.queuedAt - b.queuedAt);
                break;

            case 'priority':
                // 优先级 - 按优先级降序，同优先级按入队时间
                this.queue.sort((a, b) => {
                    if (b.priority !== a.priority) {
                        return b.priority - a.priority;
                    }
                    return a.queuedAt - b.queuedAt;
                });
                break;

            case 'round-robin':
                // 轮询 - 按 Connector 分组交替
                this.reorderRoundRobin();
                break;

            case 'load-balance':
                // 负载均衡 - 优先选择负载低的 Connector 的任务
                // 这需要外部负载信息，暂时使用优先级策略
                this.queue.sort((a, b) => {
                    if (b.priority !== a.priority) {
                        return b.priority - a.priority;
                    }
                    return a.queuedAt - b.queuedAt;
                });
                break;
        }
    }

    /**
     * 轮询排序
     */
    private reorderRoundRobin(): void {
        // 按 Connector 分组
        const groups = new Map<string, QueuedTask[]>();
        
        for (const task of this.queue) {
            const key = task.targetConnectorId || '_unassigned';
            if (!groups.has(key)) {
                groups.set(key, []);
            }
            groups.get(key)!.push(task);
        }

        // 交替取出
        const result: QueuedTask[] = [];
        const groupArrays = Array.from(groups.values());
        
        let hasMore = true;
        let index = 0;
        
        while (hasMore) {
            hasMore = false;
            for (const group of groupArrays) {
                if (index < group.length) {
                    result.push(group[index]);
                    hasMore = true;
                }
            }
            index++;
        }

        this.queue = result;
    }

    /**
     * 更新位置信息
     */
    private updatePositions(): void {
        const avgExecutionTime = 5000; // 假设平均执行时间 5 秒
        
        for (let i = 0; i < this.queue.length; i++) {
            this.queue[i].position = i;
            this.queue[i].estimatedWait = i * avgExecutionTime;
        }
    }

    /**
     * 估算等待时间
     */
    private estimateWaitTime(): number {
        const avgExecutionTime = 5000;
        return this.queue.length * avgExecutionTime;
    }
}
