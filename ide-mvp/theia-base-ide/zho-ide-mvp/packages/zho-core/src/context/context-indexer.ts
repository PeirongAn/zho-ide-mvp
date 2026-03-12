/**
 * Context Indexer - 实时实体上下文聚合
 *
 * 订阅 Zenoh 设备状态/遥测数据，维护实体快照缓存，
 * 合并 CentralRegistry 的静态元数据
 */

import { injectable, inject, optional } from '@theia/core/shared/inversify';
import { Emitter, Event } from '@theia/core/lib/common';
import { ZenohClient } from '../zenoh/client';
import {
    EntitySnapshot,
    EntityState,
    EntityPose,
    EntityConstraints,
    DEFAULT_ENTITY_CONSTRAINTS,
    computeDynamicConstraints,
} from './entity-snapshot';
import type { SchemaRegistry } from '../registry/schema-registry';
import type { CapabilityRegistry } from '../registry/capability-registry';
import type { EventBus } from '../infra/event-bus';
import { ProtoAdapter } from '../registry/proto-adapter';

/**
 * 上下文更新事件
 */
export interface ContextUpdateEvent {
    entityId: string;
    snapshot: EntitySnapshot;
    changeType: 'pose' | 'state' | 'battery' | 'sensor' | 'full';
}

/**
 * 上下文索引器配置
 */
export interface ContextIndexerConfig {
    /** 快照过期时间 (ms) */
    snapshotTTL: number;
    /** 静态约束刷新间隔 (ms) */
    constraintRefreshInterval: number;
}

const DEFAULT_CONFIG: ContextIndexerConfig = {
    snapshotTTL: 30000,           // 30s 无更新视为过期
    constraintRefreshInterval: 60000,  // 1min 刷新静态约束
};

@injectable()
export class ContextIndexer {

    protected snapshots: Map<string, EntitySnapshot> = new Map();
    protected config: ContextIndexerConfig = { ...DEFAULT_CONFIG };
    protected cleanupTimer?: NodeJS.Timeout;

    // 静态元数据 (模拟，实际应从 CentralRegistry 获取)
    protected staticConstraints: Map<string, EntityConstraints> = new Map();

    protected stateOverrides: Map<string, { state: EntityState; until: number }> = new Map();
    protected entityLogThrottle?: Map<string, number>;
    protected zepFieldsLogged = false;
    protected lastBroadcast: Map<string, number> = new Map();
    protected readonly HEARTBEAT_INTERVAL = 5000;

    /** UAID（topic 路径中的 ID）→ 稳定 entityId（JSON body 中的 ID）映射 */
    protected uaidMap: Map<string, string> = new Map();

    /** Proto 适配器：将 Protobuf 数据转换为 Base + Extensions 格式 */
    protected protoAdapter = new ProtoAdapter();

    // 事件
    protected readonly onContextUpdateEmitter = new Emitter<ContextUpdateEvent>();
    readonly onContextUpdate: Event<ContextUpdateEvent> = this.onContextUpdateEmitter.event;

    @inject(ZenohClient) @optional()
    protected zenohClient?: ZenohClient;

    /** Schema Registry（外部注入） */
    protected schemaRegistry?: SchemaRegistry;
    /** Capability Registry（外部注入） */
    protected capabilityRegistry?: CapabilityRegistry;
    /** Event Bus（外部注入） */
    protected eventBus?: EventBus;

    /**
     * 绑定 Registry 和 EventBus 实例。
     * 在 start() 之前调用，ContextIndexer 注册实体时自动同步到 Registry。
     */
    setRegistries(opts: {
        schemaRegistry?: SchemaRegistry;
        capabilityRegistry?: CapabilityRegistry;
        eventBus?: EventBus;
    }): void {
        this.schemaRegistry = opts.schemaRegistry;
        this.capabilityRegistry = opts.capabilityRegistry;
        this.eventBus = opts.eventBus;
    }

