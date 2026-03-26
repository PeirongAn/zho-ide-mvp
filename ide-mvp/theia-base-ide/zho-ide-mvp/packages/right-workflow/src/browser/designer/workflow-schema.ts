/**
 * WorkflowDefinition — IDE 内置工作流设计器的 Schema 定义
 *
 * 与 React Flow 节点/边格式直接兼容，
 * 同时可转换为 Coze FDL schema_json 发布到 Coze Runtime。
 */

import type { CSSProperties } from 'react';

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
    /** React Flow passthrough (e.g. disabled pipeline steps) */
    style?: CSSProperties;
}

export interface WfEdge {
    id: string;
    source: string;
    target: string;
    sourceHandle?: string;
    label?: string;
    style?: CSSProperties;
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

export const NODE_TYPE_META: Record<WfNodeType, { label: string; icon: string; color: string; description: string }> = {
    start:     { label: '开始',   icon: 'codicon-play',             color: '#66bb6a', description: '工作流入口' },
    end:       { label: '结束',   icon: 'codicon-debug-stop',       color: '#ef5350', description: '工作流出口' },
    llm:       { label: 'LLM',   icon: 'codicon-hubot',            color: '#7c4dff', description: '大模型调用' },
    code:      { label: '代码',   icon: 'codicon-code',             color: '#42a5f5', description: 'JavaScript 代码' },
    question:  { label: '审批',   icon: 'codicon-shield',           color: '#ffb300', description: '人工审批决策门控' },
    condition: { label: '条件',   icon: 'codicon-git-merge',        color: '#26c6da', description: 'If/Else 条件分支' },
};

let _idSeq = 0;
export function genNodeId(type: WfNodeType): string {
    return `${type}_${Date.now()}_${++_idSeq}`;
}

export function genEdgeId(src: string, tgt: string, handle?: string): string {
    return `e_${src}_${tgt}${handle ? `_${handle}` : ''}`;
}

export function createDefaultWorkflow(): WorkflowDefinition {
    const startId = 'start_0';
    const endId = 'end_0';
    return {
        id: `wf_${Date.now()}`,
        name: '新工作流',
        version: 1,
        nodes: [
            { id: startId, type: 'start', position: { x: 250, y: 50 }, data: { label: '开始' } },
            { id: endId, type: 'end', position: { x: 250, y: 400 }, data: { label: '结束' } },
        ],
        edges: [],
        createdAt: Date.now(),
        updatedAt: Date.now(),
    };
}
