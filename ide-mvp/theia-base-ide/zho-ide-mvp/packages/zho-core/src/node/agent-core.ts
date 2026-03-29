/**
 * AgentCore — 工作流调度 Agent
 *
 * 核心流程：
 *   1. 构造 prompt — 将工作流目录中所有已注册工作流注入 system prompt
 *   2. LLM 推理 — 通过 Coze agentLlmWorkflowId 调用 LLM，返回结构化 JSON
 *   3. 执行 — 选择并执行匹配的 Coze 工作流；无匹配时生成新工作流
 */

import { Emitter, Event } from '@theia/core';
import {
    AgentRequest,
    AgentAction,
    AgentEvent,
    AgentEventType,
    WorkflowDefinition,
} from '../common/agent-protocol';
import { ToolRegistry } from './tool-registry';
import { DAGExecutor, DAGEvent } from './dag-executor';
import { WorkflowGenerator } from './workflow-generator';
import { WorkflowCatalogService } from './workflow-catalog-service';

export interface WorkflowRegistryEntry {
    id: string;
    name: string;
    description: string;
    actions: string[];
    keywords: string[];
    dag?: WorkflowDefinition;
    cozeWorkflowId?: string;
}

export interface AgentCoreOptions {
    toolRegistry: ToolRegistry;
    dagExecutor: DAGExecutor;
    workflowGenerator: WorkflowGenerator;
    catalogService?: WorkflowCatalogService;
    approvalCallback?: (nodeId: string, promptData: unknown) => Promise<{ approved: boolean; data?: unknown }>;
}

export function createAgentMetaWorkflowDAG(): WorkflowDefinition {
    return {
        id: 'agent-meta-workflow',
        name: 'Agent 工作流调度',
        description: 'LLM + Prompt → 选择工作流 → 执行',
        version: 2,
        nodes: [
            { id: 'start_0', type: 'start', position: { x: 250, y: 0 }, data: { label: '接收任务' } },
            { id: 'llm_select', type: 'llm', position: { x: 250, y: 150 }, data: { label: 'LLM 选择工作流' } },
            { id: 'execute', type: 'code', position: { x: 250, y: 300 }, data: { label: '执行工作流' } },
            { id: 'end_0', type: 'end', position: { x: 250, y: 450 }, data: { label: '返回结果' } },
        ],
        edges: [
            { id: 'e1', source: 'start_0', target: 'llm_select' },
            { id: 'e2', source: 'llm_select', target: 'execute' },
            { id: 'e3', source: 'execute', target: 'end_0' },
        ],
        createdAt: Date.now(),
        updatedAt: Date.now(),
    };
}

export class AgentCore {
    private dagExecutor: DAGExecutor;
    private workflowGenerator: WorkflowGenerator;
    private workflowRegistry: WorkflowRegistryEntry[] = [];
    private catalogService?: WorkflowCatalogService;
    private approvalCallback?: (nodeId: string, promptData: unknown) => Promise<{ approved: boolean; data?: unknown }>;

    readonly metaWorkflow: WorkflowDefinition;

    private readonly onAgentEventEmitter = new Emitter<AgentEvent>();
    readonly onAgentEvent: Event<AgentEvent> = this.onAgentEventEmitter.event;

    constructor(options: AgentCoreOptions) {
        this.dagExecutor = options.dagExecutor;
        this.workflowGenerator = options.workflowGenerator;
        this.catalogService = options.catalogService;
        this.approvalCallback = options.approvalCallback;
        this.metaWorkflow = createAgentMetaWorkflowDAG();
    }

    registerWorkflow(entry: WorkflowRegistryEntry): void {
        this.workflowRegistry.push(entry);
    }

    setApprovalCallback(cb: (nodeId: string, promptData: unknown) => Promise<{ approved: boolean; data?: unknown }>): void {
        this.approvalCallback = cb;
    }

    /**
     * 核心入口：LLM 推理选择工作流 → 执行
     */
    async process(request: AgentRequest): Promise<AgentAction> {
        return this.selectAndExecute(request);
    }

    // ============ Prompt 构造 ============

