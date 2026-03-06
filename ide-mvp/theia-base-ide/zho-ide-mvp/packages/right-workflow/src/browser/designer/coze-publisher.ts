/**
 * CozePublisher — 将 IDE WorkflowDefinition 发布到 Coze Studio
 *
 * 流程：
 *  1. 转换 WorkflowDefinition → Coze FDL schema_json
 *  2. POST /api/workflow_api/create 创建工作流
 *  3. POST /api/workflow_api/save   保存 schema
 *  4. POST /api/workflow_api/publish 发布
 */

import type { WorkflowDefinition, WfNode, WfEdge } from './workflow-schema';

export interface CozePublishResult {
    success: boolean;
    workflowId?: string;
    error?: string;
}

export interface CozePublisherConfig {
    studioUrl: string;
    token: string;
    spaceId: string;
}

export class CozePublisher {

    constructor(private config: CozePublisherConfig) {}

    async publish(wf: WorkflowDefinition): Promise<CozePublishResult> {
        try {
            const createRes = await this.apiCall('/api/workflow_api/create', {
                space_id: this.config.spaceId,
                name: wf.name,
                desc: wf.description || '',
            });

            if (!createRes?.workflow_id) {
                return { success: false, error: '创建工作流失败：未返回 workflow_id' };
            }
            const workflowId = createRes.workflow_id;

            const schema = this.toFDL(wf);
            await this.apiCall('/api/workflow_api/save', {
                workflow_id: workflowId,
                space_id: this.config.spaceId,
                schema: JSON.stringify(schema),
                name: wf.name,
                desc: wf.description || '',
            });

            await this.apiCall('/api/workflow_api/publish', {
                workflow_id: workflowId,
                space_id: this.config.spaceId,
            });

            return { success: true, workflowId };
        } catch (err: any) {
            return { success: false, error: err.message || String(err) };
        }
    }

    async listWorkflows(): Promise<any[]> {
        try {
            const res = await this.apiCall('/api/workflow_api/workflow_list', {
                space_id: this.config.spaceId,
                page: 1,
                size: 50,
            });
            return res?.workflow_list ?? [];
        } catch {
            return [];
        }
    }

    async getWorkflowDetail(workflowId: string): Promise<any> {
        const res = await this.apiCall('/api/workflow_api/workflow_detail', {
            workflow_ids: [workflowId],
            space_id: this.config.spaceId,
        });
        return res?.list?.[0] ?? null;
    }

    /**
     * Convert IDE WorkflowDefinition to Coze FDL format.
     * This is a best-effort conversion; Coze FDL may have additional
     * fields that are filled with defaults.
     */
    toFDL(wf: WorkflowDefinition): Record<string, unknown> {
        const fdlNodes: Record<string, unknown>[] = wf.nodes.map(n => this.nodeToFDL(n, wf.edges));
        return {
            version: '1.0',
            nodes: fdlNodes,
            edges: wf.edges.map(e => this.edgeToFDL(e)),
        };
    }

    private nodeToFDL(node: WfNode, _edges: WfEdge[]): Record<string, unknown> {
        const base: Record<string, unknown> = {
            id: node.id,
            type: this.mapNodeType(node.type),
            name: node.data.label,
            position: node.position,
        };

        switch (node.type) {
            case 'llm':
                base.config = {
                    model: node.data.model || 'qwen2.5:7b',
                    system_prompt: node.data.systemPrompt || '',
                    temperature: node.data.temperature ?? 0.3,
                };
                break;
            case 'code':
                base.config = { code: node.data.code || '' };
                break;
            case 'question':
                base.config = {
                    prompt: node.data.prompt || '',
                    options: node.data.options || ['APPROVE', 'REJECT'],
                    interrupt_type: 'question',
                };
                break;
            case 'condition':
                base.config = { expression: node.data.expression || '' };
                break;
        }
        return base;
    }

    private edgeToFDL(edge: WfEdge): Record<string, unknown> {
        return {
            id: edge.id,
            source: edge.source,
            target: edge.target,
            source_handle: edge.sourceHandle,
            label: edge.label,
        };
    }

    private mapNodeType(type: string): string {
        const map: Record<string, string> = {
            start: 'Start',
            end: 'End',
            llm: 'LLM',
            code: 'Code',
            question: 'Question',
            condition: 'If',
        };
        return map[type] || type;
    }

    private async apiCall(path: string, body: Record<string, unknown>): Promise<any> {
        const url = `${this.config.studioUrl}${path}`;
        const res = await fetch(url, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${this.config.token}`,
            },
            body: JSON.stringify(body),
        });
        if (!res.ok) {
            const text = await res.text();
            throw new Error(`Coze Studio API ${path} failed: ${res.status} ${text}`);
        }
        const json = await res.json();
        return json.data ?? json;
    }
}
