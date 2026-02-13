/**
 * Plan Mode Protocol - 模块 3 数据类型定义
 */

// =============================================
// 共享基础类型
// =============================================

export interface EntityRef {
    id: string;           // "dog-A", "uav-001"
    type: string;         // "robot", "uav", "scene"
}

export interface GeoPoint {
    x: number;
    y: number;
    z: number;
}

// =============================================
// A. 意图解析器 (Intent Resolver)
// =============================================

export type MissionType = 'IMMEDIATE' | 'PLANNING';

export interface MissionGoal {
    id: string;
    type: MissionType;
    action: string;               // "patrol", "move", "inspect"
    targets: EntityRef[];
    location?: GeoPoint;
    params: Record<string, any>;
    confidence: number;           // 0.0 ~ 1.0
    rawInput: string;
    timestamp: number;
}

// =============================================
// B. 上下文索引器 (Context Indexer)
// =============================================

export type EntityState = 'IDLE' | 'WORKING' | 'ERROR' | 'CHARGING';

export interface EntityContext {
    entityId: string;
    entityType: string;
    pose: { x: number; y: number; z: number; yaw: number };
    battery: number;              // 0.0 ~ 1.0
    state: EntityState;
    velocity?: { linearX: number; linearY: number; angularZ: number };
    capabilities: string[];
    constraints: EntityConstraints;
    sensorStatus: Record<string, 'OK' | 'WARN' | 'FAIL'>;
    lastUpdated: number;
}

export interface EntityConstraints {
    maxSpeed: number;
    maxPayload: number;
    maxRange: number;             // 基于电量计算的剩余活动范围
    maxClimb: number;
}

// =============================================
// C. 生成式规划器 (Generative Planner)
// =============================================

export interface AtomicAction {
    seq: number;
    type: string;                 // "MOVE", "SCAN", "WAIT", "PICK", "DROP"
    targetEntity: string;
    params: Record<string, any>;
    expectedDuration: number;     // ms
    preconditions?: string[];
    postconditions?: string[];
}

export type ConstraintSeverity = 'INFO' | 'WARNING' | 'CRITICAL';

export interface ConstraintCheck {
    name: string;
    passed: boolean;
    message: string;
    severity: ConstraintSeverity;
}

export interface ShadowSimResult {
    passed: boolean;
    collisions: number;
    warnings: string[];
    estimatedPath?: GeoPoint[];
}

export type PlanState =
    | 'PROPOSED'
    | 'PENDING_APPROVAL'
    | 'APPROVED'
    | 'REJECTED'
    | 'MODIFIED'
    | 'EXECUTING'
    | 'COMPLETED'
    | 'FAILED';

export interface ProposedPlan {
    id: string;
    missionGoalId: string;
    confidence: number;
    steps: AtomicAction[];
    constraints: ConstraintCheck[];
    shadowSimResult?: ShadowSimResult;
    estimatedDuration: number;
    estimatedEnergyCost: number;
    state: PlanState;
    createdAt: number;
    modifiedAt?: number;
}

// =============================================
// D. 决策门控 (Decision Gate)
// =============================================

export type DecisionType = 'APPROVE' | 'MODIFY' | 'REJECT';

export interface PlanDecision {
    planId: string;
    decision: DecisionType;
    operator: string;
    modifiedParams?: Record<string, any>;
    reason?: string;
    timestamp: number;
}

// =============================================
// E. 执行监控与重规划 (Executor & Re-Planner)
// =============================================

export interface ActionSignal {
    planId: string;
    stepSeq: number;
    targetEntity: string;
    actionType: string;
    params: Record<string, any>;
    timestamp: number;
}

export type FeedbackStatus = 'ON_TRACK' | 'MINOR_DEVIATION' | 'MAJOR_DEVIATION' | 'ANOMALY';

export interface FeedbackReport {
    planId: string;
    stepSeq: number;
    entityId: string;
    actualPose: GeoPoint;
    expectedPose: GeoPoint;
    deviation: number;            // 偏差距离 (米)
    timeDeviation: number;        // 时间偏差 (ms)
    status: FeedbackStatus;
    timestamp: number;
}

export interface ReplanRequest {
    planId: string;
    reason: string;
    failedStepSeq: number;
    triggerFeedback: FeedbackReport;
    timestamp: number;
}

// =============================================
// F. 空间输入 (Spatial Input)
// =============================================

/** 空间输入来源 */
export type SpatialInputSource = 'ring' | 'controller' | 'mouse' | 'touch' | 'gaze';

/** 空间打点事件 — UE5 → IDE */
export interface SpatialPointEvent {
    /** 输入来源 */
    source: SpatialInputSource;
    /** 打点坐标（UE5 世界坐标，单位：厘米，需转换） */
    point: GeoPoint;
    /** 可选：点击到的 Actor ID */
    hitActor?: string;
    /** 可选：点击的法线方向 */
    hitNormal?: GeoPoint;
    /** 指定目标实体（如 "dog-01"），留空则由系统自动匹配 */
    targetEntity?: string;
    /** 指定目标实体类型（如 "robot"），留空则默认 "robot" */
    targetEntityType?: string;
    /** 时间戳 */
    timestamp: number;
}

/** 空间输入处理结果 */
export interface SpatialInputResult {
    goal: MissionGoal;
    plan?: ProposedPlan;
    decision?: PlanDecision;
    executed?: boolean;
}

// =============================================
// Zenoh Topic 常量
// =============================================

export const PlanTopics = {
    /** 规划器 → 决策门控 */
    proposed: (planId: string) => `zho/plan/${planId}/proposed`,
    /** 决策门控 → 执行器 */
    decision: (planId: string) => `zho/plan/${planId}/decision`,
    /** 执行状态实时更新 */
    execution: (planId: string) => `zho/plan/${planId}/execution`,
    /** 执行反馈 */
    feedback: (planId: string) => `zho/plan/${planId}/feedback`,
    /** 重规划请求 */
    replan: (planId: string) => `zho/plan/${planId}/replan`,
    /** 影子推演 */
    shadow: (planId: string) => `zho/plan/${planId}/shadow`,
    /** 实体快照 */
    contextSnapshot: (entityId: string) => `zho/context/${entityId}/snapshot`,
    /** 上下文查询 */
    contextQuery: 'zho/context/query',
    /** 空间打点事件（UE5 → IDE） */
    spatialPoint: 'zho/input/spatial/point',
} as const;
