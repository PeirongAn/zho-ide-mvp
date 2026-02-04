/**
 * CentralRegistry - 中央资源注册表
 */

import { injectable } from '@theia/core/shared/inversify';
import { Emitter, Event } from '@theia/core/lib/common';
import {
    ICentralRegistry,
    Resource,
    ResourceType,
    ResourceStatus,
    ResourceFilter,
    ResourceEvent,
    RegistryStats,
    HeartbeatConfig,
    DEFAULT_HEARTBEAT_CONFIG
} from './types';

/**
 * 中央资源注册表实现
 * 统一管理所有资源的注册、发现和生命周期
 */
@injectable()
export class CentralRegistry implements ICentralRegistry {
    
    private resources: Map<string, Resource> = new Map();
    private heartbeatConfig: HeartbeatConfig;
    private heartbeatCheckTimer?: NodeJS.Timeout;

    // ===== 事件发射器 =====
    
    private readonly resourceRegisteredEmitter = new Emitter<Resource>();
    private readonly resourceUnregisteredEmitter = new Emitter<string>();
    private readonly resourceUpdatedEmitter = new Emitter<ResourceEvent>();
    private readonly resourceStatusChangedEmitter = new Emitter<{
        resourceId: string;
        oldStatus: ResourceStatus;
        newStatus: ResourceStatus;
    }>();

    readonly onResourceRegistered: Event<Resource> = this.resourceRegisteredEmitter.event;
    readonly onResourceUnregistered: Event<string> = this.resourceUnregisteredEmitter.event;
    readonly onResourceUpdated: Event<ResourceEvent> = this.resourceUpdatedEmitter.event;
    readonly onResourceStatusChanged = this.resourceStatusChangedEmitter.event;

    constructor(config?: Partial<HeartbeatConfig>) {
        this.heartbeatConfig = { ...DEFAULT_HEARTBEAT_CONFIG, ...config };
        this.startHeartbeatCheck();
    }

    // ===== 资源管理 =====
    
    /**
     * 注册资源
     */
    async register(resourceData: Omit<Resource, 'registeredAt' | 'lastHeartbeat' | 'updatedAt'>): Promise<string> {
        const now = Date.now();
        
        // 检查是否已存在
        if (this.resources.has(resourceData.id)) {
            console.warn(`[Registry] Resource already exists: ${resourceData.id}, updating instead`);
            await this.update(resourceData.id, resourceData);
            return resourceData.id;
        }

        const resource: Resource = {
            ...resourceData,
            registeredAt: now,
            lastHeartbeat: now,
            updatedAt: now
        };

        this.resources.set(resource.id, resource);
        console.log(`[Registry] Registered: ${resource.id} (${resource.type}/${resource.name})`);
        
        this.resourceRegisteredEmitter.fire(resource);
        
        return resource.id;
    }

    /**
     * 注销资源
     */
    async unregister(resourceId: string): Promise<void> {
        const resource = this.resources.get(resourceId);
        if (!resource) {
            console.warn(`[Registry] Resource not found: ${resourceId}`);
            return;
        }

        // 递归注销子资源
        if (resource.childIds && resource.childIds.length > 0) {
            for (const childId of resource.childIds) {
                await this.unregister(childId);
            }
        }

        // 从父资源中移除引用
        if (resource.parentId) {
            const parent = this.resources.get(resource.parentId);
            if (parent && parent.childIds) {
                parent.childIds = parent.childIds.filter(id => id !== resourceId);
            }
        }

        this.resources.delete(resourceId);
        console.log(`[Registry] Unregistered: ${resourceId}`);
        
        this.resourceUnregisteredEmitter.fire(resourceId);
    }

    /**
     * 更新资源
     */
    async update(resourceId: string, updates: Partial<Resource>): Promise<void> {
        const resource = this.resources.get(resourceId);
        if (!resource) {
            throw new Error(`Resource not found: ${resourceId}`);
        }

        const oldValue = { ...resource };
        const oldStatus = resource.status;

        // 应用更新
        Object.assign(resource, updates, { updatedAt: Date.now() });

        // 检查状态变化
        if (updates.status && updates.status !== oldStatus) {
            this.resourceStatusChangedEmitter.fire({
                resourceId,
                oldStatus,
                newStatus: updates.status
            });
        }

        this.resourceUpdatedEmitter.fire({
            type: 'updated',
            resource,
            oldValue,
            timestamp: Date.now()
        });
    }

    /**
     * 更新心跳
     */
    async heartbeat(resourceId: string): Promise<void> {
        const resource = this.resources.get(resourceId);
        if (!resource) {
            console.warn(`[Registry] Heartbeat for unknown resource: ${resourceId}`);
            return;
        }

        const oldStatus = resource.status;
        resource.lastHeartbeat = Date.now();
        
        // 如果之前是离线/错误状态，恢复为在线
        if (oldStatus !== 'online') {
            resource.status = 'online';
            this.resourceStatusChangedEmitter.fire({
                resourceId,
                oldStatus,
                newStatus: 'online'
            });
        }
    }

