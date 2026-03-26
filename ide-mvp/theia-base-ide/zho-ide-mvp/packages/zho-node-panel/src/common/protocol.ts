/**
 * 节点面板通用协议定义
 * ZEP (Zenoh Entity Protocol) 标准消息格式
 */

import { EntityCapability } from 'zho-core/lib/common/task-context';

export { EntityCapability };

export const ZHO_NODE_PANEL_ID = 'zho-node-panel';
export const ZHO_NODE_PANEL_LABEL = '人机物描述';

export const MINIMAP_ID = 'zho-minimap';
export const MINIMAP_LABEL = '辅助地图';

export const NODE_PANEL_ID = ZHO_NODE_PANEL_ID;
export const NODE_PANEL_LABEL = ZHO_NODE_PANEL_LABEL;

// ===== ZEP Topic 常量 =====
export const ZEP_TOPICS = {
    ENTITY_REGISTRY: 'zho/entity/registry',
    ENTITY_STATE: 'zho/entity/*/state',
    ENTITY_EVENT: 'zho/entity/*/event',
    ENTITY_CONTROL_PATH: 'zho/entity/*/control/path',
    ENTITY_CONTROL_TELEPORT: 'zho/entity/*/control/teleport',
    // 旧 topic（向后兼容）
    LEGACY_DEVICE_STATE: 'zho/device/*/state',
    LEGACY_ACTOR_REGISTRY: 'actor/registry/sync',
} as const;

// ===== ZEP 消息格式 =====

export interface ZepEntityRegistration {
    entityId: string;
    category: EntityCategory;
    displayName: string;
    action: 'register' | 'unregister';
    capabilities?: string[];
    metadata?: Record<string, unknown>;
}

export interface ZepEntityState {
    entityId: string;
    category: EntityCategory;
    pose: { x: number; y: number; z: number; yaw?: number };
    state: string;
    timestamp: number;
    properties?: Record<string, unknown>;
}

export interface ZepEntityEvent {
    entityId: string;
    eventType: string;
    data?: Record<string, unknown>;
    timestamp: number;
}

export interface ZepTeleportCommand {
    entityId: string;
    pose: { x: number; y: number; z: number; yaw?: number };
    timestamp: number;
}

// ===== 节点/实体数据结构 =====

/** @deprecated Use EntityCapability from zho-core instead */
export type EntityCapabilityInfo = EntityCapability;

/**
 * "物"类实体的结构化元数据，来源于 UE NavMesh / 场景上报
 */
export interface ObjectMeta {
    /** 物体子类型，如 building / wall / tree / rock / vehicle_wreck */
    objectType?: string;
    /** 碰撞/包围盒半径 (x=halfWidth, y=halfDepth, z=halfHeight) */
    extent?: { x: number; y: number; z: number };
    /** 2D 多边形轮廓顶点 (用于辅助地图非矩形障碍物的绘制) */
    vertices?: number[][];
    /** 是否为静态障碍物（不可移动） */
    isStatic?: boolean;
    /** 是否可通行（false=完全阻挡, true=可穿越但有减速） */
    traversable?: boolean;
    /** 材质/表面类型，如 concrete / grass / metal */
    material?: string;
    /** UE 中的原始 Actor Class 名称 */
    ueClass?: string;
    /** 自定义扩展属性 */
    properties?: Record<string, unknown>;
}

export interface NodeInfo {
    nodeId: string;
    nodeType: string;
    online: boolean;
    lastHeartbeat: number;
    capabilities?: string[];
    structuredCapabilities?: EntityCapabilityInfo[];
    pose?: { x: number; y: number; z: number; yaw?: number };
    entityState?: string;
    battery?: number;
    category?: EntityCategory;
    displayName?: string;
    extent?: { x: number; y: number; z: number };
    /** "物"类实体的结构化元数据 */
    objectMeta?: ObjectMeta;
    /** 所属实体 ID（UE 注册设备时 metadata.owner 透传） */
    owner?: string;
    /** 设备类型（UE 注册设备时 metadata.device_type 透传） */
    deviceType?: string;
}

export type EntityCategory = 'human' | 'machine' | 'object';

export interface EntityMeta {
    id: string;
    name: string;
    category: EntityCategory;
    position?: { x: number; y: number; z: number };
    state?: string;
    lastUpdated?: number;
    capabilities?: EntityCapabilityInfo[];
    /** "物"类实体的结构化元数据 */
    objectMeta?: ObjectMeta;
    /** FSM 当前状态（来自 HMTA Service py_trees tick 快照） */
    fsmState?: string;
    /** 约束信息（来自 HMTA Service 实体注册） */
    constraints?: {
        maxSpeed?: number;
        maxPayload?: number;
        maxRange?: number;
        maxClimb?: number;
        [key: string]: any;
    };
    /** 所属实体 ID（UE 注册设备时 metadata.owner 透传） */
    owner?: string;
    /** 设备类型（如 ring / xr_glasses / glove） */
    deviceType?: string;
    /** 从属设备列表（swimlane-view 运行时填充，不来自 UE） */
    devices?: EntityMeta[];
}

export type ApprovalStatus = 'pending' | 'approved' | 'rejected' | 'auto_approved';

export interface SwimLaneEntry {
    id: string;
    entityId: string;
    category: EntityCategory;
    timestamp: number;
    description: string;
    source: 'system' | 'path_planning' | 'path_execute' | 'manual' | 'manual_waypoint' | 'event' | 'workflow';
    eventType?: string;
    approvalStatus?: ApprovalStatus;
    workflowExecutionId?: string;
}

// ===== 历史快照（回溯功能） =====

