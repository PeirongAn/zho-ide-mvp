/**
 * Entity Schema — Base + Extensions 多态 JSON 模型
 *
 * 统一的实体描述接口，替代分散的 human.proto / machine.proto 独立定义。
 * 所有实体共享 Base Schema，通过 extensions 容纳子类特有字段。
 *
 * 设计原则：
 * - capabilities 决定实体能被分配哪些任务
 * - constraints 是硬约束，Validator 依此校验
 * - extensions 是子类扩展入口，框架层视为不透明 object
 */

// ===== Position =====

export interface EntityPosition {
    x: number;
    y: number;
    z: number;
    zone?: string;
}

// ===== Base Schema（所有实体共有）=====

export interface EntityBase {
    schema_version: string;
    id: string;
    entity_type: 'robot' | 'human' | (string & {});
    entity_subtype: string;
    role: string;
    status: 'idle' | 'active' | 'offline' | (string & {});
    position: EntityPosition;
    capabilities: string[];
    constraints: Record<string, any>;
    comm_status: 'online' | 'degraded' | 'offline';
    metadata?: Record<string, any>;
    extensions: Record<string, any>;
}

// ===== Robot Extensions（entity_type = "robot"）=====

export interface SensorSpec {
    type: string;
    model: string;
    status: 'active' | 'standby' | 'fault' | (string & {});
    range?: number;
}

export interface ActuatorSpec {
    type: string;
    model: string;
    status: string;
}

export interface RobotExtensions {
    sensors: SensorSpec[];
    actuators: ActuatorSpec[];
    battery: {
        level: number;
        max_duration_min: number;
        charging_status: 'charging' | 'discharging' | 'full' | (string & {});
    };
    locomotion: {
        type: string;
        max_speed: number;
        terrain_capability: string[];
    };
    autonomy_level: 'teleoperated' | 'semi_autonomous' | 'fully_autonomous';
    payload?: Record<string, any>;
    firmware_version?: string;
    failure_modes?: string[];
}

// ===== Human Extensions（entity_type = "human"）=====

export interface EquipmentSpec {
    type: string;
    name: string;
    status: string;
}

export interface HumanExtensions {
    risk_tolerance: 'low' | 'medium' | 'high';
    skill_level?: 'novice' | 'intermediate' | 'expert';
    certifications: string[];
    equipment: EquipmentSpec[];
    fatigue_level: 'fresh' | 'moderate' | 'fatigued';
    authority_level: 'observer' | 'operator' | 'commander';
    communication_preference: 'voice' | 'visual' | 'haptic';
    max_exposure_duration_min?: number;
    decision_style?: string;
}

// ===== 类型守卫 =====

export function isRobotEntity(entity: EntityBase): boolean {
    return entity.entity_type === 'robot';
}

export function isHumanEntity(entity: EntityBase): boolean {
    return entity.entity_type === 'human';
}

/**
 * 从 EntityBase 中提取强类型的 Robot Extensions。
 * 框架层不校验 extensions 内容，业务层按需提取。
 */
export function getRobotExtensions(entity: EntityBase): RobotExtensions | undefined {
    if (!isRobotEntity(entity)) return undefined;
    return entity.extensions as RobotExtensions;
}

/**
 * 从 EntityBase 中提取强类型的 Human Extensions
 */
export function getHumanExtensions(entity: EntityBase): HumanExtensions | undefined {
    if (!isHumanEntity(entity)) return undefined;
    return entity.extensions as HumanExtensions;
}

export const CURRENT_SCHEMA_VERSION = '1.0.0';
