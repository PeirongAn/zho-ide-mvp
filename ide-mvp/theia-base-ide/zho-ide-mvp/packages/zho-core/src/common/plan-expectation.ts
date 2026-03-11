/**
 * PlanExpectation — 方案预期指标，"上帝视角"绩效面板的核心数据结构
 *
 * 在 GanttPlan 生成后立即计算，覆盖四个阶段：
 *   方案生成 → 方案批准 → 执行追踪 → 执行完成
 */

export type PlanPhase = 'generated' | 'approved' | 'executing' | 'completed';

export interface CapabilityMatchInfo {
    id: string;
    name: string;
    reliability: number;
    used: boolean;
}

export interface TaskExpectation {
    taskId: string;
    taskName: string;
    entityId: string;
    entityName: string;
    action: string;
    executorType: 'human' | 'machine';
    distanceM: number;
    llmEstimatedSec: number;
    calculatedEstimatedSec: number;
    riskScore: number;
    status: 'pending' | 'running' | 'completed' | 'failed';
    actualStartTime?: number;
    actualDurationSec?: number;
}

export interface EntityExpectation {
    entityId: string;
    entityName: string;
    entityType: string;
    assignedTaskCount: number;
    totalDistanceM: number;
    estimatedTotalDurationSec: number;
    batteryConsumptionPct: number;
    currentBattery: number;
    riskScore: number;
    maxSpeed: number;
    capabilityMatch: CapabilityMatchInfo[];
}

export interface PlanExpectation {
    planId: string;
    planName: string;
    phase: PlanPhase;
    generatedAt: number;
    approvedAt?: number;
    completedAt?: number;
    totalEstimatedDurationSec: number;
    overallRiskScore: number;
    totalTaskCount: number;
    machineTaskCount: number;
    humanTaskCount: number;
    entityExpectations: EntityExpectation[];
    taskExpectations: TaskExpectation[];
}
