/**
 * Central Registry 类型定义
 */

import { Event } from '@theia/core/lib/common';

/**
 * 资源类型
 */
export type ResourceType = 'connector' | 'device' | 'service' | 'model' | 'scene';

/**
 * 资源状态
 */
export type ResourceStatus = 'online' | 'offline' | 'error' | 'unknown';

/**
 * 资源元数据
 */
export interface ResourceMetadata {
    /** 版本 */
    version?: string;
    /** 标签 */
    tags?: string[];
    /** 位置信息 */
    location?: {
        x: number;
        y: number;
        z: number;
    };
    /** 能力列表 */
    capabilities?: string[];
    /** 自定义属性 */
    [key: string]: any;
}

/**
 * 资源定义
 */
export interface Resource {
    /** 资源唯一 ID */
    id: string;
    /** 资源类型 */
    type: ResourceType;
    /** 资源名称 */
    name: string;
    /** 描述 */
    description?: string;
    /** 状态 */
    status: ResourceStatus;
    /** 元数据 */
    metadata: ResourceMetadata;
    /** 注册时间 */
    registeredAt: number;
    /** 最后心跳时间 */
    lastHeartbeat: number;
    /** 最后更新时间 */
    updatedAt: number;
    /** 父资源 ID */
    parentId?: string;
    /** 子资源 ID 列表 */
    childIds?: string[];
}

/**
 * 资源过滤器
 */
export interface ResourceFilter {
    /** 按类型过滤 */
    type?: ResourceType | ResourceType[];
    /** 按状态过滤 */
    status?: ResourceStatus | ResourceStatus[];
    /** 按标签过滤 (全部匹配) */
    tags?: string[];
    /** 按标签过滤 (任意匹配) */
    anyTags?: string[];
    /** 按能力过滤 */
    capabilities?: string[];
    /** 按名称模糊匹配 */
    namePattern?: string;
    /** 按父资源 ID 过滤 */
    parentId?: string;
    /** 自定义过滤函数 */
    predicate?: (resource: Resource) => boolean;
}

/**
 * 资源事件
 */
export interface ResourceEvent {
    /** 事件类型 */
    type: 'registered' | 'unregistered' | 'updated' | 'statusChanged';
    /** 资源 */
    resource: Resource;
    /** 旧值 (更新时) */
    oldValue?: Partial<Resource>;
    /** 时间戳 */
    timestamp: number;
}

/**
 * Central Registry 接口
 */
export interface ICentralRegistry {
    // ===== 资源管理 =====
    
    /**
     * 注册资源
     */
    register(resource: Omit<Resource, 'registeredAt' | 'lastHeartbeat' | 'updatedAt'>): Promise<string>;
    
    /**
     * 注销资源
     */
    unregister(resourceId: string): Promise<void>;
    
    /**
     * 更新资源
     */
    update(resourceId: string, updates: Partial<Resource>): Promise<void>;
    
    /**
     * 更新心跳
     */
    heartbeat(resourceId: string): Promise<void>;

    // ===== 资源查询 =====
    
    /**
     * 获取所有资源
     */
    getAll(): Resource[];
    
    /**
     * 按 ID 获取资源
     */
    getById(id: string): Resource | undefined;
    
    /**
     * 按条件查询资源
     */
    query(filter: ResourceFilter): Resource[];
    
    /**
     * 按类型获取资源
     */
    getByType(type: ResourceType): Resource[];
    
    /**
     * 获取在线资源
     */
    getOnline(): Resource[];

    // ===== 分类快捷查询 =====
    
    /**
     * 获取所有设备
     */
    getDevices(): Resource[];
    
    /**
     * 获取所有服务
     */
    getServices(): Resource[];
    
    /**
     * 获取所有连接器
     */
    getConnectors(): Resource[];

    // ===== 统计信息 =====
    
    /**
     * 获取统计摘要
     */
    getStats(): RegistryStats;

    // ===== 事件 =====
    
    /** 资源注册事件 */
    readonly onResourceRegistered: Event<Resource>;
    
    /** 资源注销事件 */
    readonly onResourceUnregistered: Event<string>;
    
    /** 资源更新事件 */
    readonly onResourceUpdated: Event<ResourceEvent>;
    
    /** 资源状态变化事件 */
    readonly onResourceStatusChanged: Event<{ resourceId: string; oldStatus: ResourceStatus; newStatus: ResourceStatus }>;
}

/**
 * Registry 统计信息
 */
export interface RegistryStats {
    /** 总资源数 */
    total: number;
    /** 按类型统计 */
    byType: Record<ResourceType, number>;
    /** 按状态统计 */
    byStatus: Record<ResourceStatus, number>;
    /** 在线率 */
    onlineRate: number;
}

/**
 * 心跳配置
 */
export interface HeartbeatConfig {
    /** 心跳超时时间 (ms) */
    timeout: number;
    /** 检查间隔 (ms) */
    checkInterval: number;
}

/**
 * 默认心跳配置
 */
export const DEFAULT_HEARTBEAT_CONFIG: HeartbeatConfig = {
    timeout: 30000,      // 30 秒无心跳视为离线
    checkInterval: 10000  // 每 10 秒检查一次
};
