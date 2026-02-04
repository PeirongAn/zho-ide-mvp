/**
 * IDE Connector 类型定义
 */

import { Event } from '@theia/core/lib/common';

/**
 * Connector 类型
 */
export type ConnectorType = 'deveco' | 'ue5' | 'coze' | 'zenoh' | 'ollama' | 'custom';

/**
 * Connector 状态
 */
export type ConnectorStatus = 'disconnected' | 'connecting' | 'connected' | 'error';

/**
 * 能力定义
 */
export interface Capability {
    /** 能力 ID */
    id: string;
    /** 能力名称 */
    name: string;
    /** 支持的任务类型 */
    taskTypes: string[];
    /** 执行优先级 (越高越优先) */
    priority: number;
    /** 描述 */
    description?: string;
}

/**
 * 健康检查结果
 */
export interface HealthCheckResult {
    healthy: boolean;
    latencyMs: number;
    message?: string;
    details?: Record<string, any>;
}

/**
 * 任务定义
 */
export interface Task {
    /** 任务 ID */
    id: string;
    /** 任务类型 */
    type: string;
    /** 任务名称 */
    name: string;
    /** 目标 Connector ID (可选，自动路由时为空) */
    targetConnectorId?: string;
    /** 任务参数 */
    params: Record<string, any>;
    /** 优先级 */
    priority: number;
    /** 超时时间 (ms) */
    timeout?: number;
    /** 创建时间 */
    createdAt: number;
    /** 元数据 */
    metadata?: Record<string, any>;
}

/**
 * 任务状态
 */
export type TaskStatus = 'pending' | 'running' | 'completed' | 'failed' | 'cancelled';

/**
 * 任务进度
 */
export interface TaskProgress {
    taskId: string;
    status: TaskStatus;
    progress: number;  // 0-100
    message?: string;
    updatedAt: number;
}

/**
 * 任务结果
 */
export interface TaskResult {
    taskId: string;
    status: TaskStatus;
    success: boolean;
    data?: any;
    error?: string;
    startedAt: number;
    completedAt: number;
    durationMs: number;
}

/**
 * IDE Connector 接口
 */
export interface IIDEConnector {
    // ===== 标识 =====
    
    /** Connector 唯一 ID */
    readonly id: string;
    
    /** Connector 类型 */
    readonly type: ConnectorType;
    
    /** Connector 名称 */
    readonly name: string;
    
    /** 描述 */
    readonly description: string;

    // ===== 状态 =====
    
    /** 当前状态 */
    readonly status: ConnectorStatus;
    
    /** 支持的能力列表 */
    readonly capabilities: Capability[];
    
    /** 最后健康检查时间 */
    readonly lastHealthCheck: number;

    // ===== 生命周期 =====
    
    /**
     * 连接到目标系统
     */
    connect(): Promise<void>;
    
    /**
     * 断开连接
     */
    disconnect(): Promise<void>;
    
    /**
     * 健康检查
     */
    healthCheck(): Promise<HealthCheckResult>;

    // ===== 任务执行 =====
    
    /**
     * 检查是否可以执行指定任务
     */
    canExecute(task: Task): boolean;
    
    /**
     * 执行任务
     */
    execute(task: Task): Promise<TaskResult>;
    
    /**
     * 取消任务
     */
    cancel(taskId: string): Promise<void>;
    
    /**
     * 获取正在执行的任务列表
     */
    getRunningTasks(): Task[];

    // ===== 事件 =====
    
    /** 状态变化事件 */
    readonly onStatusChange: Event<ConnectorStatus>;
    
    /** 任务进度事件 */
    readonly onTaskProgress: Event<TaskProgress>;
}

/**
 * Connector 配置
 */
export interface ConnectorConfig {
    /** 是否自动连接 */
    autoConnect: boolean;
    /** 重连间隔 (ms) */
    reconnectInterval: number;
    /** 健康检查间隔 (ms) */
    healthCheckInterval: number;
    /** 连接超时 (ms) */
    connectTimeout: number;
}

/**
 * 默认配置
 */
export const DEFAULT_CONNECTOR_CONFIG: ConnectorConfig = {
    autoConnect: true,
    reconnectInterval: 5000,
    healthCheckInterval: 30000,
    connectTimeout: 10000,
};
