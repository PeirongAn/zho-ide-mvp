/**
 * ProtoEntityAdaptor — Protobuf 协议的 EntitySourceAdaptor 实现
 *
 * 将来自 Zenoh 的 Protobuf/JSON 原始字节解析为统一的 EntitySnapshot 部分更新，
 * 取代原先分散在 ContextIndexer 中的解析逻辑。
 *
 * 迁移自：
 *   - ContextIndexer.handleZepEntityState()
 *   - ContextIndexer.handleDeviceState()
 *   - ContextIndexer.handleTelemetry()
 *   - ProtoAdapter（registry/proto-adapter.ts）
 */

import type { EntitySourceAdaptor, ParsedEntityUpdate, ParsedTelemetry } from './entity-source-adaptor';
import type { EntitySnapshot, EntityState, EntityPose } from '../context/entity-snapshot';
import type { EntityBase } from '../common/entity-schema';
import { CURRENT_SCHEMA_VERSION } from '../common/entity-schema';

// =============================================
// Proto 枚举映射表（迁移自 ProtoAdapter）
// =============================================

const MACHINE_TYPE_MAP: Record<number | string, string> = {
    0: 'robot',
    1: 'uav',
    2: 'vehicle',
    3: 'mech',
    4: 'other',
    'MT_ROBOT': 'robot',
    'MT_UAV': 'uav',
    'MT_VEHICLE': 'vehicle',
    'MT_MECH': 'mech',
    'MT_OTHER': 'other',
};

const HUMAN_ROLE_MAP: Record<number | string, string> = {
    0: 'operator',
    1: 'commander',
    2: 'observer',
    3: 'npc',
    'ROLE_OPERATOR': 'operator',
    'ROLE_COMMANDER': 'commander',
    'ROLE_OBSERVER': 'observer',
    'ROLE_NPC': 'npc',
};

const SKILL_LEVEL_MAP: Record<number | string, 'novice' | 'intermediate' | 'expert'> = {
    0: 'novice',
    1: 'intermediate',
    2: 'expert',
    'SKILL_NOVICE': 'novice',
    'SKILL_INTERMEDIATE': 'intermediate',
    'SKILL_EXPERT': 'expert',
};

/** Proto EntityLifecycleState 枚举值 → EntityState */
const LIFECYCLE_STATE_MAP: Record<number | string, EntityState> = {
    0: 'IDLE',
    1: 'MOVING',
    2: 'WORKING',
    3: 'STUCK',
    4: 'ERROR',
    5: 'CHARGING',
    6: 'DEAD',
    7: 'DESTROYED',
    8: 'DISCONNECTED',
    'ELS_IDLE': 'IDLE',
    'ELS_MOVING': 'MOVING',
    'ELS_WORKING': 'WORKING',
    'ELS_STUCK': 'STUCK',
    'ELS_ERROR': 'ERROR',
    'ELS_CHARGING': 'CHARGING',
    'ELS_DEAD': 'DEAD',
    'ELS_DESTROYED': 'DESTROYED',
    'ELS_DISCONNECTED': 'DISCONNECTED',
};

// =============================================
// ProtoEntityAdaptor 实现
// =============================================

export class ProtoEntityAdaptor implements EntitySourceAdaptor {

    readonly protocol = 'protobuf';

    private zepFieldsLogged = false;

    // ── EntitySourceAdaptor 接口实现 ──────────

