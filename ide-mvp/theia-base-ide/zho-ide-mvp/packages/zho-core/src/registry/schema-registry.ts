/**
 * Schema Registry — 统一实体 Schema 管理
 *
 * 管理所有实体的 Base + Extensions Schema 定义，
 * 支持按 ID、按类型查询，并提供基础数据校验。
 */

import { Emitter, Event } from '@theia/core/lib/common';
import type { EntityBase } from '../common/entity-schema';

export interface SchemaRegistryEvent {
    type: 'registered' | 'updated' | 'removed';
    entityId: string;
    schema: EntityBase;
    timestamp: number;
}

export class SchemaRegistry {

    protected schemas: Map<string, EntityBase> = new Map();
    protected version = 0;

    protected readonly onSchemaChangeEmitter = new Emitter<SchemaRegistryEvent>();
    readonly onSchemaChange: Event<SchemaRegistryEvent> = this.onSchemaChangeEmitter.event;

    /**
     * 注册实体 Schema（Base + Extensions）。
     * 若 entityId 已存在则覆盖，并触发 'updated' 事件。
     */
    register(entityId: string, schema: EntityBase): void {
        const exists = this.schemas.has(entityId);
        this.schemas.set(entityId, schema);
        this.version++;

        this.onSchemaChangeEmitter.fire({
            type: exists ? 'updated' : 'registered',
            entityId,
            schema,
            timestamp: Date.now(),
        });
    }

    /**
     * 获取指定实体的完整 Schema
     */
    get(entityId: string): EntityBase | undefined {
        return this.schemas.get(entityId);
    }

    /**
     * 按 entity_type 查询所有匹配的 Schema
     */
    getByType(entityType: string): EntityBase[] {
        return Array.from(this.schemas.values())
            .filter(s => s.entity_type === entityType);
    }

    /**
     * 按 entity_subtype 查询
     */
    getBySubtype(entitySubtype: string): EntityBase[] {
        return Array.from(this.schemas.values())
            .filter(s => s.entity_subtype === entitySubtype);
    }

    /**
     * 获取所有已注册的 Schema
     */
    getAll(): EntityBase[] {
        return Array.from(this.schemas.values());
    }

    /**
     * 移除实体 Schema
     */
    remove(entityId: string): boolean {
        const schema = this.schemas.get(entityId);
        if (!schema) return false;

        this.schemas.delete(entityId);
        this.version++;

        this.onSchemaChangeEmitter.fire({
            type: 'removed',
            entityId,
            schema,
            timestamp: Date.now(),
        });
        return true;
    }

    /**
     * 检查实体是否已注册
     */
    has(entityId: string): boolean {
        return this.schemas.has(entityId);
    }

    /**
     * 校验数据是否符合 Base Schema 的基本结构要求。
     * 第一阶段仅做字段存在性检查，不做 JSON Schema 严格校验。
     */
    validate(entityId: string, data: Partial<EntityBase>): { valid: boolean; errors: string[] } {
        const errors: string[] = [];

        if (!data.id) errors.push('missing required field: id');
        if (!data.entity_type) errors.push('missing required field: entity_type');
        if (!data.entity_subtype) errors.push('missing required field: entity_subtype');
        if (!data.position) errors.push('missing required field: position');
        if (!data.capabilities) errors.push('missing required field: capabilities');

        return { valid: errors.length === 0, errors };
    }

    /**
     * 返回当前 Schema 版本（每次注册/更新/移除时递增）
     */
    getVersion(): number {
        return this.version;
    }

    /**
     * 获取已注册实体数量
     */
    getCount(): number {
        return this.schemas.size;
    }

    /**
     * 清空所有 Schema
     */
    clear(): void {
        this.schemas.clear();
        this.version++;
    }

    dispose(): void {
        this.onSchemaChangeEmitter.dispose();
    }
}
