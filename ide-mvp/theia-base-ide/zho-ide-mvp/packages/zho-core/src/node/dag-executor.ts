/**
 * DAGExecutor — 本地 DAG 工作流执行器
 *
 * 接收 WorkflowDefinition（来自 workflow-schema.ts），按拓扑序执行节点：
 *  - start: 注入输入参数
 *  - end: 收集输出
 *  - llm: 通过 CozeLlmAdapter 调用 LLM
 *  - code: new Function() 沙盒执行
 *  - question: 暂停等待人工审批
 *  - condition: 表达式求值走分支
 */

import { WfNode, WfEdge, WfNodeType } from '../common/agent-protocol';
import { CozeLlmAdapter } from './coze-llm-adapter';
import { ToolRegistry } from './tool-registry';

export type DAGEventType =
    | 'node_started'
    | 'node_completed'
    | 'node_failed'
    | 'approval_needed'
    | 'dag_completed'
    | 'dag_failed';

export interface DAGEvent {
    type: DAGEventType;
    nodeId: string;
    nodeName: string;
    nodeType: WfNodeType;
    output?: unknown;
    error?: string;
    timestamp: number;
}

export interface DAGExecutionContext {
    input: Record<string, unknown>;
    nodeOutputs: Map<string, unknown>;
    approvalCallback?: (nodeId: string, promptData: unknown) => Promise<{ approved: boolean; data?: unknown }>;
}

interface InternalNode {
    node: WfNode;
    inDegree: number;
    outEdges: WfEdge[];
    inEdges: WfEdge[];
}

export class DAGExecutor {
    constructor(
        private llm: CozeLlmAdapter,
        _toolRegistry?: ToolRegistry,
    ) {}

    /**
     * 执行 DAG，返回异步事件生成器
     */
    async *execute(
        nodes: WfNode[],
        edges: WfEdge[],
        input: Record<string, unknown>,
        approvalCallback?: (nodeId: string, promptData: unknown) => Promise<{ approved: boolean; data?: unknown }>,
    ): AsyncGenerator<DAGEvent> {
        const ctx: DAGExecutionContext = {
            input,
            nodeOutputs: new Map(),
            approvalCallback,
        };

        const sorted = this.topologicalSort(nodes, edges);
        const edgeMap = this.buildEdgeMap(edges);

        for (const nodeId of sorted) {
            const node = nodes.find(n => n.id === nodeId);
            if (!node) continue;

            const inEdges = edges.filter(e => e.target === nodeId);

            yield { type: 'node_started', nodeId, nodeName: node.data.label, nodeType: node.type, timestamp: Date.now() };

            try {
                const output = await this.executeNode(node, ctx, inEdges, edgeMap);
                ctx.nodeOutputs.set(nodeId, output);

                if (node.type === 'question') {
                    yield { type: 'approval_needed', nodeId, nodeName: node.data.label, nodeType: node.type, output, timestamp: Date.now() };
                }

                yield { type: 'node_completed', nodeId, nodeName: node.data.label, nodeType: node.type, output, timestamp: Date.now() };
            } catch (err) {
                const errorMsg = err instanceof Error ? err.message : String(err);
                yield { type: 'node_failed', nodeId, nodeName: node.data.label, nodeType: node.type, error: errorMsg, timestamp: Date.now() };
                yield { type: 'dag_failed', nodeId, nodeName: node.data.label, nodeType: node.type, error: errorMsg, timestamp: Date.now() };
                return;
            }
        }

        const endNode = nodes.find(n => n.type === 'end');
        const finalOutput = endNode ? ctx.nodeOutputs.get(endNode.id) : Object.fromEntries(ctx.nodeOutputs);
        yield { type: 'dag_completed', nodeId: endNode?.id ?? 'end', nodeName: '结束', nodeType: 'end', output: finalOutput, timestamp: Date.now() };
    }

    private async executeNode(
        node: WfNode,
        ctx: DAGExecutionContext,
        inEdges: WfEdge[],
        edgeMap: Map<string, WfEdge[]>,
    ): Promise<unknown> {
        switch (node.type) {
            case 'start':
                return this.executeStart(node, ctx);
            case 'end':
                return this.executeEnd(node, ctx, inEdges);
            case 'llm':
                return this.executeLLM(node, ctx, inEdges);
            case 'code':
                return this.executeCode(node, ctx, inEdges);
            case 'question':
                return this.executeQuestion(node, ctx);
            case 'condition':
                return this.executeCondition(node, ctx, inEdges, edgeMap);
            default:
                throw new Error(`Unknown node type: ${node.type}`);
        }
    }

    private executeStart(_node: WfNode, ctx: DAGExecutionContext): unknown {
        return { ...ctx.input };
    }

    private executeEnd(_node: WfNode, ctx: DAGExecutionContext, inEdges: WfEdge[]): unknown {
        if (inEdges.length === 1) {
            return ctx.nodeOutputs.get(inEdges[0].source);
        }
        const result: Record<string, unknown> = {};
        for (const edge of inEdges) {
            result[edge.source] = ctx.nodeOutputs.get(edge.source);
        }
        return result;
    }

