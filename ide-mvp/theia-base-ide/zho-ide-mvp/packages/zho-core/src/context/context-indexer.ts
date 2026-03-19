/**
 * Context Indexer - 实时实体上下文聚合
 *
 * 职责（解耦后）：
 *   1. Zenoh 订阅管理（entity/state, device/state, device/telemetry）
 *   2. 实体快照缓存管理（增删改查、TTL 驱逐）
 *   3. Registry 同步（SchemaRegistry + CapabilityRegistry）
 *   4. 状态锁定 / 驱逐 / UAID 映射
 *
 * 协议解析职责已完全迁移到 EntitySourceAdaptor 实现（ProtoEntityAdaptor 等），
 * ContextIndexer 不再感知具体协议格式。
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
import type { EntitySourceAdaptor } from '../adaptor/entity-source-adaptor';
import { ProtoEntityAdaptor } from '../adaptor/proto-entity-adaptor';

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
    protected lastBroadcast: Map<string, number> = new Map();
    protected readonly HEARTBEAT_INTERVAL = 5000;

    /** UAID（topic 路径中的 ID）→ 稳定 entityId（JSON body 中的 ID）映射 */
    protected uaidMap: Map<string, string> = new Map();

    /** 运动推断：上一帧 pose + 时间戳 */
    protected lastPoseSnapshot: Map<string, { pose: EntityPose; ts: number }> = new Map();
    /** 运动推断：当前推断出的运动状态 */
    protected inferredMotion: Map<string, boolean> = new Map();
    protected readonly MOTION_POSE_THRESHOLD = 5;
    protected readonly MOTION_STILL_TIMEOUT = 2000;

    /**
     * 实体数据源适配器（可插拔）
     * 默认使用 ProtoEntityAdaptor，可通过 setAdaptor() 替换为 ROS2Adaptor / MQTTAdaptor 等
     */
    protected adaptor: EntitySourceAdaptor = new ProtoEntityAdaptor();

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
     * 设置实体数据源适配器（依赖注入入口）
     *
     * 默认已注入 ProtoEntityAdaptor。若需接入 ROS2、MQTT 等协议，
     * 在 start() 之前调用此方法替换适配器。
     *
     * @param adaptor  实现 EntitySourceAdaptor 接口的适配器实例
     */
    setAdaptor(adaptor: EntitySourceAdaptor): void {
        this.adaptor = adaptor;
        console.log(`[ContextIndexer] Adaptor set: ${adaptor.protocol}`);
    }

    /**
     * 获取当前使用的适配器（用于测试或扩展）
     */
    getAdaptor(): EntitySourceAdaptor {
        return this.adaptor;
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

        // ── 运动推断：当 UE 报告 IDLE 但 pose 在变时，推断为 MOVING ──
        if (!this.stateOverrides.has(entityId) && this.isMachineType(snapshot.entityType)) {
            const prev = this.lastPoseSnapshot.get(entityId);
            const now = Date.now();
            const hasPoseDelta = prev && this.poseDist(prev.pose, snapshot.pose) > this.MOTION_POSE_THRESHOLD;

            if (hasPoseDelta) {
                if (!this.inferredMotion.get(entityId)) {
                    this.inferredMotion.set(entityId, true);
                    console.log(`[ContextIndexer] Motion inferred: ${entityId} IDLE → MOVING (pose delta)`);
                }
                snapshot.state = 'MOVING';
                this.lastPoseSnapshot.set(entityId, { pose: { ...snapshot.pose }, ts: now });
            } else if (this.inferredMotion.get(entityId)) {
                const lastMoveTs = prev?.ts || 0;
                if (now - lastMoveTs > this.MOTION_STILL_TIMEOUT) {
                    this.inferredMotion.set(entityId, false);
                    console.log(`[ContextIndexer] Motion cleared: ${entityId} MOVING → IDLE (still for ${now - lastMoveTs}ms)`);
                } else {
                    snapshot.state = 'MOVING';
                }
            } else {
                this.lastPoseSnapshot.set(entityId, { pose: { ...snapshot.pose }, ts: now });
            }
        }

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
            const entityBase = this.adaptor.toEntityBase(snapshot);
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

    protected poseDist(a: EntityPose, b: EntityPose): number {
        const dx = a.x - b.x;
        const dy = a.y - b.y;
        const dz = a.z - b.z;
        return Math.sqrt(dx * dx + dy * dy + dz * dz);
    }

    private static readonly MACHINE_ENTITY_TYPES = new Set([
        'machine', 'robot', 'uav', 'ugv', 'vehicle', 'mech', 'drone', 'other',
    ]);

    /**
     * 判断 entityType 是否属于机器类别（robot/uav/vehicle/mech 等均视为 machine）。
     * 原先只匹配 'machine'，导致由 inferCategoryFromName 推断出 'robot' 等子类型时
     * 运动推断不生效。
     */
    protected isMachineType(entityType: string): boolean {
        return ContextIndexer.MACHINE_ENTITY_TYPES.has(entityType);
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
     *
     * 解析逻辑已委托给 EntitySourceAdaptor，ContextIndexer 只负责
     * 状态锁定检查、日志限流和快照更新。
     */
    protected handleZepEntityState(data: Uint8Array, keyexpr: string): void {
        const parsed = this.adaptor.parseEntityState(data, keyexpr);
        if (!parsed) return;

        const { entityId, topicId, partial } = parsed;

        if (topicId !== entityId) {
            this.uaidMap.set(topicId, entityId);
        }

        // 状态锁定检查
        if (partial.state !== undefined) {
            const override = this.stateOverrides.get(entityId);
            if (override) {
                if (Date.now() < override.until) {
                    partial.state = override.state;
                } else {
                    this.stateOverrides.delete(entityId);
                }
            }
        }

        // 日志限流（仅状态变化或位置变化时打印）
        const existing = this.snapshots.get(entityId);
        const stateChanged = partial.state !== undefined && existing?.state !== partial.state;
        const poseMoved = partial.pose && existing?.pose && this.poseChanged(existing.pose, partial.pose as EntityPose);

        this.updateSnapshot(entityId, partial);

        // 在 updateSnapshot 之后打印，以反映运动推断后的实际 state
        if (!this.entityLogThrottle) {
            this.entityLogThrottle = new Map();
        }
        const finalSnapshot = this.snapshots.get(entityId);
        const finalState = finalSnapshot?.state ?? partial.state ?? '?';
        if (stateChanged || finalState !== (existing?.state ?? 'IDLE') || poseMoved || !this.entityLogThrottle.has(entityId)) {
            const p = partial.pose as EntityPose | undefined;
            const poseStr = p ? `(${p.x?.toFixed?.(0) ?? '?'},${p.y?.toFixed?.(0) ?? '?'},${p.z?.toFixed?.(0) ?? '?'})` : 'no-pose';
            const nameStr = partial.displayName ? ` name="${partial.displayName}"` : '';
            console.log(`[ContextIndexer] ZEP: ${entityId}${nameStr} state=${finalState} pose=${poseStr}`);
            this.entityLogThrottle.set(entityId, Date.now());
            setTimeout(() => this.entityLogThrottle?.delete(entityId), 30000);
        }
    }

    /**
     * 处理旧设备状态消息 (zho/device/{id}/state, 向后兼容)
     */
    protected handleDeviceState(data: Uint8Array, keyexpr: string): void {
        const parsed = this.adaptor.parseDeviceState(data, keyexpr);
        if (!parsed) return;
        this.updateSnapshot(parsed.entityId, parsed.partial);
    }

    /**
     * 处理遥测数据
     */
    protected handleTelemetry(data: Uint8Array, keyexpr: string): void {
        const parsed = this.adaptor.parseTelemetry(data, keyexpr);
        if (!parsed) return;
        this.updateSnapshot(parsed.entityId, parsed.partial);
    }

    /**
     * 从 ZEP key expression 提取实体 ID（委托给 adaptor）
     * 保留供外部代码和子类调用
     */
    protected extractZepEntityId(keyexpr: string): string | null {
        return this.adaptor.extractEntityId(keyexpr);
    }

    /**
     * 从旧 Zenoh key expression 提取设备 ID（委托给 adaptor）
     * 保留供外部代码和子类调用
     */
    protected extractEntityId(keyexpr: string): string | null {
        return this.adaptor.extractDeviceId(keyexpr);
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