    /**
     * 启动索引器 - 订阅 Zenoh 数据
     */
    async start(): Promise<void> {
        console.log('[ContextIndexer] Starting...');

        if (this.zenohClient?.isConnected()) {
            console.log('[ContextIndexer] Zenoh connected, subscribing to entity topics...');

            await this.zenohClient.subscribe('zho/entity/*/state', (data, keyexpr) => {
                this.handleZepEntityState(data, keyexpr);
            });

            await this.zenohClient.subscribe('zho/device/*/state', (data, keyexpr) => {
                this.handleDeviceState(data, keyexpr);
            });

            await this.zenohClient.subscribe('zho/device/*/telemetry', (data, keyexpr) => {
                this.handleTelemetry(data, keyexpr);
            });

            console.log('[ContextIndexer] Subscribed to zho/entity/*/state + zho/device/*/state + telemetry');
        } else {
            console.warn('[ContextIndexer] Zenoh NOT connected, entity subscriptions skipped');
        }

        // 启动过期清理
        this.cleanupTimer = setInterval(() => this.cleanupStale(), 10000);

        console.log('[ContextIndexer] Started');
    }

    /**
     * 停止索引器
     */
    stop(): void {
        if (this.cleanupTimer) {
            clearInterval(this.cleanupTimer);
            this.cleanupTimer = undefined;
        }
        console.log('[ContextIndexer] Stopped');
    }

    /**
     * 查询指定实体的上下文
     */
    getContext(entityIds: string[]): EntitySnapshot[] {
        const results: EntitySnapshot[] = [];
        for (const id of entityIds) {
            const snapshot = this.snapshots.get(id);
            if (snapshot) {
                results.push({ ...snapshot });
            }
        }
        return results;
    }

    /**
     * 查询单个实体上下文
     */
    getEntityContext(entityId: string): EntitySnapshot | undefined {
        return this.snapshots.get(entityId);
    }

    /**
     * 获取所有实体上下文
     */
    getAllContexts(): EntitySnapshot[] {
        return Array.from(this.snapshots.values());
    }

    /**
     * 获取指定类型的实体上下文
     */
    getContextsByType(entityType: string): EntitySnapshot[] {
        return Array.from(this.snapshots.values())
            .filter(s => s.entityType === entityType);
    }

    /**
     * 手动更新实体快照（供外部模块调用）
     */
    updateSnapshot(entityId: string, partial: Partial<EntitySnapshot>): void {
        if (this.evictedIds.has(entityId)) return;

        const existing = this.snapshots.get(entityId);

        if (partial.constraints) {
            this.setStaticConstraints(entityId, partial.constraints);
        }

        const snapshot: EntitySnapshot = {
            entityId,
            entityType: partial.entityType || existing?.entityType || 'unknown',
            entitySubtype: partial.entitySubtype || existing?.entitySubtype,
            displayName: partial.displayName || existing?.displayName,
            pose: partial.pose || existing?.pose || { x: 0, y: 0, z: 0, yaw: 0 },
            battery: partial.battery ?? existing?.battery ?? 1.0,
            state: partial.state || existing?.state || 'IDLE',
            velocity: partial.velocity || existing?.velocity,
            capabilities: partial.capabilities || existing?.capabilities || [],
            structuredCapabilities: partial.structuredCapabilities || existing?.structuredCapabilities || [],
            constraints: this.computeConstraints(
                entityId,
                partial.entityType || existing?.entityType || 'unknown',
                partial.battery ?? existing?.battery ?? 1.0
            ),
            metadata: partial.metadata
                ? { ...(existing?.metadata || {}), ...partial.metadata }
                : (existing?.metadata || {}),
            sensorStatus: partial.sensorStatus || existing?.sensorStatus || new Map(),
            lastUpdated: Date.now(),
            extensions: partial.extensions
                ? { ...(existing?.extensions || {}), ...partial.extensions }
                : (existing?.extensions || {}),
            commStatus: partial.commStatus || existing?.commStatus,
            role: partial.role || existing?.role,
        };

        this.syncToRegistries(snapshot);

        const dataChanged = !existing
            || existing.state !== snapshot.state
            || existing.displayName !== snapshot.displayName
            || existing.entityType !== snapshot.entityType
            || (existing.battery !== undefined && Math.abs(existing.battery - snapshot.battery) > 0.01)
            || this.poseChanged(existing.pose, snapshot.pose);

        this.snapshots.set(entityId, snapshot);

        const now = Date.now();
        const lastBroadcastTime = this.lastBroadcast.get(entityId) || 0;
        const heartbeatDue = (now - lastBroadcastTime) >= this.HEARTBEAT_INTERVAL;

        if (dataChanged || heartbeatDue) {
            this.lastBroadcast.set(entityId, now);
            this.onContextUpdateEmitter.fire({
                entityId,
                snapshot,
                changeType: dataChanged ? 'full' : 'pose',
            });
        }
    }

