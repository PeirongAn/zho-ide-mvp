/**
 * Agent 统一请求/响应协议
 *
 * 所有任务请求（UI / Zenoh / WebSocket / API）统一转为 AgentRequest，
 * 由 AgentCore 处理后返回 AgentAction。
 *
 * TypeScript 定义与 proto/schema.proto 中的 protobuf 消息保持同步。
 */

// ===== 工作流 DAG 类型（镜像 right-workflow/workflow-schema.ts） =====

export type WfNodeType = 'start' | 'end' | 'llm' | 'code' | 'question' | 'condition';

export interface WfNodeData {
    label: string;
    model?: string;
    systemPrompt?: string;
    temperature?: number;
    code?: string;
    prompt?: string;
    options?: string[];
    expression?: string;
    [key: string]: unknown;
}

export interface WfNode {
    id: string;
    type: WfNodeType;
    position: { x: number; y: number };
    data: WfNodeData;
}

export interface WfEdge {
    id: string;
    source: string;
    target: string;
    sourceHandle?: string;
    label?: string;
}

export interface WorkflowDefinition {
    id: string;
    name: string;
    description?: string;
    version: number;
    nodes: WfNode[];
    edges: WfEdge[];
    inputSchema?: Record<string, { type: string; label: string; required?: boolean }>;
    createdAt: number;
    updatedAt: number;
}

// ===== Agent 协议 =====

export type AgentRequestSource = 'ui' | 'zenoh' | 'websocket' | 'api' | 'minimap';

export interface StructuredIntent {
    action: string;
    params: Record<string, unknown>;
    entityId?: string;
}

export interface AgentContext {
    selectedEntities?: string[];
    sceneState?: Record<string, unknown>;
    source?: string;
    entityId?: string;
    [key: string]: unknown;
}

export interface AgentRequest {
    id: string;
    source: AgentRequestSource;
    naturalLanguage?: string;
    structuredIntent?: StructuredIntent;
    context?: AgentContext;
    timestamp: number;
}

export type AgentActionType =
    | 'use_workflow'
    | 'generate_workflow'
    | 'direct_tool'
    | 'ask_user'
    | 'error';

export interface AgentAction {
    type: AgentActionType;
    workflowId?: string;
    generatedDAG?: unknown;
    toolCall?: {
        tool: string;
        params: Record<string, unknown>;
    };
    message?: string;
    reasoning?: string;
}

export type AgentEventType =
    | 'thinking'
    | 'workflow_selected'
    | 'workflow_generated'
    | 'node_started'
    | 'node_completed'
    | 'approval_needed'
    | 'completed'
    | 'failed';

export interface AgentEvent {
    requestId: string;
    eventType: AgentEventType;
    message?: string;
    workflowId?: string;
    nodeId?: string;
    nodeStatus?: string;
    data?: Record<string, unknown>;
    timestamp: number;
}

export function createAgentRequest(
    source: AgentRequestSource,
    input: { naturalLanguage?: string; structuredIntent?: StructuredIntent; context?: AgentContext },
): AgentRequest {
    return {
        id: `ar_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        source,
        naturalLanguage: input.naturalLanguage,
        structuredIntent: input.structuredIntent,
        context: input.context,
        timestamp: Date.now(),
    };
}
