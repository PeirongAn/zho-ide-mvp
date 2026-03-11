export namespace RightWorkflowConstants {
    export const WIDGET_ID = 'right-workflow-widget';
    export const WIDGET_LABEL = '任务编排';
}

export namespace RightWorkflowCommands {
    export const TOGGLE = {
        id: 'right-workflow:toggle',
        label: 'Toggle Right Panel'
    };

    export const SET_URL = {
        id: 'right-workflow:set-url',
        label: 'Set URL for Right Panel'
    };
}

export interface WorkflowNodeEvent {
    executionId: string;
    nodeId: string;
    nodeName: string;
    status: 'started' | 'completed' | 'failed';
    output?: any;
    workflowName?: string;
    entityDisplayName?: string;
    taskContextId?: string;
}

export interface WorkflowInterrupt {
    executionId: string;
    workflowName: string;
    entityId: string;
    entityDisplayName: string;
    interruptData: any;
    taskContextId?: string;
}

export interface WorkflowCompleteEvent {
    executionId: string;
    status: 'completed' | 'failed';
    output?: any;
    taskContextId?: string;
}

export interface WorkflowNodeState {
    nodeId: string;
    nodeName: string;
    status: 'pending' | 'started' | 'completed' | 'failed';
    output?: any;
}

export type WorkflowPanelPhase = 'idle' | 'running' | 'interrupt' | 'completed' | 'failed';

export interface GanttPlanResultEvent {
    plan: any;
    success: boolean;
    error?: string;
}

export interface GanttTaskStatusUpdate {
    planId: string;
    taskId: string;
    status: string;
    progress: number;
    actualStartTime?: number;
    actualEndTime?: number;
}

export interface GanttHumanTaskTriggered {
    planId: string;
    taskId: string;
    taskName: string;
    action: string;
    params: Record<string, any>;
}
