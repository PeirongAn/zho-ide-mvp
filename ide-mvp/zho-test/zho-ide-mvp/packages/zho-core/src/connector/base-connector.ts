/**
 * BaseConnector - IDE Connector 抽象基类
 */

import { Emitter, Event } from '@theia/core/lib/common';
import {
    IIDEConnector,
    ConnectorType,
    ConnectorStatus,
    Capability,
    Task,
    TaskResult,
    TaskProgress,
    HealthCheckResult,
    ConnectorConfig,
    DEFAULT_CONNECTOR_CONFIG,
    TaskStatus
} from './types';

/**
 * IDE Connector 抽象基类
 * 提供通用的连接管理、事件处理和任务管理功能
 */
export abstract class BaseConnector implements IIDEConnector {
    
    // ===== 基础属性 =====
    
    abstract readonly id: string;
    abstract readonly type: ConnectorType;
    abstract readonly name: string;
    abstract readonly description: string;
    abstract readonly capabilities: Capability[];

    // ===== 状态管理 =====
    
    protected _status: ConnectorStatus = 'disconnected';
    protected _lastHealthCheck: number = 0;
    protected _config: ConnectorConfig;
    
    protected readonly runningTasks: Map<string, Task> = new Map();
    protected reconnectTimer?: NodeJS.Timeout;
    protected healthCheckTimer?: NodeJS.Timeout;

    // ===== 事件发射器 =====
    
    protected readonly statusChangeEmitter = new Emitter<ConnectorStatus>();
    protected readonly taskProgressEmitter = new Emitter<TaskProgress>();

    readonly onStatusChange: Event<ConnectorStatus> = this.statusChangeEmitter.event;
    readonly onTaskProgress: Event<TaskProgress> = this.taskProgressEmitter.event;

    // ===== 构造函数 =====
    
    constructor(config?: Partial<ConnectorConfig>) {
        this._config = { ...DEFAULT_CONNECTOR_CONFIG, ...config };
    }

    // ===== Getter =====
    
    get status(): ConnectorStatus {
        return this._status;
    }

    get lastHealthCheck(): number {
        return this._lastHealthCheck;
    }

    // ===== 状态管理方法 =====
    
    /**
     * 设置状态并触发事件
     */
    protected setStatus(newStatus: ConnectorStatus): void {
        if (this._status !== newStatus) {
            const oldStatus = this._status;
            this._status = newStatus;
            console.log(`[${this.name}] Status changed: ${oldStatus} -> ${newStatus}`);
            this.statusChangeEmitter.fire(newStatus);
        }
    }

    /**
     * 发送任务进度
     */
    protected emitTaskProgress(taskId: string, status: TaskStatus, progress: number, message?: string): void {
        this.taskProgressEmitter.fire({
            taskId,
            status,
            progress,
            message,
            updatedAt: Date.now()
        });
    }

    // ===== 生命周期方法 =====
    
    /**
     * 连接到目标系统
     */
    async connect(): Promise<void> {
        if (this._status === 'connected' || this._status === 'connecting') {
            console.log(`[${this.name}] Already ${this._status}`);
            return;
        }

        this.setStatus('connecting');
        
        try {
            await this.doConnect();
            this.setStatus('connected');
            this.startHealthCheck();
        } catch (error) {
            console.error(`[${this.name}] Connection failed:`, error);
            this.setStatus('error');
            this.scheduleReconnect();
            throw error;
        }
    }

    /**
     * 断开连接
     */
    async disconnect(): Promise<void> {
        this.stopHealthCheck();
        this.clearReconnectTimer();
        
        if (this._status === 'disconnected') {
            return;
        }

        try {
            await this.doDisconnect();
        } finally {
            this.setStatus('disconnected');
        }
    }

    /**
     * 健康检查
     */
    async healthCheck(): Promise<HealthCheckResult> {
        const startTime = Date.now();
        
        try {
            const result = await this.doHealthCheck();
            this._lastHealthCheck = Date.now();
            
            if (result.healthy && this._status === 'error') {
                this.setStatus('connected');
            } else if (!result.healthy && this._status === 'connected') {
                this.setStatus('error');
            }
            
            return {
                ...result,
                latencyMs: Date.now() - startTime
            };
        } catch (error) {
            this._lastHealthCheck = Date.now();
            this.setStatus('error');
            
            return {
                healthy: false,
                latencyMs: Date.now() - startTime,
                message: error instanceof Error ? error.message : String(error)
            };
        }
    }

