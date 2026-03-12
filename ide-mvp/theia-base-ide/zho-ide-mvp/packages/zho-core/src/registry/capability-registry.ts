/**
 * Capability Registry — 实体能力注册与查询
 *
 * 管理能力定义、实体→能力 和 能力→实体 的双向映射，
 * 支持 intent → required capability 的查询。
 */

import { Emitter, Event } from '@theia/core/lib/common';

/**
 * 能力定义
 */
export interface CapabilityDefinition {
    id: string;
    namespace: string;
    name: string;
    description?: string;
    params?: Record<string, string>;
}

export interface CapabilityRegistryEvent {
    type: 'capability_registered' | 'entity_capability_updated';
    capabilityId?: string;
    entityId?: string;
    timestamp: number;
}

/**
 * 能力命名空间定义（来自设计文档附录 B）
 */
export const CAPABILITY_NAMESPACES = {
    navigation: ['move_to', 'follow_path'],
    perception: ['scan_zone', 'detect_check'],
    manipulation: ['mark_target', 'disarm'],
    communication: ['notify'],
    command: ['approve', 'override', 'abort'],
    system: ['halt', 'report'],
} as const;

export class CapabilityRegistry {

    /** namespace → CapabilityDefinition */
    protected capabilities: Map<string, CapabilityDefinition> = new Map();

    /** entityId → Set<capabilityId> */
    protected entityCapabilities: Map<string, Set<string>> = new Map();

    /** capabilityId → Set<entityId> (反向索引) */
    protected capabilityEntities: Map<string, Set<string>> = new Map();

    /** intent → required capability 映射 */
    protected intentCapabilityMap: Map<string, string> = new Map();

    protected readonly onChangeEmitter = new Emitter<CapabilityRegistryEvent>();
    readonly onChange: Event<CapabilityRegistryEvent> = this.onChangeEmitter.event;

    /**
     * 注册能力定义
     */
    registerCapability(namespace: string, definition: Omit<CapabilityDefinition, 'namespace'>): void {
        const fullDef: CapabilityDefinition = { ...definition, namespace };
        this.capabilities.set(definition.id, fullDef);

        this.onChangeEmitter.fire({
            type: 'capability_registered',
            capabilityId: definition.id,
            timestamp: Date.now(),
        });
    }

    /**
     * 为实体注册能力列表（替换已有）
     */
    setEntityCapabilities(entityId: string, capabilityIds: string[]): void {
        // 清除旧的反向索引
        const oldCaps = this.entityCapabilities.get(entityId);
        if (oldCaps) {
            for (const capId of oldCaps) {
                this.capabilityEntities.get(capId)?.delete(entityId);
            }
        }

        // 设置新的
        const capSet = new Set(capabilityIds);
        this.entityCapabilities.set(entityId, capSet);

        // 更新反向索引
        for (const capId of capabilityIds) {
            let entities = this.capabilityEntities.get(capId);
            if (!entities) {
                entities = new Set();
                this.capabilityEntities.set(capId, entities);
            }
            entities.add(entityId);
        }

        this.onChangeEmitter.fire({
            type: 'entity_capability_updated',
            entityId,
            timestamp: Date.now(),
        });
    }

    /**
     * 查询实体是否具备某能力
     */
    hasCapability(entityId: string, capabilityId: string): boolean {
        return this.entityCapabilities.get(entityId)?.has(capabilityId) ?? false;
    }

    /**
     * 获取实体的全部能力 ID
     */
    getEntityCapabilities(entityId: string): string[] {
        const caps = this.entityCapabilities.get(entityId);
        return caps ? Array.from(caps) : [];
    }

    /**
     * 获取实体的全部能力定义
     */
    getEntityCapabilityDefinitions(entityId: string): CapabilityDefinition[] {
        const capIds = this.entityCapabilities.get(entityId);
        if (!capIds) return [];

        const defs: CapabilityDefinition[] = [];
        for (const id of capIds) {
            const def = this.capabilities.get(id);
            if (def) defs.push(def);
        }
        return defs;
    }

    /**
     * 反查：哪些实体拥有指定能力
     */
    getEntitiesByCapability(capabilityId: string): string[] {
        const entities = this.capabilityEntities.get(capabilityId);
        return entities ? Array.from(entities) : [];
    }

    /**
     * 注册 intent → required capability 映射
     */
    registerIntentMapping(intent: string, requiredCapability: string): void {
        this.intentCapabilityMap.set(intent, requiredCapability);
    }

    /**
     * 查询 intent 所需的能力
     */
    getIntentRequiredCapability(intent: string): string | undefined {
        return this.intentCapabilityMap.get(intent);
    }

    /**
     * 获取某个能力的定义
     */
    getCapabilityDefinition(capabilityId: string): CapabilityDefinition | undefined {
        return this.capabilities.get(capabilityId);
    }

    /**
     * 获取所有能力定义
     */
    getAllCapabilities(): CapabilityDefinition[] {
        return Array.from(this.capabilities.values());
    }

    /**
     * 移除实体的能力注册
     */
    removeEntity(entityId: string): void {
        const caps = this.entityCapabilities.get(entityId);
        if (caps) {
            for (const capId of caps) {
                this.capabilityEntities.get(capId)?.delete(entityId);
            }
        }
        this.entityCapabilities.delete(entityId);
    }

    /**
     * 清空所有数据
     */
    clear(): void {
        this.capabilities.clear();
        this.entityCapabilities.clear();
        this.capabilityEntities.clear();
        this.intentCapabilityMap.clear();
    }

    dispose(): void {
        this.onChangeEmitter.dispose();
    }
}
