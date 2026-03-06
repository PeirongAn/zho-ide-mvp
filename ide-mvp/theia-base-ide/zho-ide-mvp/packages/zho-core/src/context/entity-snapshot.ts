/**
 * Entity Snapshot - 实体上下文快照数据结构
 */

export type EntityState =
    | 'IDLE' | 'MOVING' | 'WORKING' | 'STUCK' | 'ERROR' | 'CHARGING'
    | 'DEAD' | 'DESTROYED' | 'DISCONNECTED';

export interface EntityConstraints {
    maxSpeed: number;         // m/s
    maxPayload: number;       // kg
    maxRange: number;         // meters (基于电量动态计算)
    maxClimb: number;         // meters
}

export interface EntityPose {
    x: number;
    y: number;
    z: number;
    yaw: number;              // radians
}

export interface EntityVelocity {
    linearX: number;
    linearY: number;
    angularZ: number;
}

/**
 * 实体上下文快照
 */
export interface EntitySnapshot {
    entityId: string;
    entityType: string;
    displayName?: string;
    pose: EntityPose;
    battery: number;              // 0.0 ~ 1.0
    state: EntityState;
    velocity?: EntityVelocity;
    capabilities: string[];
    constraints: EntityConstraints;
    sensorStatus: Map<string, 'OK' | 'WARN' | 'FAIL'>;
    lastUpdated: number;
}

/**
 * 默认物理极限（静态元数据）
 * 不同类型实体的默认约束参数
 */
export const DEFAULT_ENTITY_CONSTRAINTS: Record<string, EntityConstraints> = {
    uav: {
        maxSpeed: 15,         // 15 m/s
        maxPayload: 2,        // 2 kg
        maxRange: 5000,       // 5 km (满电)
        maxClimb: 120,        // 120 m
    },
    robot: {
        maxSpeed: 2,          // 2 m/s
        maxPayload: 20,       // 20 kg
        maxRange: 3000,       // 3 km (满电)
        maxClimb: 0.3,        // 0.3 m (越障)
    },
    default: {
        maxSpeed: 1,
        maxPayload: 0,
        maxRange: 1000,
        maxClimb: 0,
    },
};

/**
 * 根据电量计算动态约束
 */
export function computeDynamicConstraints(
    baseConstraints: EntityConstraints,
    battery: number
): EntityConstraints {
    // 预留 20% 电量作为安全余量
    const effectiveBattery = Math.max(0, battery - 0.2);
    return {
        ...baseConstraints,
        maxRange: baseConstraints.maxRange * effectiveBattery,
    };
}