    private buildWorkflowSelectionPrompt(): string {
        const allWorkflows = this.getAllWorkflows();
        if (allWorkflows.length === 0) {
            return '当前没有已注册的工作流。请直接回复用户的问题。';
        }

        const lines = allWorkflows.map((wf, i) => {
            const cozeId = wf.cozeWorkflowId ? ` (cozeId: ${wf.cozeWorkflowId})` : '';
            return `${i + 1}. [${wf.id}] ${wf.name} — ${wf.description}${cozeId} (actions: ${wf.actions.join(', ')})`;
        });

        return `你是一个工作流调度 Agent。用户会给你一段自然语言任务描述。
你需要从以下已注册的工作流中选择最匹配的一个来执行。如果没有匹配的，返回 null。

可选工作流列表：
${lines.join('\n')}

请严格以 JSON 格式返回（不要包含其他文字）：
{"workflow_id": "选中的工作流 id（如 coze_xxx 或 wf_xxx），无匹配则为 null", "params": {"从用户输入中提取的参数"}, "reasoning": "选择理由"}`;
    }

    private getAllWorkflows(): WorkflowRegistryEntry[] {
        const map = new Map<string, WorkflowRegistryEntry>();
        for (const wf of this.workflowRegistry) {
            map.set(wf.id, wf);
        }
        if (this.catalogService) {
            for (const entry of this.catalogService.getAll()) {
                if (!map.has(entry.id)) {
                    map.set(entry.id, {
                        id: entry.id,
                        name: entry.name,
                        description: entry.description,
                        actions: entry.actions,
                        keywords: entry.keywords,
                        cozeWorkflowId: entry.cozeWorkflowId,
                        dag: entry.dag as any,
                    });
                }
            }
        }
        return Array.from(map.values());
    }

    // ============ 核心流程 ============