    /**
     * 解析 zho/entity/{id}/state 消息
     * 当前格式为 JSON（ZEP 协议），将来可切换为 Protobuf 二进制
     */
    parseEntityState(raw: Uint8Array, keyexpr: string): ParsedEntityUpdate | null {
        try {
            const json = new TextDecoder().decode(raw);
            const state = JSON.parse(json);

            const topicId = this.extractEntityId(keyexpr);
            if (!topicId) return null;

            // 优先使用消息体中的稳定 entityId，topic 路径 ID 可能每次 UE5 重启变化
            const entityId = state.entityId || state.entity_id || topicId;

            if (!this.zepFieldsLogged) {
                this.zepFieldsLogged = true;
                console.log(`[ProtoEntityAdaptor] ZEP first msg keys: ${Object.keys(state).join(', ')}`);
                console.log(`[ProtoEntityAdaptor] ZEP first msg sample: ${json.substring(0, 500)}`);
            }

            const pose = this.extractPose(state);
            const mappedState = this.mapLifecycleState(state.state);
            const rawCategory = state.category || state.entityType || state.entity_type;
            const displayName = state.name || state.displayName || state.display_name || '';
            const category = this.normalizeCategory(rawCategory)
                || this.inferCategoryFromName(entityId)
                || this.inferCategoryFromName(displayName)
                || this.inferCategoryFromName(topicId || '')
                || 'unknown';

            const partial: Partial<EntitySnapshot> = {
                entityType: category,
                entitySubtype: state.entitySubtype || state.entity_subtype || this.inferSubtype(state),
                displayName: state.name || state.displayName || state.display_name || undefined,
                pose,
                state: mappedState,
                capabilities: state.capabilities,
                role: state.role || undefined,
                commStatus: state.comm_status || state.commStatus || 'online',
            };

            if (state.battery !== undefined) {
                partial.battery = state.battery;
            }

            if (state.extensions) {
                partial.extensions = state.extensions;
            }

            if (state.constraints) {
                partial.constraints = this.extractConstraints(state);
            }

            if (state.structured_capabilities || state.structuredCapabilities) {
                const raw = state.structured_capabilities || state.structuredCapabilities;
                partial.structuredCapabilities = (Array.isArray(raw) ? raw : []).map((cap: Record<string, any>) => ({
                    id: cap.id,
                    type: cap.type || 'generic',
                    name: cap.name || cap.id,
                    enabled: cap.enabled !== false,
                    params: cap.params || {},
                }));
            }

            if (state.sensor_status || state.sensorStatus) {
                const sensorMap = state.sensor_status || state.sensorStatus || {};
                partial.sensorStatus = new Map(Object.entries(sensorMap) as [string, 'OK' | 'WARN' | 'FAIL'][]);
            }

            return { entityId, topicId, partial };
        } catch (error) {
            console.warn('[ProtoEntityAdaptor] Failed to parse entity state:', error);
            return null;
        }
    }

    /**
     * 解析 zho/device/{id}/state 消息（向后兼容旧 ZEP 协议）
     */
    parseDeviceState(raw: Uint8Array, keyexpr: string): ParsedEntityUpdate | null {
        try {
            const json = new TextDecoder().decode(raw);
            const state = JSON.parse(json);
            const topicId = this.extractDeviceId(keyexpr);

            if (!topicId) return null;

            const entityId = state.entityId || state.entity_id || topicId;

            console.log(`[ProtoEntityAdaptor] Legacy device state: ${entityId} type=${state.entityType || state.type} state=${state.state}`);

            const partial: Partial<EntitySnapshot> = {
                entityType: state.category || state.entityType || state.type || state.node_type || 'unknown',
                pose: this.extractPose(state),
                battery: state.battery,
                state: this.mapLifecycleState(state.state),
                capabilities: state.capabilities,
            };

            return { entityId, topicId, partial };
        } catch (error) {
            console.warn('[ProtoEntityAdaptor] Failed to parse device state:', error);
            return null;
        }
    }

    /**
     * 解析 zho/device/{id}/telemetry 遥测消息（高频）
     */
    parseTelemetry(raw: Uint8Array, keyexpr: string): ParsedTelemetry | null {
        try {
            const json = new TextDecoder().decode(raw);
            const telemetry = JSON.parse(json);
            const entityId = this.extractDeviceId(keyexpr);

            if (!entityId) return null;

            const partial: Partial<EntitySnapshot> = {};

            if (telemetry.pose) {
                partial.pose = telemetry.pose;
            }
            if (telemetry.velocity) {
                partial.velocity = telemetry.velocity;
            }
            if (telemetry.battery !== undefined) {
                partial.battery = telemetry.battery;
            }
            if (telemetry.sensors) {
                partial.sensorStatus = new Map(Object.entries(telemetry.sensors) as [string, 'OK' | 'WARN' | 'FAIL'][]);
            }

            return { entityId, partial };
        } catch (error) {
            console.warn('[ProtoEntityAdaptor] Failed to parse telemetry:', error);
            return null;
        }
    }

