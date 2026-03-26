/**
 * Map HMTA GET /api/v1/generation/pipeline JSON → WorkflowDefinition for WorkflowDesigner.
 */

import {
    type WorkflowDefinition,
    type WfNode,
    type WfEdge,
    type WfNodeType,
    genEdgeId,
} from './workflow-schema';

export interface HmtaPipelineStep {
    name: string;
    node_type: string;
    enabled: boolean;
    retry_target?: string | null;
    max_iterations?: number;
    registered?: boolean;
}

export interface HmtaPipelineEdge {
    from: string;
    to: string;
    kind: string;
}

export interface HmtaPipelineResponse {
    ordered_steps: HmtaPipelineStep[];
    execution_edges: HmtaPipelineEdge[];
    retry_edges: HmtaPipelineEdge[];
}

/** Top-to-bottom layout for imported LangGraph pipeline */
const NODE_SPACING_Y = 110;
const BASE_X = 120;
const BASE_Y = 40;

function mapHmtaNodeType(nodeType: string): WfNodeType {
    if (nodeType === 'llm') {
        return 'llm';
    }
    return 'code';
}

function nodeIdForStep(name: string): string {
    return `hmta_${name}`;
}

/**
 * Offline fallback — keep in sync with hmta-service configs/pipeline.yaml defaults.
 */
export const HMTA_PIPELINE_FALLBACK: HmtaPipelineResponse = {
    ordered_steps: [
        { name: 'goal_extractor', node_type: 'llm', enabled: true, registered: true },
        { name: 'task_planner', node_type: 'llm', enabled: true, registered: true },
        { name: 'coverage_ensurer', node_type: 'rule', enabled: true, registered: true },
        { name: 'allocator', node_type: 'quantitative', enabled: true, registered: true },
        { name: 'bt_template_builder', node_type: 'template', enabled: true, registered: true },
        { name: 'bt_builder', node_type: 'llm', enabled: false, registered: true },
        { name: 'validator', node_type: 'rule', enabled: false, registered: true },
        { name: 'fsm_bb_init', node_type: 'template', enabled: true, registered: true },
    ],
    execution_edges: [
        { from: 'goal_extractor', to: 'task_planner', kind: 'main' },
        { from: 'task_planner', to: 'coverage_ensurer', kind: 'main' },
        { from: 'coverage_ensurer', to: 'allocator', kind: 'main' },
        { from: 'allocator', to: 'bt_template_builder', kind: 'main' },
        { from: 'bt_template_builder', to: 'fsm_bb_init', kind: 'main' },
    ],
    retry_edges: [],
};

export function hmtaPipelineToWorkflowDefinition(
    payload: HmtaPipelineResponse,
    options?: { name?: string }
): WorkflowDefinition {
    const nodes: WfNode[] = payload.ordered_steps.map((step, i) => {
        const wfType = mapHmtaNodeType(step.node_type);
        const label = `${step.name} (${step.node_type})`;
        const baseData: Record<string, unknown> = {
            label,
            hmtaStep: step.name,
            hmtaNodeType: step.node_type,
            hmtaDisabled: !step.enabled,
        };
        if (wfType === 'llm') {
            Object.assign(baseData, { model: '', systemPrompt: '', temperature: 0.3 });
        } else {
            Object.assign(baseData, { code: `// HMTA: ${step.name}` });
        }
        const n: WfNode = {
            id: nodeIdForStep(step.name),
            type: wfType,
            position: { x: BASE_X, y: BASE_Y + i * NODE_SPACING_Y },
            data: baseData as WfNode['data'],
        };
        if (!step.enabled) {
            n.style = { opacity: 0.42 };
        }
        return n;
    });

    const edges: WfEdge[] = [];
    for (const e of payload.execution_edges) {
        edges.push({
            id: genEdgeId(nodeIdForStep(e.from), nodeIdForStep(e.to)),
            source: nodeIdForStep(e.from),
            target: nodeIdForStep(e.to),
        });
    }
    for (const e of payload.retry_edges) {
        edges.push({
            id: genEdgeId(nodeIdForStep(e.from), nodeIdForStep(e.to), 'retry'),
            source: nodeIdForStep(e.from),
            target: nodeIdForStep(e.to),
            label: 'retry',
            style: { strokeDasharray: '6 4' },
        });
    }

    return {
        id: `wf_hmta_${Date.now()}`,
        name: options?.name ?? 'HMTA 生成管线',
        description: '从 HMTA Service 导入的 LangGraph 生成管线（可编辑，不回写服务端）',
        version: 1,
        nodes,
        edges,
        createdAt: Date.now(),
        updatedAt: Date.now(),
    };
}

export async function fetchHmtaPipeline(baseUrl: string): Promise<HmtaPipelineResponse> {
    const url = `${baseUrl.replace(/\/$/, '')}/api/v1/generation/pipeline`;
    const res = await fetch(url);
    if (!res.ok) {
        const text = await res.text().catch(() => '');
        throw new Error(`HMTA ${res.status}: ${text || res.statusText}`);
    }
    return res.json() as Promise<HmtaPipelineResponse>;
}