    // ===== 资源查询 =====
    
    /**
     * 获取所有资源
     */
    getAll(): Resource[] {
        return Array.from(this.resources.values());
    }

    /**
     * 按 ID 获取资源
     */
    getById(id: string): Resource | undefined {
        return this.resources.get(id);
    }

    /**
     * 按条件查询资源
     */
    query(filter: ResourceFilter): Resource[] {
        let results = this.getAll();

        // 按类型过滤
        if (filter.type) {
            const types = Array.isArray(filter.type) ? filter.type : [filter.type];
            results = results.filter(r => types.includes(r.type));
        }

        // 按状态过滤
        if (filter.status) {
            const statuses = Array.isArray(filter.status) ? filter.status : [filter.status];
            results = results.filter(r => statuses.includes(r.status));
        }

        // 按标签过滤 (全部匹配)
        if (filter.tags && filter.tags.length > 0) {
            results = results.filter(r => {
                const resourceTags = r.metadata.tags || [];
                return filter.tags!.every(tag => resourceTags.includes(tag));
            });
        }

        // 按标签过滤 (任意匹配)
        if (filter.anyTags && filter.anyTags.length > 0) {
            results = results.filter(r => {
                const resourceTags = r.metadata.tags || [];
                return filter.anyTags!.some(tag => resourceTags.includes(tag));
            });
        }

        // 按能力过滤
        if (filter.capabilities && filter.capabilities.length > 0) {
            results = results.filter(r => {
                const caps = r.metadata.capabilities || [];
                return filter.capabilities!.every(cap => caps.includes(cap));
            });
        }

        // 按名称模糊匹配
        if (filter.namePattern) {
            const pattern = new RegExp(filter.namePattern, 'i');
            results = results.filter(r => pattern.test(r.name));
        }

        // 按父资源 ID 过滤
        if (filter.parentId) {
            results = results.filter(r => r.parentId === filter.parentId);
        }

        // 自定义过滤函数
        if (filter.predicate) {
            results = results.filter(filter.predicate);
        }

        return results;
    }

    /**
     * 按类型获取资源
     */
    getByType(type: ResourceType): Resource[] {
        return this.query({ type });
    }

    /**
     * 获取在线资源
     */
    getOnline(): Resource[] {
        return this.query({ status: 'online' });
    }

    // ===== 分类快捷查询 =====
    
    getDevices(): Resource[] {
        return this.getByType('device');
    }

    getServices(): Resource[] {
        return this.getByType('service');
    }

    getConnectors(): Resource[] {
        return this.getByType('connector');
    }

    // ===== 统计信息 =====
    
    getStats(): RegistryStats {
        const all = this.getAll();
        
        const byType: Record<ResourceType, number> = {
            connector: 0,
            device: 0,
            service: 0,
            model: 0,
            scene: 0
        };

        const byStatus: Record<ResourceStatus, number> = {
            online: 0,
            offline: 0,
            error: 0,
            unknown: 0
        };

        for (const resource of all) {
            byType[resource.type] = (byType[resource.type] || 0) + 1;
            byStatus[resource.status] = (byStatus[resource.status] || 0) + 1;
        }

        const onlineRate = all.length > 0 
            ? byStatus.online / all.length 
            : 0;

        return {
            total: all.length,
            byType,
            byStatus,
            onlineRate
        };
    }

    // ===== 心跳检查 =====
    
    private startHeartbeatCheck(): void {
        this.stopHeartbeatCheck();
        
        this.heartbeatCheckTimer = setInterval(() => {
            this.checkHeartbeats();
        }, this.heartbeatConfig.checkInterval);
    }

    private stopHeartbeatCheck(): void {
        if (this.heartbeatCheckTimer) {
            clearInterval(this.heartbeatCheckTimer);
            this.heartbeatCheckTimer = undefined;
        }
    }

    private checkHeartbeats(): void {
        const now = Date.now();
        const timeout = this.heartbeatConfig.timeout;

        for (const resource of this.resources.values()) {
            if (resource.status === 'online') {
                const timeSinceHeartbeat = now - resource.lastHeartbeat;
                
                if (timeSinceHeartbeat > timeout) {
                    const oldStatus = resource.status;
                    resource.status = 'offline';
                    
                    console.log(`[Registry] Resource went offline: ${resource.id} (no heartbeat for ${timeSinceHeartbeat}ms)`);
                    
                    this.resourceStatusChangedEmitter.fire({
                        resourceId: resource.id,
                        oldStatus,
                        newStatus: 'offline'
                    });
                }
            }
        }
    }

    // ===== 清理 =====
    
    dispose(): void {
        this.stopHeartbeatCheck();
        this.resourceRegisteredEmitter.dispose();
        this.resourceUnregisteredEmitter.dispose();
        this.resourceUpdatedEmitter.dispose();
        this.resourceStatusChangedEmitter.dispose();
    }
}
