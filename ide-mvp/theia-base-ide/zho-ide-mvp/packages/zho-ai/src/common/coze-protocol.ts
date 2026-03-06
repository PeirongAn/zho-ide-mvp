/**
 * Coze Workflow 协议定义
 *
 * 对接本地 Coze Runtime API (http://localhost:8889)
 * 参考: plan-test/modules/module6-coze-workflow.md
 */

// ===== Coze 配置 =====

export interface CozeConfig {
    runtimeUrl: string;
    token: string;
    spaceId: string;
    botId: string;
    planWorkflowId: string;
    perfWorkflowId: string;
    pathPlanningWorkflowId: string;
    approvalDecisionWorkflowId: string;
    agentLlmWorkflowId: string;
}

export const DEFAULT_COZE_CONFIG: CozeConfig = {
    runtimeUrl: 'http://localhost:8888',
    token: '',
    spaceId: '',
    botId: '',
    planWorkflowId: '',
    perfWorkflowId: '',
    pathPlanningWorkflowId: '',
    approvalDecisionWorkflowId: '',
    agentLlmWorkflowId: '',
};

// ===== 路径规划接口 =====

export interface PathPlanRequest {
    entityId: string;
    startPos: { x: number; y: number; z: number };
    endPos: { x: number; y: number; z: number };
    navMeshBounds?: { minX: number; minY: number; maxX: number; maxY: number };
    entityType?: string;
}

export interface PathPlanResult {
    waypoints: { x: number; y: number; z: number }[];
    status: 'success' | 'failed' | 'coze_unavailable';
    totalDistance?: number;
    estimatedTimeSeconds?: number;
    message?: string;
}

// ===== Coze API 请求/响应 =====

export interface CozeWorkflowRunRequest {
    workflow_id: string;
    parameters: Record<string, any>;
    is_async?: boolean;
}

export interface CozeWorkflowRunResponse {
    code: number;
    msg: string;
    data: {
        execute_id: string;
        output: string;
        execute_status: 'Success' | 'Failed' | 'Running' | 'Suspended';
        cost?: string;
    };
}

export interface CozeWorkflowResumeRequest {
    workflow_id: string;
    execute_id: string;
    interrupt_type: 'question';
    parameters: Record<string, any>;
}

// ===== Workflow Registry =====

export type WorkflowCategory = 'navigation' | 'patrol' | 'search' | 'custom';
export type EntityCategory = 'human' | 'machine' | 'object';
export type AutomationLevel = 'hitl' | 'hotl';

export interface WorkflowDefinition {
    id: string;
    name: string;
    description: string;
    category: WorkflowCategory;
    applicableEntityTypes: EntityCategory[];
    inputSchema: Record<string, 'string' | 'number' | 'position'>;
    automationLevel: AutomationLevel;
    successCount: number;
    totalRuns: number;
    graduationThreshold: number;
}

export type WorkflowExecutionStatus =
    | 'pending_approval'
    | 'approved'
    | 'executing'
    | 'completed'
    | 'failed'
    | 'rejected';

export interface WorkflowExecution {
    executionId: string;
    workflowId: string;
    workflowName: string;
    entityId: string;
    entityCategory: EntityCategory;
    status: WorkflowExecutionStatus;
    input: Record<string, unknown>;
    output?: Record<string, unknown>;
    startedAt: number;
    completedAt?: number;
    approvedBy?: 'human' | 'auto';
}

// ===== SSE 事件类型 =====

export type CozeSSEEventType =
    | 'node_start'
    | 'node_output'
    | 'interrupt'
    | 'workflow_complete'
    | 'error';

export interface CozeSSEEvent {
    event: CozeSSEEventType;
    data: {
        node_id?: string;
        node_name?: string;
        status?: string;
        output?: any;
        interrupt_type?: string;
        execute_id?: string;
        error?: string;
        [key: string]: any;
    };
}