export interface HistoryEntityState {
    entityId: string;
    category: EntityCategory;
    displayName: string;
    pose: { x: number; y: number; z: number; yaw?: number };
    state: string;
}

export interface HistorySnapshot {
    timestamp: number;
    entities: Map<string, HistoryEntityState>;
}

// ===== 分类工具函数 =====

const SYSTEM_NODE_TYPES = new Set(['unreal', 'ue5', 'python', 'cli', 'worker']);
const VALID_CATEGORIES = new Set<string>(['human', 'machine', 'object']);

export function isSystemNode(nodeType: string): boolean {
    return SYSTEM_NODE_TYPES.has(nodeType);
}

export function isValidCategory(value: string | undefined): value is EntityCategory {
    return !!value && VALID_CATEGORIES.has(value);
}

/**
 * 将任意类型字符串映射到 EntityCategory。
 * 支持协议标准值和旧格式值（robot→machine 等）。
 */
export function toEntityCategory(typeStr: string | undefined): EntityCategory | null {
    if (!typeStr) return null;
    if (isSystemNode(typeStr)) return null;
    if (isValidCategory(typeStr)) return typeStr;
    switch (typeStr.toLowerCase()) {
        // ZEP / Protobuf 枚举字符串（UE5 发出的 ENTITY_* 格式）
        case 'entity_human':
        case 'character':
        case 'player':
        case 'npc':
            return 'human';
        case 'entity_machine':
        case 'entity_robot':
        case 'robot':
        case 'robot_dog':
        case 'dog':
        case 'uav':
        case 'ugv':
        case 'drone':
        case 'vehicle':
        case 'mech':
            return 'machine';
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

/** @deprecated 使用 toEntityCategory 代替 */
export function nodeTypeToCategory(nodeType: string): EntityCategory | null {
    return toEntityCategory(nodeType);
}

/**
 * 将 NodeInfo 转为 EntityMeta。
 * 依次尝试：node.category → node.nodeType → 默认 object。
 */
export function nodeToEntityMeta(node: NodeInfo): EntityMeta | null {
    if (isSystemNode(node.nodeType)) return null;
    const category = toEntityCategory(node.category) || toEntityCategory(node.nodeType) || 'object';
    const displayName = node.displayName || node.nodeId;
    const meta: EntityMeta = {
        id: node.nodeId,
        name: displayName,
        category,
        position: node.pose ? { x: node.pose.x, y: node.pose.y, z: node.pose.z } : undefined,
        state: node.entityState,
        lastUpdated: node.lastHeartbeat,
    };
    if (node.owner) {
        meta.owner = node.owner;
    }
    if (node.deviceType) {
        meta.deviceType = node.deviceType;
    }
    if (category === 'object' && node.objectMeta) {
        meta.objectMeta = node.objectMeta;
    } else if (category === 'object' && !node.owner) {
        // Only attach objectMeta for real standalone objects, not owned devices
        meta.objectMeta = {
            objectType: node.nodeType !== 'object' ? node.nodeType : undefined,
            extent: node.extent,
        };
    }
    return meta;
}

export const CATEGORY_LABELS: Record<EntityCategory, string> = {
    human: '人',
    machine: '机',
    object: '物',
};

export const NodePanelCommands = {
    TOGGLE: {
        id: 'zho.nodePanel.toggle',
        label: 'Toggle World Model Panel'
    },
    REFRESH: {
        id: 'zho.nodePanel.refresh',
        label: 'Refresh Node List'
    }
};

export const MinimapCommands = {
    TOGGLE: {
        id: 'zho.minimap.toggle',
        label: 'Toggle Auxiliary Map'
    }
};

// ===== 语义场景图 (SSSG) 数据结构 =====

export interface SceneMapFloor {
    id: number;
    name: string;
    z_range: { min: number; max: number };
    is_default?: boolean;
}

export interface SceneMapZone {
    id: string;
    display_name: string;
    type: string;
    floor: number;
    floor_name?: string;
    shape?: 'polygon' | 'circle';
    boundary_2d?: Array<{ x: number; y: number }>;
    z_range?: { min: number; max: number };
    center?: { x: number; y: number };
    radius?: number;
    connects_floors?: number[];
    semantics?: Record<string, string>;
    tags?: string[];
    navigable?: boolean;
    description?: string;
}

export interface SceneMapLandmark {
    id: string;
    display_name: string;
    type: string;
    position: { x: number; y: number; z: number };
    floor?: number;
    zone_id?: string;
    facing_deg?: number;
    extent?: { x: number; y: number; z: number };
}

export interface SceneMapPOI {
    id: string;
    display_name: string;
    type: string;
    sub_type?: string;
    position: { x: number; y: number; z: number };
    zone_id?: string;
    confidence?: number;
    confirmed?: boolean;
    source?: string;
    source_entity?: string;
    ttl_sec?: number;
}

export interface SceneMapData {
    version: string;
    scene_id?: string;
    scene_name?: string;
    timestamp?: number;
    world_frame: {
        origin_ue?: { x: number; y: number; z: number };
        north_axis?: string;
        north_yaw_offset?: number;
        up_axis?: string;
        unit?: string;
        human_unit?: string;
        scale_factor?: number;
        bounds: { min: { x: number; y: number }; max: { x: number; y: number } };
    };
    floors?: SceneMapFloor[];
    zones: SceneMapZone[];
    landmarks: SceneMapLandmark[];
    topology?: Array<{
        from_zone: string;
        to_zone: string;
        type: string;
        vertical_type?: string;
        via_landmark?: string;
        distance_m?: number;
    }>;
    pois: SceneMapPOI[];
}