    private async selectAndExecute(request: AgentRequest): Promise<AgentAction> {
        const requestId = request.id;

        this.emitEvent(requestId, 'thinking', '正在分析任务...');

        try {
            // Step 1: 如果有 structuredIntent，直接查找执行
            if (request.structuredIntent) {
                const matched = this.findWorkflowByAction(request.structuredIntent.action);
                if (matched) {
                    console.log(`[AgentCore] structuredIntent matched: ${matched.name} (${matched.id})`);
                    return this.dispatchWorkflow(requestId, matched, request.structuredIntent.params);
                }
            }

            if (!request.naturalLanguage) {
                return { type: 'ask_user', message: '请描述你想执行的任务。', reasoning: 'No input provided' };
            }

            // Step 2: 关键词匹配选择工作流（LLM 不可用）
            const allWf = this.getAllWorkflows();
            console.log(`[AgentCore] Available workflows (${allWf.length}):`, allWf.map(w => `${w.id}(${w.name})`));

            const llmResult = this.fallbackSelection(request.naturalLanguage);
            console.log(`[AgentCore] Keyword selection: workflow_id=${llmResult.workflow_id}, reasoning=${llmResult.reasoning}`);

            // Step 3: 根据关键词结果执行
            if (llmResult.workflow_id) {
                const selected = allWf.find(wf => wf.id === llmResult.workflow_id);

                if (selected) {
                    console.log(`[AgentCore] Matched workflow: ${selected.name} (id=${selected.id})`);
                    this.emitEvent(requestId, 'workflow_selected', `已选择: ${selected.name}`, undefined, {
                        workflowId: selected.id,
                        workflowName: selected.name,
                        reasoning: llmResult.reasoning,
                    });
                    return this.dispatchWorkflow(requestId, selected, llmResult.params, llmResult.reasoning);
                }

                console.warn(`[AgentCore] workflow_id="${llmResult.workflow_id}" NOT found in catalog.`);
            }

            // Step 4: 无匹配
            console.log('[AgentCore] No keyword match — returning guidance');
            this.emitEvent(requestId, 'completed', '无匹配工作流');
            return {
                type: 'ask_user',
                message: '无匹配工作流。任务分配/巡逻/行为树相关意图请使用关键词（如"任务分配"、"巡逻"、"找炸弹"等），将通过 HMTA 服务处理。',
                reasoning: 'No workflow keyword match',
            };

        } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            console.error('[AgentCore] selectAndExecute error:', msg);
            this.emitEvent(requestId, 'failed', msg);
            return { type: 'error', message: msg, reasoning: 'Error in AgentCore.selectAndExecute()' };
        }
    }

    /**
     * 关键词降级选择（LLM 不可用时）
     */
    private fallbackSelection(text: string): { workflow_id: string | null; params: Record<string, unknown>; reasoning: string } {
        const lower = text.toLowerCase();
        const allWf = this.getAllWorkflows();

        for (const wf of allWf) {
            const hit = wf.keywords.some(kw => lower.includes(kw.toLowerCase()));
            if (hit) {
                return { workflow_id: wf.id, params: { input: text }, reasoning: `关键词匹配: ${wf.name}` };
            }
        }

        return { workflow_id: null, params: { input: text }, reasoning: '无匹配关键词' };
    }

    private findWorkflowByAction(action: string): WorkflowRegistryEntry | undefined {
        const local = this.workflowRegistry.find(wf => wf.actions.includes(action));
        if (local) return local;

        if (this.catalogService) {
            const cat = this.catalogService.findByAction(action);
            if (cat) {
                return {
                    id: cat.id, name: cat.name, description: cat.description,
                    actions: cat.actions, keywords: cat.keywords,
                    cozeWorkflowId: cat.cozeWorkflowId, dag: cat.dag as any,
                };
            }
        }
        return undefined;
    }

    /**
     * 分发执行：本地 DAG
     */
    private async dispatchWorkflow(
        requestId: string,
        entry: WorkflowRegistryEntry,
        params: Record<string, unknown>,
        selectionReasoning?: string,
    ): Promise<AgentAction> {
        console.log(`[AgentCore] dispatchWorkflow: ${entry.name} (hasDag=${!!entry.dag})`);
        if (entry.dag) {
            console.log(`[AgentCore] → executeDAG (${entry.dag.id || entry.id})`);
            return this.executeDAG(requestId, entry.dag, params);
        }
        console.log(`[AgentCore] → No execution channel available`);
        return {
            type: 'use_workflow',
            workflowId: entry.id,
            message: `已选择工作流「${entry.name}」，但无可用执行通道`,
            reasoning: selectionReasoning || `匹配到工作流 "${entry.name}"`,
        };
    }

    /**
     * 执行本地 DAG
     */
    private async executeDAG(
        requestId: string,
        dag: WorkflowDefinition,
        input: Record<string, unknown>,
    ): Promise<AgentAction> {
        const events: DAGEvent[] = [];
        try {
            for await (const event of this.dagExecutor.execute(dag.nodes, dag.edges, input, this.approvalCallback)) {
                events.push(event);
                const eventData: Record<string, unknown> = {
                    nodeType: event.nodeType,
                    dagName: dag.name,
                };
                if (event.output != null) {
                    eventData.output = typeof event.output === 'string'
                        ? (event.output.length > 500 ? event.output.slice(0, 500) + '...' : event.output)
                        : event.output;
                }
                if (event.error) eventData.error = event.error;
                this.emitEvent(requestId, this.mapDAGEventType(event.type), event.nodeName, event.nodeId, eventData);
            }

            const lastEvent = events[events.length - 1];
            if (lastEvent?.type === 'dag_completed') {
                return {
                    type: 'use_workflow',
                    workflowId: dag.id,
                    message: `DAG "${dag.name}" completed successfully`,
                    reasoning: `Executed local DAG with ${dag.nodes.length} nodes`,
                };
            }

            return {
                type: 'error',
                message: `DAG "${dag.name}" did not complete successfully`,
            };
        } catch (err) {
            return {
                type: 'error',
                message: `DAG execution failed: ${err instanceof Error ? err.message : String(err)}`,
            };
        }
    }

    /**
     * 生成新 DAG 并执行
     */
    private async generateAndExecute(request: AgentRequest): Promise<AgentAction> {
        try {
            const intent = request.naturalLanguage || request.structuredIntent?.action || 'unknown';
            this.emitEvent(request.id, 'thinking', `Generating workflow for: ${intent}`);

            const dag = await this.workflowGenerator.generate({
                intent,
                context: request.context as Record<string, unknown>,
            });

            this.emitEvent(request.id, 'workflow_generated', `Generated workflow: ${dag.name} (${dag.nodes.length} nodes)`, undefined, {
                dagId: dag.id,
                dagName: dag.name,
                nodeCount: dag.nodes.length,
                edgeCount: dag.edges.length,
                nodes: dag.nodes.map(n => `${n.id}(${n.type}: ${n.data.label})`),
                workflowDefinition: dag,
            });

            const params = request.structuredIntent?.params || { input: request.naturalLanguage };
            return this.executeDAG(request.id, dag, params);
        } catch (err) {
            const errorMsg = err instanceof Error ? err.message : String(err);
            this.emitEvent(request.id, 'failed', `Workflow generation failed: ${errorMsg}`);
            return {
                type: 'error',
                message: `Failed to generate workflow: ${errorMsg}`,
                reasoning: 'WorkflowGenerator.generate() threw an error',
            };
        }
    }

    private mapDAGEventType(dagType: string): AgentEventType {
        switch (dagType) {
            case 'node_started': return 'node_started';
            case 'node_completed': return 'node_completed';
            case 'node_failed': return 'failed';
            case 'approval_needed': return 'approval_needed';
            case 'dag_completed': return 'completed';
            case 'dag_failed': return 'failed';
            default: return 'thinking';
        }
    }

    private emitEvent(requestId: string, eventType: AgentEventType, message?: string, nodeId?: string, data?: Record<string, unknown>): void {
        const timestamp = Date.now();
        this.onAgentEventEmitter.fire({
            requestId,
            eventType,
            message,
            nodeId,
            data,
            timestamp,
        });

        if (this.catalogService) {
            const execId = data?.dagId as string || `agent-${requestId}`;
            if (eventType === 'workflow_selected') {
                this.catalogService.publishWorkflowSelection({
                    requestId,
                    workflowId: data?.workflowId as string || '',
                    workflowName: data?.workflowName as string || message || '',
                    reason: (data?.reasoning as string) || 'LLM selected',
                    confidence: 1.0,
                    taskContext: data,
                    timestamp,
                });
            } else if (eventType === 'node_started' || eventType === 'node_completed' || eventType === 'approval_needed') {
                this.catalogService.publishExecutionEvent({
                    executionId: execId,
                    requestId,
                    eventType: eventType as any,
                    nodeId: nodeId || data?.nodeType as string || 'unknown',
                    nodeName: message || 'Node',
                    workflowId: data?.dagId as string,
                    workflowName: data?.dagName as string,
                    output: data?.output,
                    error: data?.error as string,
                    timestamp,
                });
            } else if (eventType === 'completed' || eventType === 'failed') {
                this.catalogService.publishExecutionComplete({
                    executionId: execId,
                    requestId,
                    status: eventType as 'completed' | 'failed',
                    workflowId: data?.dagId as string,
                    workflowName: data?.dagName as string,
                    output: data?.output,
                    error: data?.error as string,
                    durationMs: 0,
                    timestamp,
                });
            }
        }
    }

    /**
     * 外部任务通知 — 非 Agent 发起的任务（如 minimap 路径规划）也纳入 Agent 感知
     */
    notifyExternalTask(notification: {
        source: string;
        taskType: string;
        entityId?: string;
        phase: string;
        detail?: Record<string, unknown>;
    }): void {
        const requestId = `ext-${notification.source}-${Date.now()}`;
        this.emitEvent(requestId, 'thinking',
            `External task: [${notification.source}] ${notification.taskType} → ${notification.phase}`,
            undefined,
            {
                source: notification.source,
                taskType: notification.taskType,
                entityId: notification.entityId,
                phase: notification.phase,
                ...notification.detail,
            }
        );
    }

    dispose(): void {
        this.onAgentEventEmitter.dispose();
    }
}
