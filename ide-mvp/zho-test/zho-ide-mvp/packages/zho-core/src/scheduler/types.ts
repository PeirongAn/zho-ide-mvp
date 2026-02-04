/**
 * Task Scheduler 类型定义
 */

import { Event } from '@theia/core/lib/common';
import { Task, TaskResult, TaskStatus } from '../connector/types';

/**
 * 调度策略
 */
export type SchedulingStrategy = 'fifo' | 'priority' | 'round-robin' | 'load-balance';

/**
 * 队列中的任务
 */
export interface QueuedTask extends Task {
    /** 入队时间 */
    queuedAt: number;
    /** 队列位置 */
    position: number;
    /** 预计等待时间 (ms) */
    estimatedWait: number;
    /** 重试次数 */
    retryCount: number;
    /** 最大重试次数 */
    maxRetries: number;
}

/**
 * 任务句柄
 */
export interface TaskHandle {
    /** 任务 ID */
    taskId: string;
    /** 任务完成 Promise */
    promise: Promise<TaskResult>;
    /** 取消任务 */
    cancel(): Promise<void>;
    /** 获取状态 */
    getStatus(): TaskStatus;
}

/**
 * 历史查询选项
 */
export interface HistoryOptions {
    /** 限制数量 */
    limit?: number;
    /** 偏移量 */
    offset?: number;
    /** 按状态过滤 */
    status?: TaskStatus | TaskStatus[];
    /** 按类型过滤 */
    taskType?: string;
    /** 时间范围 - 开始 */
    fromTime?: number;
    /** 时间范围 - 结束 */
    toTime?: number;
}

/**
 * 冲突类型
 */
export type ConflictType = 'resource' | 'time' | 'dependency' | 'capacity';

/**
 * 冲突信息
 */
export interface Conflict {
    /** 冲突类型 */
    type: ConflictType;
    /** 任务 ID */
    taskId: string;
    /** 冲突的任务 ID */
    conflictingTaskId?: string;
    /** 冲突的资源 ID */
    resourceId?: string;
    /** 冲突描述 */
    message: string;
    /** 是否可解决 */
    resolvable: boolean;
    /** 预计解决时间 (ms) */
    estimatedResolutionTime?: number;
}

/**
 * 解决策略
 */
export type ResolveStrategy = 'wait' | 'cancel' | 'reschedule' | 'force';

/**
 * 解决选项
 */
export interface ResolveOptions {
    /** 解决策略 */
    strategy: ResolveStrategy;
    /** 超时时间 */
    timeout?: number;
    /** 重调度延迟 */
    rescheduleDelay?: number;
}

/**
 * 解决结果
 */
export interface ResolutionResult {
    /** 是否已解决 */
    resolved: boolean;
    /** 采取的动作 */
    action: 'queued' | 'cancelled' | 'rescheduled' | 'forced' | 'failed';
    /** 消息 */
    message?: string;
    /** 新的预计执行时间 */
    newScheduledTime?: number;
}

/**
 * 调度器上下文
 */
export interface SchedulerContext {
    /** 当前队列 */
    queue: QueuedTask[];
    /** 正在执行的任务 */
    running: Map<string, Task>;
    /** 资源占用情况 */
    resourceUsage: Map<string, string[]>;  // resourceId -> taskIds
    /** Connector 负载 */
    connectorLoad: Map<string, number>;    // connectorId -> runningTaskCount
}

/**
 * 调度器配置
 */
export interface SchedulerConfig {
    /** 默认策略 */
    defaultStrategy: SchedulingStrategy;
    /** 最大并发任务数 */
    maxConcurrent: number;
    /** 每个 Connector 最大并发 */
    maxConcurrentPerConnector: number;
    /** 默认任务超时 */
    defaultTimeout: number;
    /** 默认最大重试次数 */
    defaultMaxRetries: number;
    /** 重试延迟 */
    retryDelay: number;
    /** 历史记录保留数量 */
    historyLimit: number;
}

/**
 * 默认调度器配置
 */
export const DEFAULT_SCHEDULER_CONFIG: SchedulerConfig = {
    defaultStrategy: 'priority',
    maxConcurrent: 10,
    maxConcurrentPerConnector: 3,
    defaultTimeout: 60000,      // 60 秒
    defaultMaxRetries: 3,
    retryDelay: 1000,           // 1 秒
    historyLimit: 1000
};

/**
 * 任务调度器接口
 */
export interface ITaskScheduler {
    // ===== 任务提交 =====
    
    /** 提交单个任务 */
    submit(task: Task): Promise<TaskHandle>;
    
    /** 批量提交任务 */
    submitBatch(tasks: Task[]): Promise<TaskHandle[]>;

    // ===== 任务控制 =====
    
    /** 取消任务 */
    cancel(taskId: string): Promise<void>;
    
    /** 暂停任务 */
    pause(taskId: string): Promise<void>;
    
    /** 恢复任务 */
    resume(taskId: string): Promise<void>;
    
    /** 重试任务 */
    retry(taskId: string): Promise<TaskHandle>;
    
    /** 设置优先级 */
    setPriority(taskId: string, priority: number): void;

    // ===== 调度策略 =====
    
    /** 设置调度策略 */
    setStrategy(strategy: SchedulingStrategy): void;
    
    /** 获取当前策略 */
    getStrategy(): SchedulingStrategy;

    // ===== 监控 =====
    
    /** 获取队列中的任务 */
    getQueue(): QueuedTask[];
    
    /** 获取正在执行的任务 */
    getRunning(): Task[];
    
    /** 获取历史记录 */
    getHistory(options?: HistoryOptions): TaskResult[];
    
    /** 获取统计信息 */
    getStats(): SchedulerStats;

    // ===== 事件 =====
    
    /** 任务入队事件 */
    readonly onTaskQueued: Event<QueuedTask>;
    
    /** 任务开始事件 */
    readonly onTaskStarted: Event<Task>;
    
    /** 任务完成事件 */
    readonly onTaskCompleted: Event<TaskResult>;
    
    /** 任务失败事件 */
    readonly onTaskFailed: Event<TaskResult>;
    
    /** 冲突检测事件 */
    readonly onConflictDetected: Event<Conflict>;
}

/**
 * 调度器统计信息
 */
export interface SchedulerStats {
    /** 队列长度 */
    queueLength: number;
    /** 正在执行数 */
    runningCount: number;
    /** 已完成数 */
    completedCount: number;
    /** 失败数 */
    failedCount: number;
    /** 平均等待时间 */
    avgWaitTime: number;
    /** 平均执行时间 */
    avgExecutionTime: number;
    /** 成功率 */
    successRate: number;
}

/**
 * 冲突检测器接口
 */
export interface IConflictDetector {
    /** 检测冲突 */
    detect(task: Task, context: SchedulerContext): Conflict[];
    
    /** 检查是否可以立即执行 */
    canExecuteNow(task: Task, context: SchedulerContext): { canExecute: boolean; conflicts: Conflict[] };
    
    /** 估算等待时间 */
    estimateWaitTime(task: Task, context: SchedulerContext): number;
}

/**
 * 冲突解决器接口
 */
export interface IConflictResolver {
    /** 解决冲突 */
    resolve(conflict: Conflict, options: ResolveOptions): Promise<ResolutionResult>;
    
    /** 获取推荐策略 */
    suggestStrategy(conflict: Conflict): ResolveStrategy;
}