    private async executeLLM(node: WfNode, ctx: DAGExecutionContext, inEdges: WfEdge[]): Promise<unknown> {
        const prevOutput = this.gatherInputs(ctx, inEdges);
        const systemPrompt = this.resolveTemplate(node.data.systemPrompt || 'You are a helpful assistant.', ctx, prevOutput);
        const userMessage = this.resolveTemplate(node.data.prompt || JSON.stringify(prevOutput), ctx, prevOutput);
        const temperature = node.data.temperature ?? 0.3;

        const raw = await this.llm.query(systemPrompt, userMessage, { temperature });

        try {
            return JSON.parse(raw);
        } catch {
            return raw;
        }
    }

    private async executeCode(node: WfNode, ctx: DAGExecutionContext, inEdges: WfEdge[]): Promise<unknown> {
        const prevOutput = this.gatherInputs(ctx, inEdges);
        const code = node.data.code || 'return input;';

        const fn = new Function('input', 'context', 'tools', code);
        return fn(prevOutput, { input: ctx.input, outputs: Object.fromEntries(ctx.nodeOutputs) }, null);
    }

    private async executeQuestion(node: WfNode, ctx: DAGExecutionContext): Promise<unknown> {
        if (!ctx.approvalCallback) {
            throw new Error(`[DAGExecutor] Question node "${node.id}" requires approvalCallback`);
        }

        const promptData = {
            prompt: node.data.prompt || node.data.label,
            options: node.data.options || ['Approve', 'Reject'],
            context: Object.fromEntries(ctx.nodeOutputs),
        };

        const result = await ctx.approvalCallback(node.id, promptData);
        if (!result.approved) {
            throw new Error(`Question node "${node.id}" was rejected`);
        }
        return result.data ?? { approved: true };
    }

    private executeCondition(
        node: WfNode,
        ctx: DAGExecutionContext,
        inEdges: WfEdge[],
        edgeMap: Map<string, WfEdge[]>,
    ): unknown {
        const prevOutput = this.gatherInputs(ctx, inEdges);
        const expr = node.data.expression || 'true';

        const fn = new Function('input', 'context', `return (${expr});`);
        const result = fn(prevOutput, { input: ctx.input, outputs: Object.fromEntries(ctx.nodeOutputs) });

        const outEdges = edgeMap.get(node.id) || [];
        const branch = result ? 'true' : 'false';
        const matchedEdge = outEdges.find(e =>
            e.sourceHandle === branch || e.label === branch
        );

        return { condition: result, branch, nextTarget: matchedEdge?.target };
    }

    private gatherInputs(ctx: DAGExecutionContext, inEdges: WfEdge[]): unknown {
        if (inEdges.length === 0) return ctx.input;
        if (inEdges.length === 1) return ctx.nodeOutputs.get(inEdges[0].source);
        const merged: Record<string, unknown> = {};
        for (const edge of inEdges) {
            merged[edge.source] = ctx.nodeOutputs.get(edge.source);
        }
        return merged;
    }

    /**
     * 简易模板替换：将 {{key}} 替换为上下文中的值
     */
    private resolveTemplate(template: string, ctx: DAGExecutionContext, prevOutput: unknown): string {
        return template.replace(/\{\{(\w+)\}\}/g, (_, key) => {
            if (key === 'input') return JSON.stringify(ctx.input);
            if (key === 'prevOutput') return JSON.stringify(prevOutput);
            const inputVal = (ctx.input as Record<string, unknown>)[key];
            if (inputVal !== undefined) return typeof inputVal === 'string' ? inputVal : JSON.stringify(inputVal);
            return `{{${key}}}`;
        });
    }

    /**
     * 拓扑排序（Kahn's algorithm）
     * condition 节点的分支通过 edge label/sourceHandle 处理
     */
    private topologicalSort(nodes: WfNode[], edges: WfEdge[]): string[] {
        const graph = new Map<string, InternalNode>();
        for (const node of nodes) {
            graph.set(node.id, {
                node,
                inDegree: 0,
                outEdges: [],
                inEdges: [],
            });
        }

        for (const edge of edges) {
            const src = graph.get(edge.source);
            const tgt = graph.get(edge.target);
            if (src) src.outEdges.push(edge);
            if (tgt) {
                tgt.inDegree++;
                tgt.inEdges.push(edge);
            }
        }

        const queue: string[] = [];
        for (const [id, info] of graph) {
            if (info.inDegree === 0) queue.push(id);
        }

        const sorted: string[] = [];
        while (queue.length > 0) {
            const current = queue.shift()!;
            sorted.push(current);

            const info = graph.get(current)!;
            for (const edge of info.outEdges) {
                const tgt = graph.get(edge.target);
                if (tgt) {
                    tgt.inDegree--;
                    if (tgt.inDegree === 0) {
                        queue.push(edge.target);
                    }
                }
            }
        }

        if (sorted.length !== nodes.length) {
            const missing = nodes.filter(n => !sorted.includes(n.id)).map(n => n.id);
            console.warn(`[DAGExecutor] Cycle detected or unreachable nodes: ${missing.join(', ')}`);
        }

        return sorted;
    }

    private buildEdgeMap(edges: WfEdge[]): Map<string, WfEdge[]> {
        const map = new Map<string, WfEdge[]>();
        for (const edge of edges) {
            if (!map.has(edge.source)) map.set(edge.source, []);
            map.get(edge.source)!.push(edge);
        }
        return map;
    }
}
