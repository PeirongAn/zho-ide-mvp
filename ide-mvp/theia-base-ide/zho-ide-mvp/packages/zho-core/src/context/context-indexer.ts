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

    // 事件
    protected readonly onContextUpdateEmitter = new Emitter<ContextUpdateEvent>();
    readonly onContextUpdate: Event<ContextUpdateEvent> = this.onContextUpdateEmitter.event;

    @inject(ZenohClient) @optional()
    protected zenohClient?: ZenohClient;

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
        const existing = this.snapshots.get(entityId);
        const snapshot: EntitySnapshot = {
            entityId,
            entityType: partial.entityType || existing?.entityType || 'unknown',
            displayName: partial.displayName || existing?.displayName,
            pose: partial.pose || existing?.pose || { x: 0, y: 0, z: 0, yaw: 0 },
            battery: partial.battery ?? existing?.battery ?? 1.0,
            state: partial.state || existing?.state || 'IDLE',
            velocity: partial.velocity || existing?.velocity,
            capabilities: partial.capabilities || existing?.capabilities || [],
            constraints: this.computeConstraints(
                entityId,
                partial.entityType || existing?.entityType || 'unknown',
                partial.battery ?? existing?.battery ?? 1.0
            ),
            sensorStatus: partial.sensorStatus || existing?.sensorStatus || new Map(),
            lastUpdated: Date.now(),
        };

        this.snapshots.set(entityId, snapshot);
        this.onContextUpdateEmitter.fire({
            entityId,
            snapshot,
            changeType: 'full',
        });
    }

    /**
     * 设置静态约束（来自元数据模块）
     */
    setStaticConstraints(entityId: string, constraints: EntityConstraints): void {
        this.staticConstraints.set(entityId, constraints);
    }

    // ===== 私有方法 =====

    /**
     * 处理 ZEP 实体状态消息 (zho/entity/{id}/state)
     */
    protected handleZepEntityState(data: Uint8Array, keyexpr: string): void {
        try {
            const json = new TextDecoder().decode(data);
            const state = JSON.parse(json);
            const entityId = this.extractZepEntityId(keyexpr);
            if (!entityId) return;

            console.log(`[ContextIndexer] ZEP entity state: ${entityId} category=${state.category} state=${state.state}`);

            this.updateSnapshot(entityId, {
                entityType: state.category || state.entityType || 'unknown',
                displayName: state.displayName || state.display_name || undefined,
                pose: state.pose as EntityPose,
                state: this.mapState(state.state),
                capabilities: state.capabilities,
            });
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

    /**
     * 清理过期快照
     */
    protected cleanupStale(): void {
        const now = Date.now();
        const terminalStates: EntityState[] = ['DEAD', 'DESTROYED', 'DISCONNECTED'];
        const staticTypes = new Set(['object', 'obstacle', 'building', 'wall', 'rock', 'prop']);
        for (const [id, snapshot] of this.snapshots) {
            if (staticTypes.has(snapshot.entityType)) continue;
            if (now - snapshot.lastUpdated > this.config.snapshotTTL) {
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