    /**
     * 将 EntitySnapshot 转换为 EntityBase 格式（供 SchemaRegistry 使用）
     * 迁移自 ProtoAdapter.snapshotToEntityBase()
     */
    toEntityBase(snapshot: EntitySnapshot): EntityBase {
        return {
            schema_version: CURRENT_SCHEMA_VERSION,
            id: snapshot.entityId,
            entity_type: snapshot.entityType,
            entity_subtype: snapshot.entitySubtype || snapshot.entityType,
            role: snapshot.role || 'unknown',
            status: this.mapStateToStatus(snapshot.state),
            position: {
                x: snapshot.pose.x,
                y: snapshot.pose.y,
                z: snapshot.pose.z,
            },
            capabilities: [...snapshot.capabilities],
            constraints: { ...snapshot.constraints },
            comm_status: snapshot.commStatus || 'online',
            metadata: { ...snapshot.metadata },
            extensions: { ...snapshot.extensions },
        };
    }

    /**
     * 从 zho/entity/{id}/state keyexpr 提取实体 ID
     * 例: "zho/entity/warhound-01/state" → "warhound-01"
     */
    extractEntityId(keyexpr: string): string | null {
        const parts = keyexpr.split('/');
        if (parts.length >= 4 && parts[0] === 'zho' && parts[1] === 'entity') {
            return parts[2];
        }
        return null;
    }

    /**
     * 从 zho/device/{id}/state keyexpr 提取设备 ID
     * 例: "zho/device/uav-001/state" → "uav-001"
     */
    extractDeviceId(keyexpr: string): string | null {
        const parts = keyexpr.split('/');
        if (parts.length >= 4 && parts[0] === 'zho' && parts[1] === 'device') {
            return parts[2];
        }
        return null;
    }

    // ── 公开转换方法（向后兼容 ProtoAdapter API）───

    /**
     * 将 Protobuf 解码后的 MachineRegistration/MachineStateUpdate 数据转换为 EntityBase
     * 向后兼容：原 ProtoAdapter.fromMachineProto()
     */
    fromMachineProto(data: Record<string, any>): EntityBase {
        const machineType = data.machine_type ?? data.machineType;
        const subtype = MACHINE_TYPE_MAP[machineType] ?? 'robot';

        const capabilities: string[] = [];
        if (data.capabilities) capabilities.push(...data.capabilities);
        if (data.structured_capabilities || data.structuredCapabilities) {
            const structured = data.structured_capabilities || data.structuredCapabilities || [];
            for (const cap of structured) {
                if (cap.id && !capabilities.includes(cap.id)) capabilities.push(cap.id);
            }
        }

        const extensions: Record<string, any> = {};

        if (data.battery !== undefined) {
            extensions.battery = {
                level: typeof data.battery === 'number' ? data.battery : 1.0,
                max_duration_min: 60,
                charging_status: 'discharging',
            };
        }

        if (data.sensor_status || data.sensorStatus) {
            const sensorMap = data.sensor_status || data.sensorStatus || {};
            extensions.sensors = Object.entries(sensorMap).map(([type, status]) => ({
                type,
                model: type,
                status: status as string,
            }));
        }

        if (data.constraints) {
            extensions.locomotion = {
                type: subtype === 'uav' ? 'aerial' : 'ground',
                max_speed: data.constraints.max_speed ?? data.constraints.maxSpeed ?? 0,
                terrain_capability: [],
            };
        }

        extensions.autonomy_level = 'semi_autonomous';

        return {
            schema_version: CURRENT_SCHEMA_VERSION,
            id: data.entity_id || data.entityId,
            entity_type: 'robot',
            entity_subtype: subtype,
            role: 'executor',
            status: this.mapStateToStatus(this.mapLifecycleState(data.state)),
            position: this.extractPose(data),
            capabilities,
            constraints: this.extractConstraintsToRecord(data),
            comm_status: 'online',
            metadata: data.metadata || {},
            extensions,
        };
    }

