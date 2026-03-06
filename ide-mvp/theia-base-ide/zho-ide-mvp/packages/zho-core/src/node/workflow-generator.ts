/**
 * WorkflowGenerator — LLM 驱动的 DAG 生成器
 *
 * 根据用户意图和上下文，通过 CozeLlmAdapter 让 LLM 生成 WorkflowDefinition DAG。
 * 生成后进行结构验证（start/end 存在、无环、边连通）。
 */

import { WorkflowDefinition, WfNode, WfEdge, WfNodeType } from '../common/agent-protocol';
import { CozeLlmAdapter } from './coze-llm-adapter';
import { ToolRegistry } from './tool-registry';

const VALID_NODE_TYPES: WfNodeType[] = ['start', 'end', 'llm', 'code', 'question', 'condition'];

interface GenerateRequest {
    intent: string;
    context?: Record<string, unknown>;
    availableTools?: string;
}

interface LLMGeneratedDAG {
    name: string;
    description?: string;
    nodes: Array<{
        id: string;
        type: string;
        label: string;
        systemPrompt?: string;
        prompt?: string;
        code?: string;
        expression?: string;
        options?: string[];
        temperature?: number;
    }>;
    edges: Array<{
        source: string;
        target: string;
        sourceHandle?: string;
        label?: string;
    }>;
}

const SYSTEM_PROMPT = `You are a workflow DAG generator. Given a user intent and available tools, generate a valid DAG workflow in JSON format.

Rules:
1. Every workflow MUST have exactly one "start" node and one "end" node.
2. Valid node types: start, end, llm, code, question, condition.
3. "llm" nodes: set systemPrompt and prompt fields. Use {{prevOutput}} to reference previous node output, {{input}} for workflow input.
4. "code" nodes: set code field with JavaScript. Receives "input" (previous node output) and "context" ({input, outputs}) as arguments. Must return a value.
5. "question" nodes: set prompt field for human approval question. Options field is optional.
6. "condition" nodes: set expression field (JavaScript expression). Outgoing edges must have sourceHandle "true" or "false".
7. All edges must connect existing nodes. Ensure the graph is a valid DAG (no cycles).
8. Node IDs should be descriptive, e.g., "start_0", "llm_analyze", "code_calc", "end_0".

Output ONLY valid JSON matching this schema:
{
  "name": "workflow name",
  "description": "brief description",
  "nodes": [{ "id": "...", "type": "...", "label": "...", ... }],
  "edges": [{ "source": "...", "target": "...", "sourceHandle?": "...", "label?": "..." }]
}`;

export class WorkflowGenerator {
    constructor(
        private llm: CozeLlmAdapter,
        private toolRegistry: ToolRegistry,
    ) {}

    async generate(request: GenerateRequest): Promise<WorkflowDefinition> {
        const toolsDesc = request.availableTools || this.toolRegistry.toPromptDescription();
        const userMessage = this.buildUserMessage(request.intent, request.context, toolsDesc);

        const generated = await this.llm.queryJSON<LLMGeneratedDAG>(SYSTEM_PROMPT, userMessage);
        return this.convertAndValidate(generated);
    }

    private buildUserMessage(intent: string, context?: Record<string, unknown>, tools?: string): string {
        const parts = [`User intent: ${intent}`];
        if (context && Object.keys(context).length > 0) {
            parts.push(`Context: ${JSON.stringify(context)}`);
        }
        if (tools) {
            parts.push(`Available tools:\n${tools}`);
        }
        return parts.join('\n\n');
    }

    private convertAndValidate(generated: LLMGeneratedDAG): WorkflowDefinition {
        const nodes: WfNode[] = generated.nodes.map((n, i) => ({
            id: n.id,
            type: this.validateNodeType(n.type),
            position: { x: 250, y: i * 120 },
            data: {
                label: n.label || n.id,
                systemPrompt: n.systemPrompt,
                prompt: n.prompt,
                code: n.code,
                expression: n.expression,
                options: n.options,
                temperature: n.temperature,
            },
        }));

        const nodeIds = new Set(nodes.map(n => n.id));
        const edges: WfEdge[] = generated.edges
            .filter(e => nodeIds.has(e.source) && nodeIds.has(e.target))
            .map((e, i) => ({
                id: `e_${i}_${e.source}_${e.target}`,
                source: e.source,
                target: e.target,
                sourceHandle: e.sourceHandle,
                label: e.label,
            }));

        this.validate(nodes, edges);

        const now = Date.now();
        return {
            id: `wf_gen_${now}_${Math.random().toString(36).slice(2, 6)}`,
            name: generated.name || 'Generated Workflow',
            description: generated.description,
            version: 1,
            nodes,
            edges,
            createdAt: now,
            updatedAt: now,
        };
    }

    private validateNodeType(type: string): WfNodeType {
        if (VALID_NODE_TYPES.includes(type as WfNodeType)) {
            return type as WfNodeType;
        }
        console.warn(`[WorkflowGenerator] Invalid node type "${type}", defaulting to "code"`);
        return 'code';
    }

    private validate(nodes: WfNode[], edges: WfEdge[]): void {
        const startNodes = nodes.filter(n => n.type === 'start');
        const endNodes = nodes.filter(n => n.type === 'end');

        if (startNodes.length === 0) {
            throw new Error('[WorkflowGenerator] Generated DAG has no start node');
        }
        if (endNodes.length === 0) {
            throw new Error('[WorkflowGenerator] Generated DAG has no end node');
        }

        if (this.hasCycle(nodes, edges)) {
            throw new Error('[WorkflowGenerator] Generated DAG contains a cycle');
        }

        const reachable = this.findReachable(startNodes[0].id, edges);
        const unreachable = nodes.filter(n => !reachable.has(n.id));
        if (unreachable.length > 0) {
            console.warn(`[WorkflowGenerator] Unreachable nodes: ${unreachable.map(n => n.id).join(', ')}`);
        }
    }

    private hasCycle(nodes: WfNode[], edges: WfEdge[]): boolean {
        const inDegree = new Map<string, number>();
        const adj = new Map<string, string[]>();
        for (const n of nodes) {
            inDegree.set(n.id, 0);
            adj.set(n.id, []);
        }
        for (const e of edges) {
            adj.get(e.source)?.push(e.target);
            inDegree.set(e.target, (inDegree.get(e.target) || 0) + 1);
        }

        const queue = Array.from(inDegree.entries()).filter(([, d]) => d === 0).map(([id]) => id);
        let count = 0;
        while (queue.length > 0) {
            const cur = queue.shift()!;
            count++;
            for (const next of (adj.get(cur) || [])) {
                const d = (inDegree.get(next) || 0) - 1;
                inDegree.set(next, d);
                if (d === 0) queue.push(next);
            }
        }
        return count !== nodes.length;
    }

    private findReachable(startId: string, edges: WfEdge[]): Set<string> {
        const adj = new Map<string, string[]>();
        for (const e of edges) {
            if (!adj.has(e.source)) adj.set(e.source, []);
            adj.get(e.source)!.push(e.target);
        }
        const visited = new Set<string>();
        const stack = [startId];
        while (stack.length > 0) {
            const cur = stack.pop()!;
            if (visited.has(cur)) continue;
            visited.add(cur);
            for (const next of (adj.get(cur) || [])) {
                stack.push(next);
            }
        }
        return visited;
    }
}