    /**
     * 将快照数据同步到 Schema Registry 和 Capability Registry
     */
    protected syncToRegistries(snapshot: EntitySnapshot): void {
        if (this.schemaRegistry) {
            const entityBase = this.protoAdapter.snapshotToEntityBase(snapshot);
            this.schemaRegistry.register(snapshot.entityId, entityBase);
        }

        if (this.capabilityRegistry && snapshot.capabilities.length > 0) {
            this.capabilityRegistry.setEntityCapabilities(snapshot.entityId, snapshot.capabilities);
        }

        if (this.eventBus) {
            this.eventBus.publish('entity_updated', {
                entityId: snapshot.entityId,
                entityType: snapshot.entityType,
                state: snapshot.state,
            }, 'context-indexer');
        }
    }

    protected poseChanged(a: EntityPose, b: EntityPose): boolean {
        const threshold = 1;
        return Math.abs(a.x - b.x) > threshold
            || Math.abs(a.y - b.y) > threshold
            || Math.abs(a.z - b.z) > threshold;
    }

    /**
     * 设置静态约束（来自元数据模块）
     */
    setStaticConstraints(entityId: string, constraints: EntityConstraints): void {
        this.staticConstraints.set(entityId, constraints);
    }

    /**
     * 锁定实体状态，防止外部消息覆盖（如 UE 持续报告 IDLE 时）
     * @param durationMs 锁定持续时间，默认 5 分钟
     */
    lockState(entityId: string, state: EntityState, durationMs: number = 300000): void {
        this.stateOverrides.set(entityId, { state, until: Date.now() + durationMs });
        this.updateSnapshot(entityId, { state });
    }

    /**
     * 解锁实体状态，恢复使用外部消息的状态
     */
    unlockState(entityId: string): void {
        this.stateOverrides.delete(entityId);
    }

    // ===== 私有方法 =====

    /**
     * 处理 ZEP 实体状态消息 (zho/entity/{id}/state)
     */
    protected handleZepEntityState(data: Uint8Array, keyexpr: string): void {
        try {
            const json = new TextDecoder().decode(data);
            const state = JSON.parse(json);
            const topicId = this.extractZepEntityId(keyexpr);
            if (!topicId) return;

            // 优先使用 JSON body 中的 entityId（稳定），topic 路径的 ID 可能每次 UE5 重启变化
            const entityId = state.entityId || topicId;

            if (topicId !== entityId) {
                this.uaidMap.set(topicId, entityId);
            }

            if (!this.zepFieldsLogged) {
                this.zepFieldsLogged = true;
                console.log(`[ContextIndexer] ZEP first msg keys: ${Object.keys(state).join(', ')}`);
                console.log(`[ContextIndexer] ZEP first msg sample: ${json.substring(0, 500)}`);
            }

            const pose = state.pose as EntityPose | undefined;
            let mappedState = this.mapState(state.state);

            const override = this.stateOverrides.get(entityId);
            if (override) {
                if (Date.now() < override.until) {
                    mappedState = override.state;
                } else {
                    this.stateOverrides.delete(entityId);
                }
            }

            const existing = this.snapshots.get(entityId);
            const stateChanged = existing?.state !== mappedState;
            const poseMoved = pose && existing?.pose && this.poseChanged(existing.pose, pose);

            if (!this.entityLogThrottle) {
                this.entityLogThrottle = new Map();
            }
            if (stateChanged || poseMoved || !this.entityLogThrottle.has(entityId)) {
                const poseStr = pose ? `(${pose.x?.toFixed?.(0) ?? '?'},${pose.y?.toFixed?.(0) ?? '?'},${pose.z?.toFixed?.(0) ?? '?'})` : 'no-pose';
                const nameStr = state.name ? ` name="${state.name}"` : '';
                console.log(`[ContextIndexer] ZEP: ${entityId}${nameStr} state=${mappedState} pose=${poseStr}`);
                this.entityLogThrottle.set(entityId, Date.now());
                setTimeout(() => this.entityLogThrottle?.delete(entityId), 30000);
            }

            const partialUpdate: Partial<EntitySnapshot> = {
                entityType: state.category || state.entityType || state.entity_type || 'unknown',
                entitySubtype: state.entitySubtype || state.entity_subtype || undefined,
                displayName: state.name || state.displayName || state.display_name || undefined,
                pose,
                state: mappedState,
                capabilities: state.capabilities,
                role: state.role || undefined,
                commStatus: state.comm_status || state.commStatus || undefined,
            };

            if (state.extensions) {
                partialUpdate.extensions = state.extensions;
            }

            if (state.constraints) {
                partialUpdate.constraints = {
                    maxSpeed: state.constraints.max_speed ?? state.constraints.maxSpeed ?? 0,
                    maxPayload: state.constraints.max_payload ?? state.constraints.maxPayload ?? 0,
                    maxRange: state.constraints.max_range ?? state.constraints.maxRange ?? 0,
                    maxClimb: state.constraints.max_climb ?? state.constraints.maxClimb ?? 0,
                };
            }

            this.updateSnapshot(entityId, partialUpdate);
        } catch (error) {
            console.warn('[ContextIndexer] Failed to parse ZEP entity state:', error);
        }
    }

