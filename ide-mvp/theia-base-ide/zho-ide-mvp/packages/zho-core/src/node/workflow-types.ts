/**
 * Workflow-related type definitions for zho-core.
 * Mirrors relevant types from zho-ai/coze-protocol to avoid cross-package rootDir issues.
 */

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