    // ===== 任务执行方法 =====
    
    /**
     * 检查是否可以执行任务
     */
    canExecute(task: Task): boolean {
        if (this._status !== 'connected') {
            return false;
        }
        
        return this.capabilities.some(cap => 
            cap.taskTypes.includes(task.type)
        );
    }

    /**
     * 执行任务
     */
    async execute(task: Task): Promise<TaskResult> {
        if (!this.canExecute(task)) {
            return {
                taskId: task.id,
                status: 'failed',
                success: false,
                error: `Cannot execute task type: ${task.type}`,
                startedAt: Date.now(),
                completedAt: Date.now(),
                durationMs: 0
            };
        }

        const startedAt = Date.now();
        this.runningTasks.set(task.id, task);
        this.emitTaskProgress(task.id, 'running', 0, 'Task started');

        try {
            const result = await this.doExecute(task);
            const completedAt = Date.now();
            
            this.runningTasks.delete(task.id);
            this.emitTaskProgress(task.id, result.success ? 'completed' : 'failed', 100);
            
            return {
                ...result,
                taskId: task.id,
                startedAt,
                completedAt,
                durationMs: completedAt - startedAt
            };
        } catch (error) {
            const completedAt = Date.now();
            this.runningTasks.delete(task.id);
            this.emitTaskProgress(task.id, 'failed', 0, String(error));
            
            return {
                taskId: task.id,
                status: 'failed',
                success: false,
                error: error instanceof Error ? error.message : String(error),
                startedAt,
                completedAt,
                durationMs: completedAt - startedAt
            };
        }
    }

    /**
     * 取消任务
     */
    async cancel(taskId: string): Promise<void> {
        const task = this.runningTasks.get(taskId);
        if (!task) {
            console.warn(`[${this.name}] Task not found: ${taskId}`);
            return;
        }

        try {
            await this.doCancel(taskId);
            this.runningTasks.delete(taskId);
            this.emitTaskProgress(taskId, 'cancelled', 0, 'Task cancelled');
        } catch (error) {
            console.error(`[${this.name}] Failed to cancel task ${taskId}:`, error);
            throw error;
        }
    }

    /**
     * 获取正在执行的任务
     */
    getRunningTasks(): Task[] {
        return Array.from(this.runningTasks.values());
    }

    // ===== 定时器管理 =====
    
    protected startHealthCheck(): void {
        this.stopHealthCheck();
        this.healthCheckTimer = setInterval(() => {
            this.healthCheck().catch(console.error);
        }, this._config.healthCheckInterval);
    }

    protected stopHealthCheck(): void {
        if (this.healthCheckTimer) {
            clearInterval(this.healthCheckTimer);
            this.healthCheckTimer = undefined;
        }
    }

    protected scheduleReconnect(): void {
        this.clearReconnectTimer();
        if (this._config.autoConnect) {
            this.reconnectTimer = setTimeout(() => {
                console.log(`[${this.name}] Attempting to reconnect...`);
                this.connect().catch(console.error);
            }, this._config.reconnectInterval);
        }
    }

    protected clearReconnectTimer(): void {
        if (this.reconnectTimer) {
            clearTimeout(this.reconnectTimer);
            this.reconnectTimer = undefined;
        }
    }

    // ===== 抽象方法 - 子类实现 =====
    
    /**
     * 执行实际的连接逻辑
     */
    protected abstract doConnect(): Promise<void>;
    
    /**
     * 执行实际的断开逻辑
     */
    protected abstract doDisconnect(): Promise<void>;
    
    /**
     * 执行实际的健康检查
     */
    protected abstract doHealthCheck(): Promise<HealthCheckResult>;
    
    /**
     * 执行实际的任务
     */
    protected abstract doExecute(task: Task): Promise<Omit<TaskResult, 'taskId' | 'startedAt' | 'completedAt' | 'durationMs'>>;
    
    /**
     * 执行实际的任务取消
     */
    protected abstract doCancel(taskId: string): Promise<void>;

    // ===== 清理 =====
    
    dispose(): void {
        this.stopHealthCheck();
        this.clearReconnectTimer();
        this.statusChangeEmitter.dispose();
        this.taskProgressEmitter.dispose();
    }
}
