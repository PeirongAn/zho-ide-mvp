/**
 * Zenoh 工作流主题协议
 *
 * 定义 right-workflow（工作流仓库）与 task-panel（Agent 元工作流）
 * 之间通过 Zenoh 消息总线通信的主题和消息格式。
 *
 * 数据流：
 *   right-workflow 设计/保存 → Zenoh → AgentCore 感知
 *   AgentCore 选择/执行工作流 → Zenoh → right-workflow 可视化
 *   AgentCore 决策 → Zenoh → 两端同时更新
 */

// ============ Zenoh 主题 ============

export namespace WorkflowZenohTopics {
    /** 工作流目录（全量广播） */
    export const CATALOG = 'zho/workflow/catalog';

    /** 注册/更新单个工作流 */
    export const REGISTER = 'zho/workflow/register';

    /** 移除工作流 */
    export const UNREGISTER = 'zho/workflow/unregister';

    /** 单个工作流定义查询（按 ID） */
    export function definition(wfId: string): string {
        return `zho/workflow/${wfId}/definition`;
    }

    /** Agent 任务请求 */
    export const AGENT_REQUEST = 'zho/agent/request';

    /** Agent 意图解析结果 */
    export const AGENT_INTENT = 'zho/agent/intent';

    /** Agent 选择了哪个工作流 */
    export const AGENT_WORKFLOW_SELECT = 'zho/agent/workflow/select';

    /** Agent 执行事件（节点级） */
    export function agentExecution(execId: string): string {
        return `zho/agent/execution/${execId}/event`;
    }

    /** Agent 执行完成 */
    export function agentComplete(execId: string): string {
        return `zho/agent/execution/${execId}/complete`;
    }

    /** Agent 元工作流定义 */
    export const AGENT_META_WORKFLOW = 'zho/agent/meta-workflow';

    /** Coze 工作流同步 */
    export const COZE_SYNC = 'zho/workflow/coze_sync';
}

// ============ 消息类型 ============

/**
 * 统一工作流条目 — 在 Zenoh 上传递的工作流描述
 * 兼容 right-workflow 的 WorkflowDefinition 和 AgentCore 的 WorkflowRegistryEntry
 */
export interface ZenohWorkflowEntry {
    id: string;
    name: string;
    description: string;
    version: number;

    /** 来源：本地设计器 / Agent 生成 / Coze 同步 */
    source: 'designer' | 'agent' | 'config' | 'coze';

    /** Coze 平台工作流 ID（source === 'coze' 时有值） */
    cozeWorkflowId?: string;

    /** Agent 匹配用关键词 */
    keywords: string[];

    /** Agent 匹配用 action 列表 */
    actions: string[];

    /** 适用实体类型 */
    applicableEntityTypes?: string[];

    /** DAG 定义（节点+边，与 right-workflow schema 兼容） */
    dag?: {
        nodes: Array<{
            id: string;
            type: string;
            position: { x: number; y: number };
            data: Record<string, unknown>;
        }>;
        edges: Array<{
            id: string;
            source: string;
            target: string;
            sourceHandle?: string;
            label?: string;
        }>;
        inputSchema?: Record<string, { type: string; label: string; required?: boolean }>;
    };

    createdAt: number;
    updatedAt: number;
}

/** 目录全量广播消息 */
export interface WorkflowCatalogMessage {
    type: 'catalog';
    workflows: ZenohWorkflowEntry[];
    timestamp: number;
}

/** 注册/更新消息 */
export interface WorkflowRegisterMessage {
    type: 'register';
    workflow: ZenohWorkflowEntry;
    timestamp: number;
}

/** 移除消息 */
export interface WorkflowUnregisterMessage {
    type: 'unregister';
    workflowId: string;
    timestamp: number;
}

/** Coze 工作流同步消息 */
export interface WorkflowCozeSyncMessage {
    type: 'coze_sync';
    workflows: ZenohWorkflowEntry[];
    spaceId: string;
    timestamp: number;
}

/** Agent 选择工作流消息 */
export interface AgentWorkflowSelectMessage {
    requestId: string;
    workflowId: string;
    workflowName: string;
    reason: string;
    confidence: number;
    taskContext?: Record<string, unknown>;
    timestamp: number;
}

/** Agent 执行节点事件消息 */
export interface AgentExecutionEventMessage {
    executionId: string;
    requestId: string;
    eventType: 'node_started' | 'node_completed' | 'node_failed' | 'approval_needed';
    nodeId: string;
    nodeName: string;
    workflowId?: string;
    workflowName?: string;
    output?: unknown;
    error?: string;
    timestamp: number;
}

/** Agent 执行完成消息 */
export interface AgentExecutionCompleteMessage {
    executionId: string;
    requestId: string;
    status: 'completed' | 'failed';
    workflowId?: string;
    workflowName?: string;
    output?: unknown;
    error?: string;
    durationMs: number;
    timestamp: number;
}

/** Agent 元工作流定义 — Agent 自身的推理流程描述 */
export interface AgentMetaWorkflowMessage {
    id: string;
    name: string;
    description: string;
    steps: Array<{
        id: string;
        name: string;
        type: 'intent_parse' | 'catalog_query' | 'workflow_select' | 'workflow_execute' | 'feedback';
        description: string;
    }>;
    timestamp: number;
}
