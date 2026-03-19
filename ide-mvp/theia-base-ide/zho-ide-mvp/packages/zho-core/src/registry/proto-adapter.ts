/**
 * Proto Adapter — Protobuf 到 Base + Extensions 格式的转换器
 *
 * @deprecated 请使用 `../adaptor/proto-entity-adaptor` 中的 ProtoEntityAdaptor。
 *             此文件保留以维持向后兼容，内部实现已委托给 ProtoEntityAdaptor。
 *
 * 转换流程（新）：
 *   UE 发送 Protobuf → Zenoh → ContextIndexer → ProtoEntityAdaptor（EntitySourceAdaptor）→ EntitySnapshot
 */

import {
    EntityBase,
    RobotExtensions,
    HumanExtensions,
    CURRENT_SCHEMA_VERSION,
} from '../common/entity-schema';
import type { EntitySnapshot } from '../context/entity-snapshot';
/** @deprecated 内部委托给 ProtoEntityAdaptor，保留此类仅供向后兼容 */

/** Proto 中 MachineProfile.MachineType 枚举值 → entity_subtype */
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

/** Proto 中 HumanProfile.HumanRole 枚举值 → role */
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

/** Proto 中 HumanProfile.SkillLevel 枚举值 */
const SKILL_LEVEL_MAP: Record<number | string, 'novice' | 'intermediate' | 'expert'> = {
    0: 'novice',
    1: 'intermediate',
    2: 'expert',
    'SKILL_NOVICE': 'novice',
    'SKILL_INTERMEDIATE': 'intermediate',
    'SKILL_EXPERT': 'expert',
};

/** Proto 中 EntityLifecycleState 枚举值 → status */
const LIFECYCLE_STATE_MAP: Record<number | string, string> = {
    0: 'idle',
    1: 'active',
    2: 'active',
    3: 'active',
    4: 'offline',
    5: 'active',
    6: 'offline',
    7: 'offline',
    8: 'offline',
    'ELS_IDLE': 'idle',
    'ELS_MOVING': 'active',
    'ELS_WORKING': 'active',
    'ELS_STUCK': 'active',
    'ELS_ERROR': 'offline',
    'ELS_CHARGING': 'active',
    'ELS_DEAD': 'offline',
    'ELS_DESTROYED': 'offline',
    'ELS_DISCONNECTED': 'offline',
};

export class ProtoAdapter {

    /**
     * 将 Protobuf 解码后的 MachineRegistration / MachineStateUpdate 数据
     * 转换为 EntityBase 格式。
     */
    fromMachineProto(data: Record<string, any>): EntityBase {
        const machineType = data.machine_type ?? data.machineType;
        const subtype = MACHINE_TYPE_MAP[machineType] ?? 'robot';

        const capabilities: string[] = [];
        if (data.capabilities) {
            capabilities.push(...data.capabilities);
        }
        if (data.structured_capabilities || data.structuredCapabilities) {
            const structured = data.structured_capabilities || data.structuredCapabilities || [];
            for (const cap of structured) {
                if (cap.id && !capabilities.includes(cap.id)) {
                    capabilities.push(cap.id);
                }
            }
        }

        const extensions: Partial<RobotExtensions> = {};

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
            status: this.mapLifecycleState(data.state),
            position: this.extractPosition(data),
            capabilities,
            constraints: this.extractConstraints(data),
            comm_status: 'online',
            metadata: data.metadata || {},
            extensions,
        };
    }

    /**
     * 将 Protobuf 解码后的 HumanRegistration / HumanStateUpdate 数据
     * 转换为 EntityBase 格式。
     */
    fromHumanProto(data: Record<string, any>): EntityBase {
        const role = HUMAN_ROLE_MAP[data.role] ?? 'operator';
        const skillLevel = SKILL_LEVEL_MAP[data.skill_level ?? data.skillLevel] ?? 'intermediate';

        const extensions: Partial<HumanExtensions> = {
            risk_tolerance: 'medium',
            certifications: [],
            equipment: [],
            fatigue_level: 'fresh',
            authority_level: role === 'commander' ? 'commander' : role === 'observer' ? 'observer' : 'operator',
            communication_preference: 'visual',
            skill_level: skillLevel,
        };

        const capabilities = [
            'command.approve',
            'command.override',
        ];

        if (role === 'operator') {
            capabilities.push('system.report', 'communication.notify');
        }
        if (role === 'commander') {
            capabilities.push('command.abort', 'system.report', 'communication.notify');
        }

        return {
            schema_version: CURRENT_SCHEMA_VERSION,
            id: data.entity_id || data.entityId,
            entity_type: 'human',
            entity_subtype: role,
            role,
            status: this.mapLifecycleState(data.state),
            position: this.extractPosition(data),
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
     * 将 Protobuf 解码后的 ObjectRegistration 数据
     * 转换为 EntityBase 格式。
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
            position: this.extractPosition(data),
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

    /**
     * 将 EntitySnapshot 转换为 EntityBase 格式（用于 Registry 注册）
     */
    snapshotToEntityBase(snapshot: EntitySnapshot): EntityBase {
        return {
            schema_version: CURRENT_SCHEMA_VERSION,
            id: snapshot.entityId,
            entity_type: snapshot.entityType,
            entity_subtype: snapshot.entitySubtype || snapshot.entityType,
            role: snapshot.role || 'unknown',
            status: snapshot.state.toLowerCase(),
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

    protected extractPosition(data: Record<string, any>): { x: number; y: number; z: number } {
        if (data.pose) {
            return {
                x: data.pose.x ?? 0,
                y: data.pose.y ?? 0,
                z: data.pose.z ?? 0,
            };
        }
        if (data.position) {
            return {
                x: data.position.x ?? 0,
                y: data.position.y ?? 0,
                z: data.position.z ?? 0,
            };
        }
        return { x: 0, y: 0, z: 0 };
    }

    protected extractConstraints(data: Record<string, any>): Record<string, any> {
        const c = data.constraints;
        if (!c) return {};
        return {
            max_speed: c.max_speed ?? c.maxSpeed ?? 0,
            max_payload: c.max_payload ?? c.maxPayload ?? 0,
            max_range: c.max_range ?? c.maxRange ?? 0,
            max_climb: c.max_climb ?? c.maxClimb ?? 0,
        };
    }

    protected mapLifecycleState(state: any): string {
        if (state === undefined || state === null) return 'idle';
        const mapped = LIFECYCLE_STATE_MAP[state];
        if (mapped) return mapped;
        if (typeof state === 'string') return state.toLowerCase();
        return 'idle';
    }
}