    /**
     * 处理旧设备状态消息 (zho/device/{id}/state, 向后兼容)
     */
    protected handleDeviceState(data: Uint8Array, keyexpr: string): void {
        try {
            const json = new TextDecoder().decode(data);
            const state = JSON.parse(json);
            const entityId = this.extractEntityId(keyexpr);

            if (!entityId) return;

            console.log(`[ContextIndexer] Legacy device state: ${entityId} type=${state.entityType || state.type} state=${state.state}`);

            this.updateSnapshot(entityId, {
                entityType: state.category || state.entityType || state.type || state.node_type,
                pose: state.pose as EntityPose,
                battery: state.battery,
                state: this.mapState(state.state),
                capabilities: state.capabilities,
            });
        } catch (error) {
            console.warn('[ContextIndexer] Failed to parse device state:', error);
        }
    }

    /**
     * 处理遥测数据
     */
    protected handleTelemetry(data: Uint8Array, keyexpr: string): void {
        try {
            const json = new TextDecoder().decode(data);
            const telemetry = JSON.parse(json);
            const entityId = this.extractEntityId(keyexpr);

            if (!entityId) return;

            const updates: Partial<EntitySnapshot> = {};

            if (telemetry.pose) {
                updates.pose = telemetry.pose;
            }
            if (telemetry.velocity) {
                updates.velocity = telemetry.velocity;
            }
            if (telemetry.battery !== undefined) {
                updates.battery = telemetry.battery;
            }
            if (telemetry.sensors) {
                updates.sensorStatus = new Map(Object.entries(telemetry.sensors));
            }

            this.updateSnapshot(entityId, updates);
        } catch (error) {
            console.warn('[ContextIndexer] Failed to parse telemetry:', error);
        }
    }

    /**
     * 从 ZEP key expression 提取实体 ID
     * 例: "zho/entity/warhound-01/state" → "warhound-01"
     */
    protected extractZepEntityId(keyexpr: string): string | null {
        const parts = keyexpr.split('/');
        if (parts.length >= 4 && parts[0] === 'zho' && parts[1] === 'entity') {
            return parts[2];
        }
        return null;
    }

    /**
     * 从旧 Zenoh key expression 提取实体 ID
     * 例: "zho/device/uav-001/state" → "uav-001"
     */
    protected extractEntityId(keyexpr: string): string | null {
        const parts = keyexpr.split('/');
        if (parts.length >= 4 && parts[0] === 'zho' && parts[1] === 'device') {
            return parts[2];
        }
        return null;
    }

