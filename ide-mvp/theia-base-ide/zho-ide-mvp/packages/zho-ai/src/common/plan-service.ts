/**
 * Plan Service — 前后端 RPC 接口定义
 *
 * 前端（task-panel）通过此接口调用后端（PlanModeOrchestrator）
 */

import { RpcServer } from '@theia/core/lib/common/messaging/proxy-factory';
import { MissionGoal, ProposedPlan, PlanDecision, DecisionType } from './plan-protocol';

// ===== RPC 路径 =====
export const PlanServicePath = '/services/zho-plan';

// ===== 服务符号 =====
export const PlanService = Symbol('PlanService');
export const PlanServiceClient = Symbol('PlanServiceClient');

// ===== 客户端回调接口（后端 → 前端） =====
export interface PlanServiceClient {
    /** 编排器状态变化 */
    onStateChanged(state: string, message: string, planId?: string): void;
    /** 收到新的计划提案，需要审批 */
    onPlanProposed(plan: ProposedPlan, goal: MissionGoal): void;
    /** 执行进度更新 */
    onExecutionProgress(planId: string, stepSeq: number, totalSteps: number, message: string): void;
    /** 执行完成 */
    onExecutionCompleted(planId: string, success: boolean, message: string): void;
}

// ===== 服务接口（前端 → 后端） =====
export interface PlanService extends RpcServer<PlanServiceClient> {
    /**
     * 处理用户文本输入 — 主入口
     * 触发完整的 Plan Mode 流水线：意图解析 → 规划 → 返回结果
     */
    processInput(input: string): Promise<PlanServiceResult>;

    /**
     * 提交计划审批决定（批准/修改/拒绝）
     */
    submitDecision(planId: string, decision: DecisionType, reason?: string, modifiedParams?: Record<string, any>): Promise<PlanServiceResult>;

    /**
     * 获取当前状态
     */
    getState(): Promise<string>;

    /**
     * 获取当前计划
     */
    getCurrentPlan(): Promise<ProposedPlan | null>;
}

// ===== 返回结果类型 =====
export interface PlanServiceResult {
    success: boolean;
    message: string;
    goal?: MissionGoal;
    plan?: ProposedPlan;
    decision?: PlanDecision;
    executed?: boolean;
    /** 任务类型: IMMEDIATE 直接执行, PLANNING 需要审批 */
    type?: 'IMMEDIATE' | 'PLANNING';
    /** Agent 模式返回的额外信息 */
    agentAction?: string;
    agentReasoning?: string;
    agentWorkflowId?: string;
}