    /**
     * 将 Protobuf 解码后的 HumanRegistration/HumanStateUpdate 数据转换为 EntityBase
     * 向后兼容：原 ProtoAdapter.fromHumanProto()
     */
    fromHumanProto(data: Record<string, any>): EntityBase {
        const role = HUMAN_ROLE_MAP[data.role] ?? 'operator';
        const skillLevel = SKILL_LEVEL_MAP[data.skill_level ?? data.skillLevel] ?? 'intermediate';

        const extensions: Record<string, any> = {
            risk_tolerance: 'medium',
            certifications: [],
            equipment: [],
            fatigue_level: 'fresh',
            authority_level: role === 'commander' ? 'commander' : role === 'observer' ? 'observer' : 'operator',
            communication_preference: 'visual',
            skill_level: skillLevel,
        };

        const capabilities = ['command.approve', 'command.override'];
        if (role === 'operator') capabilities.push('system.report', 'communication.notify');
        if (role === 'commander') capabilities.push('command.abort', 'system.report', 'communication.notify');

        return {
            schema_version: CURRENT_SCHEMA_VERSION,
            id: data.entity_id || data.entityId,
            entity_type: 'human',
            entity_subtype: role,
            role,
            status: this.mapStateToStatus(this.mapLifecycleState(data.state)),
            position: this.extractPose(data),
            capabilities,
            constraints: {
                cognitive_load: data.cognitive_load ?? data.cognitiveLoad ?? 0.5,
            },
            comm_status: 'online',
            metadata: data.metadata || {},
            extensions,
        };
    }

    /**
     * 将 Protobuf 解码后的 ObjectRegistration 数据转换为 EntityBase
     * 向后兼容：原 ProtoAdapter.fromObjectProto()
     */
    fromObjectProto(data: Record<string, any>): EntityBase {
        const meta = data.meta || {};
        return {
            schema_version: CURRENT_SCHEMA_VERSION,
            id: data.entity_id || data.entityId,
            entity_type: 'object',
            entity_subtype: meta.object_type || meta.objectType || 'obstacle',
            role: 'static',
            status: 'idle',
            position: this.extractPose(data),
            capabilities: [],
            constraints: {
                is_static: meta.is_static ?? meta.isStatic ?? true,
                traversable: meta.traversable ?? false,
            },
            comm_status: 'online',
            metadata: meta.properties || {},
            extensions: {
                extent: meta.extent,
                material: meta.material,
                ue_class: meta.ue_class || meta.ueClass,
                vertices: meta.vertices,
            },
        };
    }

    /**
     * 根据实体类型自动选择转换方法
     * 向后兼容：原 ProtoAdapter.fromProto()
     */
    fromProto(entityType: string, data: Record<string, any>): EntityBase {
        switch (entityType) {
            case 'human':
            case 'ENTITY_HUMAN':
                return this.fromHumanProto(data);
            case 'object':
            case 'ENTITY_OBJECT':
                return this.fromObjectProto(data);
            default:
                return this.fromMachineProto(data);
        }
    }

    // ── 私有辅助方法 ──────────────────────────

    protected extractPose(data: Record<string, any>): EntityPose {
        if (data.pose) {
            return {
                x: data.pose.x ?? 0,
                y: data.pose.y ?? 0,
                z: data.pose.z ?? 0,
                yaw: data.pose.yaw ?? data.yaw ?? 0,
            };
        }
        if (data.position) {
            return {
                x: data.position.x ?? 0,
                y: data.position.y ?? 0,
                z: data.position.z ?? 0,
                yaw: data.yaw ?? 0,
            };
        }
        return { x: 0, y: 0, z: 0, yaw: 0 };
    }

    protected extractConstraints(data: Record<string, any>) {
        const c = data.constraints;
        if (!c) return undefined;
        return {
            maxSpeed: c.max_speed ?? c.maxSpeed ?? 0,
            maxPayload: c.max_payload ?? c.maxPayload ?? 0,
            maxRange: c.max_range ?? c.maxRange ?? 0,
            maxClimb: c.max_climb ?? c.maxClimb ?? 0,
        };
    }

    protected extractConstraintsToRecord(data: Record<string, any>): Record<string, any> {
        return this.extractConstraints(data) ?? {};
    }