    /**
     * 计算综合约束（静态 + 动态）
     */
    protected computeConstraints(
        entityId: string,
        entityType: string,
        battery: number
    ): EntityConstraints {
        // 优先使用为该实体配置的静态约束
        const staticCons = this.staticConstraints.get(entityId)
            || DEFAULT_ENTITY_CONSTRAINTS[entityType]
            || DEFAULT_ENTITY_CONSTRAINTS.default;

        return computeDynamicConstraints(staticCons, battery);
    }

    /**
     * 映射状态字符串
     */
    protected mapState(state: string | undefined): EntityState {
        if (!state) return 'IDLE';
        const upper = state.toUpperCase();
        if (upper === 'MOVING' || upper === 'NAVIGATING') return 'MOVING';
        if (upper === 'WORKING' || upper === 'RUNNING' || upper === 'BUSY') return 'WORKING';
        if (upper === 'STUCK') return 'STUCK';
        if (upper === 'ERROR' || upper === 'FAULT') return 'ERROR';
        if (upper === 'CHARGING') return 'CHARGING';
        if (upper === 'DEAD') return 'DEAD';
        if (upper === 'DESTROYED') return 'DESTROYED';
        if (upper === 'DISCONNECTED') return 'DISCONNECTED';
        return 'IDLE';
    }

    protected evictedIds = new Set<string>();

    /**
     * 移除指定实体的快照及关联状态，并将其 ID 加入黑名单，
     * 后续 Zenoh 消息中再出现该 ID 时静默丢弃。
     */
    removeEntity(entityId: string): void {
        this.snapshots.delete(entityId);
        this.stateOverrides.delete(entityId);
        this.staticConstraints.delete(entityId);
        this.lastBroadcast.delete(entityId);
        this.entityLogThrottle?.delete(entityId);
        this.evictedIds.add(entityId);

        this.schemaRegistry?.remove(entityId);
        this.capabilityRegistry?.removeEntity(entityId);

        this.eventBus?.publish('entity_removed', { entityId }, 'context-indexer');
    }

    /**
     * 将 ID 从黑名单中移除（新注册时调用）
     */
    allowEntity(entityId: string): void {
        this.evictedIds.delete(entityId);
    }

    isEvicted(entityId: string): boolean {
        return this.evictedIds.has(entityId);
    }

    /**
     * 将 UAID 格式的 rawId 解析为稳定 entityId。
     * 如果没有匹配的映射，原样返回。
     */
    resolveUaid(rawId: string): string {
        return this.uaidMap.get(rawId) ?? rawId;
    }

    /**
     * 重置会话：清空所有快照和状态锁定
     */
    resetSession(): void {
        const prevCount = this.snapshots.size;
        this.snapshots.clear();
        this.stateOverrides.clear();
        this.staticConstraints.clear();
        this.lastBroadcast.clear();
        this.entityLogThrottle?.clear();
        this.uaidMap.clear();
        console.log(`[ContextIndexer] Session reset (cleared ${prevCount} snapshots)`);
    }

    /**
     * 清理过期快照
     */
    protected cleanupStale(): void {
        const now = Date.now();
        const terminalStates: EntityState[] = ['DEAD', 'DESTROYED', 'DISCONNECTED'];
        const staticTypes = new Set(['object', 'obstacle', 'building', 'wall', 'rock', 'prop']);
        const hardDeleteThreshold = this.config.snapshotTTL * 3;
        for (const [id, snapshot] of this.snapshots) {
            if (staticTypes.has(snapshot.entityType)) continue;
            const age = now - snapshot.lastUpdated;
            if (age > hardDeleteThreshold && terminalStates.includes(snapshot.state)) {
                this.snapshots.delete(id);
                this.stateOverrides.delete(id);
                this.lastBroadcast.delete(id);
                console.log(`[ContextIndexer] Hard-deleted stale entity: ${id} (age ${Math.round(age / 1000)}s, state=${snapshot.state})`);
                continue;
            }
            if (age > this.config.snapshotTTL) {
                if (!terminalStates.includes(snapshot.state)) {
                    snapshot.state = 'DISCONNECTED';
                    this.onContextUpdateEmitter.fire({
                        entityId: id,
                        snapshot,
                        changeType: 'state',
                    });
                }
            }
        }
    }

    dispose(): void {
        this.stop();
        this.onContextUpdateEmitter.dispose();
    }
}
