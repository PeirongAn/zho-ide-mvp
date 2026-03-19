/**
 * TaskContext — 人机协同操作系统的核心任务上下文类型定义
 *
 * 设计原则：
 *  - 可扩展：新任务类型只需注册 TaskTemplate，不改核心代码
 *  - 数据优先：AllocationRecord 记录人机分配数据，为 Runtime 学习积累素材
 *  - 泛化：input / planResult / contextFeatures 使用 Record<string, unknown> 适配任意任务类型
 */

import { EntityCategory } from '../node/workflow-types';

// ===== 任务类型 — 字符串联合，可扩展 =====

export type TaskType = 'path_planning' | 'patrol' | 'inspection' | 'transport' | (string & {});

// ===== 实体能力画像 =====

export interface EntityCapability {
    id: string;
    type?: 'sensor' | 'actuator' | 'locomotion' | 'compute' | (string & {});
    name: string;
    params?: Record<string, unknown>;
    enabled?: boolean
}

export interface EntityProfile {
    entityId: string;
    category: EntityCategory;
    displayName: string;
    capabilities: EntityCapability[];
    constraints?: Record<string, unknown>;
}

// ===== 审批策略 =====

export interface ApprovalPolicy {
    mode: 'always' | 'never' | 'auto';
    cozeDecisionWorkflowId?: string;
    riskThreshold?: number;
}

// ===== 仪表盘配置 =====

export interface DashboardComponentConfig {
    id: string;
    type: string;
    title: string;
    dataKey?: string;
    props?: Record<string, unknown>;
}

export interface DashboardConfig {
    layout: 'grid-2x2' | 'grid-1x2' | 'stack' | (string & {});
    components: DashboardComponentConfig[];
}

// ===== 任务建议 =====

export interface TaskSuggestion {
    type: 'approval_hint' | 'param_hint' | 'dashboard_hint';
    message: string;
    source: string;
    confidence: number;
}

// ===== 任务模板 =====

export interface FieldSchema {
    type: 'string' | 'number' | 'position' | 'entity_ref' | 'json';
    label: string;
    required?: boolean;
}

export interface TaskTemplate {
    id: string;
    name: string;
    taskType: TaskType;
    cozeWorkflowId?: string;
    requiredCapabilities?: string[];
    inputSchema: Record<string, FieldSchema>;
    defaultAllocation: AllocationTarget;
    approvalPolicy: ApprovalPolicy;
    defaultDashboardConfig?: DashboardConfig;
}

// ===== 分配目标 =====

export type AllocationTarget = 'human' | 'machine' | 'collaborative';

// ===== TaskContext — 核心对象 =====

export type TaskPhase =
    | 'created'
    | 'planning'
    | 'awaiting_approval'
    | 'approved'
    | 'executing'
    | 'completed'
    | 'failed'
    | 'rejected';

export interface TaskEntity {
    entityId: string;
    role: 'primary' | 'secondary' | 'observer';
    category: EntityCategory;
    displayName?: string;
}

export interface TaskDecision {
    decision: 'approve' | 'modify' | 'reject';
    decidedBy: 'human' | 'auto';
    decidedAt: number;
    latencyMs: number;
    reason?: string;
}

export interface TaskExecution {
    startedAt: number;
    completedAt?: number;
    estimatedDurationSec?: number;
    actualDurationSec?: number;
    progress: number;
    outcome?: 'success' | 'partial' | 'failed';
}

export interface InterventionRecord {
    action: string;
    timestamp: number;
    latencyMs?: number;
}

export interface StepRecord {
    stepId: string;
    stepName: string;
    startedAt: number;
    completedAt?: number;
    success: boolean;
}

export interface AllocationRecord {
    overallAllocation: AllocationTarget;
    humanInterventions: InterventionRecord[];
    machineSteps: StepRecord[];
}

/**
 * 作战/任务原则（来自设计文档 1.3.3）
 */
export interface TaskDoctrine {
    formation?: string;
    human_exposure_policy?: string;
    approval_required_before?: string[];
    fallback_on_detection?: string;
}

export interface TaskContext {
    id: string;
    templateId: string;
    taskType: TaskType;
    taskName: string;

    phase: TaskPhase;
    createdAt: number;
    updatedAt: number;

    entities: TaskEntity[];

    input: Record<string, unknown>;
    planResult?: Record<string, unknown>;

    decision?: TaskDecision;
    execution?: TaskExecution;
    allocation: AllocationRecord;
    contextFeatures: Record<string, unknown>;

    dashboardConfig?: DashboardConfig;
    suggestions?: TaskSuggestion[];

    /** 作战原则（新增，来自设计文档 1.3.3） */
    doctrine?: TaskDoctrine;
    /** 成功条件列表 */
    success_criteria?: string[];
    /** 自然语言补充意图（帮助 LLM 消歧） */
    natural_language_intent?: string;
    /** 硬约束列表（不可违反） */
    hard_constraints?: string[];
}

// ===== 任务反馈报告 =====

export interface AutoFeedbackMetrics {
    outcome: 'success' | 'partial' | 'failed';
    plannedDurationSec: number;
    actualDurationSec: number;
    timeEfficiency: number;
    waypointsPlanned: number;
    waypointsReached: number;
    completionRate: number;
    maxDeviation?: number;
    avgDeviation?: number;
}

export interface HumanFeedback {
    score: number;
    tags: string[];
    comment?: string;
    ratedAt: number;
    ratedBy: string;
}

export interface TaskFeedbackReport {
    taskContextId: string;
    entityId: string;
    capabilityId: string;
    timestamp: number;
    auto: AutoFeedbackMetrics;
    human?: HumanFeedback;
    /** 执行期间人工干预次数（用于计算干预率） */
    interventionCount?: number;
}

// ===== 能力调整记录 =====

export interface CapabilityAdjustment {
    field: string;
    oldValue: string;
    newValue: string;
    reason: string;
    timestamp: number;
}

// ===== TaskContext 变更事件 =====

export type TaskContextEventType =
    | 'created'
    | 'phase_changed'
    | 'decision_made'
    | 'execution_started'
    | 'progress_updated'
    | 'completed';

export interface TaskContextEvent {
    taskContextId: string;
    eventType: TaskContextEventType;
    taskContext: TaskContext;
    timestamp: number;
}