    protected mapLifecycleState(state: any): EntityState {
        if (state === undefined || state === null) return 'IDLE';
        const mapped = LIFECYCLE_STATE_MAP[state];
        if (mapped) return mapped;
        if (typeof state === 'string') {
            const upper = state.toUpperCase();
            if (upper === 'MOVING' || upper === 'NAVIGATING') return 'MOVING';
            if (upper === 'WORKING' || upper === 'RUNNING' || upper === 'BUSY') return 'WORKING';
            if (upper === 'STUCK') return 'STUCK';
            if (upper === 'ERROR' || upper === 'FAULT') return 'ERROR';
            if (upper === 'CHARGING') return 'CHARGING';
            if (upper === 'DEAD') return 'DEAD';
            if (upper === 'DESTROYED') return 'DESTROYED';
            if (upper === 'DISCONNECTED') return 'DISCONNECTED';
        }
        return 'IDLE';
    }

    protected mapStateToStatus(state: EntityState): string {
        switch (state) {
            case 'IDLE': return 'idle';
            case 'MOVING':
            case 'WORKING':
            case 'STUCK':
            case 'CHARGING': return 'active';
            case 'ERROR':
            case 'DEAD':
            case 'DESTROYED':
            case 'DISCONNECTED': return 'offline';
            default: return 'idle';
        }
    }

    protected inferSubtype(data: Record<string, any>): string | undefined {
        const machineType = data.machine_type ?? data.machineType;
        if (machineType !== undefined) {
            return MACHINE_TYPE_MAP[machineType];
        }
        return undefined;
    }

    /**
     * 将 Protobuf 枚举字符串或旧格式 category 归一化为标准 EntityCategory。
     * 支持：ENTITY_HUMAN, ENTITY_MACHINE, ENTITY_OBJECT 等 UE5/ZEP proto 枚举值。
     */
    protected normalizeCategory(raw: string | undefined | null): 'human' | 'machine' | 'object' | null {
        if (!raw) return null;
        switch (raw.toLowerCase()) {
            case 'human':
            case 'entity_human':
            case 'character':
            case 'player':
            case 'npc':
                return 'human';
            case 'machine':
            case 'entity_machine':
            case 'robot':
            case 'uav':
            case 'ugv':
            case 'drone':
            case 'vehicle':
            case 'mech':
                return 'machine';
            case 'object':
            case 'entity_object':
            case 'prop':
            case 'item':
            case 'pickup':
            case 'obstacle':
                return 'object';
            default:
                return null;
        }
    }

    /**
     * 从实体名称/ID/displayName 推断类别，同时支持中英文关键词。
     */
    protected inferCategoryFromName(name: string): 'human' | 'machine' | 'object' | null {
        if (!name) return null;
        const lower = name.toLowerCase();
        // 中文：先匹配 machine（"机器人"中包含"人"，必须先排除）
        if (name.includes('机器狗') || name.includes('机器人') || name.includes('无人机') ||
            name.includes('无人车') || name.includes('车辆') || name.includes('机甲') ||
            name.includes('战犬') || name.includes('飞行器')) {
            return 'machine';
        }
        // 中文 human（排除掉已被 machine 捕获的"机器人"后安全匹配"人"）
        if (name === '人' || name.startsWith('人-') || name.endsWith('-人') ||
            name.includes('操作员') || name.includes('指挥') ||
            name.includes('观察') || name.includes('士兵') || name.includes('玩家')) {
            return 'human';
        }
        if (name.includes('障碍') || name.includes('建筑') || name.includes('墙') ||
            name.includes('物体') || name.includes('补给')) {
            return 'object';
        }
        // 英文关键词
        if (lower.includes('mannequin') || lower.includes('hero') || lower.includes('shooter') ||
            lower.includes('character') || lower.includes('human') || lower.includes('player') ||
            lower.includes('npc')) {
            return 'human';
        }
        if (lower.includes('dog') || lower.includes('warhound') || lower.includes('drone') ||
            lower.includes('uav') || lower.includes('robot') || lower.includes('vehicle') ||
            lower.includes('mech') || lower.includes('ugv')) {
            return 'machine';
        }
        return null;
    }
}
