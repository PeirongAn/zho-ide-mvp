// =============================================
// 共享基础类型
// =============================================

export interface GeoPoint {
  x: number;
  y: number;
  z: number;
}

export enum EntityCategory {
  ENTITY_HUMAN = "ENTITY_HUMAN",
  ENTITY_MACHINE = "ENTITY_MACHINE",
  ENTITY_OBJECT = "ENTITY_OBJECT",
}

export enum EntityLifecycleState {
  ELS_IDLE = "IDLE",
  ELS_MOVING = "MOVING",
  ELS_WORKING = "WORKING",
  ELS_STUCK = "STUCK",
  ELS_ERROR = "ERROR",
  ELS_CHARGING = "CHARGING",
  ELS_DEAD = "DEAD",
  ELS_DESTROYED = "DESTROYED",
  ELS_DISCONNECTED = "DISCONNECTED",
}

export interface EntityRef {
  id: string;
  type: string;
}

// =============================================
// Human Types
// =============================================

export enum HumanRole {
  ROLE_OPERATOR = "ROLE_OPERATOR",
  ROLE_COMMANDER = "ROLE_COMMANDER",
  ROLE_OBSERVER = "ROLE_OBSERVER",
  ROLE_NPC = "ROLE_NPC",
}

export enum SkillLevel {
  SKILL_NOVICE = "NOVICE",
  SKILL_INTERMEDIATE = "INTERMEDIATE",
  SKILL_EXPERT = "EXPERT",
}

export interface HumanProfile {
  entity_id: string;
  display_name: string;
  role: HumanRole;
  skill_level: SkillLevel;
  cognitive_load: number; // 0.0 ~ 1.0
  supervised_entities: string[];
  properties: Record<string, string>;
  pose?: GeoPoint;
  state?: EntityLifecycleState;
}

// =============================================
// Machine Types
// =============================================

export enum MachineType {
  MT_ROBOT = "ROBOT",
  MT_UAV = "UAV",
  MT_VEHICLE = "VEHICLE",
  MT_MECH = "MECH",
  MT_OTHER = "OTHER",
}

export interface EntityVelocityVec {
  linear_x: number;
  linear_y: number;
  angular_z: number;
}

export interface EntityConstraints {
  max_speed: number; // m/s
  max_payload: number; // kg
  max_range: number; // meters
  max_climb: number; // meters
}

export interface MachineCapability {
  id: string;
  type: string;
  name: string;
  params: Record<string, string>;
}

export interface MachineProfile {
  entity_id: string;
  display_name: string;
  machine_type: string;
  state: EntityLifecycleState;
  battery: number; // 0.0 ~ 1.0
  pose: GeoPoint;
  velocity?: EntityVelocityVec;
  capabilities: MachineCapability[];
  constraints: EntityConstraints;
  sensor_status: Record<string, string>;
  properties: Record<string, string>;
}

// =============================================
// Object Types
// =============================================

export interface ObjectMeta {
  object_type: string; // building, wall, tree, rock, vehicle_wreck, sensor, supply_point
  extent: GeoPoint; // half-extent
  is_static: boolean;
  traversable: boolean;
  material: string; // concrete, grass, metal, wood, water
  ue_class?: string;
  properties: Record<string, string>;
}

export interface ObjectProfile {
  entity_id: string;
  display_name: string;
  meta: ObjectMeta;
  position: GeoPoint;
  state: EntityLifecycleState;
}

// =============================================
// Task Types
// =============================================

export enum TaskPhase {
  PHASE_CREATED = "CREATED",
  PHASE_PLANNING = "PLANNING",
  PHASE_AWAITING_APPROVAL = "AWAITING_APPROVAL",
  PHASE_APPROVED = "APPROVED",
  PHASE_EXECUTING = "EXECUTING",
  PHASE_COMPLETED = "COMPLETED",
  PHASE_FAILED = "FAILED",
  PHASE_REJECTED = "REJECTED",
}

export enum AllocationTarget {
  ALLOC_HUMAN = "HUMAN",
  ALLOC_MACHINE = "MACHINE",
  ALLOC_COLLABORATIVE = "COLLABORATIVE",
}

export enum TaskRole {
  ROLE_PRIMARY = "PRIMARY",
  ROLE_SECONDARY = "SECONDARY",
  ROLE_OBSERVER = "OBSERVER",
}

export interface TaskEntity {
  entity_id: string;
  role: TaskRole;
  category: EntityCategory;
  display_name: string;
}

export enum ExecutionOutcome {
  EXEC_SUCCESS = "SUCCESS",
  EXEC_PARTIAL = "PARTIAL",
  EXEC_FAILED = "FAILED",
}

export interface TaskExecutionState {
  started_at: number;
  completed_at?: number;
  estimated_duration_sec: number;
  actual_duration_sec?: number;
  progress: number; // 0.0 ~ 1.0
  outcome?: ExecutionOutcome;
}

export interface TaskDecisionRecord {
  decision: "APPROVE" | "MODIFY" | "REJECT";
  decided_by: "HUMAN" | "AUTO";
  decided_at: number;
  latency_ms: number;
  reason?: string;
}

export interface TaskContextProto {
  id: string;
  template_id?: string;
  task_type: string;
  task_name: string;
  phase: TaskPhase;
  created_at: number;
  updated_at: number;
  entities: TaskEntity[];
  input?: Record<string, string>;
  plan_result?: Record<string, string>;
  decision?: TaskDecisionRecord;
  execution?: TaskExecutionState;
  allocation?: AllocationTarget;
  context_features?: Record<string, string>;
}
