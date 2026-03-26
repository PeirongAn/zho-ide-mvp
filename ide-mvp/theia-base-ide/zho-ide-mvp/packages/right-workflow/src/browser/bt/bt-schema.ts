/**
 * BehaviorTree Schema — 人机任务分配行为树数据模型
 *
 * 参照 UE Behavior Tree 标准设计:
 *   Composite: sequence / selector / parallel
 *   Decorator: condition / repeat / timeout / inverter
 *   Leaf:      action / wait / humanGate
 *
 * 与 proto 的映射关系:
 *   BTNode.action         ↔ AtomicAction.type
 *   BTNode.executorType   ↔ SubTaskAssignment.assignee (SA_HUMAN / SA_MACHINE)
 *   BTNode.params         ↔ AtomicAction.params
 *   BehaviorTree          ↔ ProposedPlan + AllocationDecision
 */

// ===== Node Types =====

export type BTCompositeType = 'sequence' | 'selector' | 'parallel';
export type BTDecoratorType = 'condition' | 'precondition' | 'repeat' | 'timeout' | 'inverter';
export type BTLeafType = 'action' | 'wait' | 'humanGate'
    | 'mission_monitor' | 'entity_worker' | 'human_monitor';

export type BTNodeType = BTCompositeType | BTDecoratorType | BTLeafType;

export type BTNodeCategory = 'composite' | 'decorator' | 'leaf';

export function getNodeCategory(type: BTNodeType): BTNodeCategory {
    if (type === 'sequence' || type === 'selector' || type === 'parallel') return 'composite';
    if (type === 'condition' || type === 'precondition' || type === 'repeat' || type === 'timeout' || type === 'inverter') return 'decorator';
    return 'leaf';
}

// ===== Node Status =====

export type BTNodeStatus = 'idle' | 'running' | 'success' | 'failure' | 'waiting_params';

// ===== Condition =====

export type BTConditionType = 'entity_state' | 'entity_position' | 'event' | 'expression';
export type BTConditionOperator = 'eq' | 'neq' | 'gt' | 'lt' | 'in_range';

export interface BTCondition {
    type: BTConditionType;
    entityId?: string;
    field?: string;
    operator?: BTConditionOperator;
    value?: any;
    expression?: string;
}

export type BTAbortMode = 'none' | 'self' | 'lower' | 'both';

// ===== Parallel Policy =====

export type BTParallelPolicy = 'require_all' | 'require_one';

// ===== Executor =====

export type ExecutorType = 'human' | 'machine';

// ===== Node =====

export interface BTNode {
    id: string;
    type: BTNodeType;
    name: string;
    description?: string;
    children?: string[];

    // Composite: parallel policy
    parallelPolicy?: BTParallelPolicy;

    // Leaf: action
    executorType?: ExecutorType;
    executorId?: string;
    action?: string;
    params?: Record<string, any>;
    estimatedDurationSec?: number;

    // Decorator: condition
    condition?: BTCondition;
    abortMode?: BTAbortMode;
    observeKeys?: string[];

    // Decorator: repeat / timeout
    decoratorConfig?: {
        maxRepeat?: number;
        timeoutMs?: number;
    };

    // Leaf: wait
    waitDurationSec?: number;
    waitCondition?: BTCondition;

    // Leaf: humanGate
    gateDescription?: string;
    canModifySubtree?: boolean;

    // Runtime state (not serialized to LLM)
    status: BTNodeStatus;
    startedAt?: number;
    completedAt?: number;
    tickCount?: number;
    failureReason?: string;
}

// ===== BehaviorTree =====

export type BehaviorTreeStatus = 'draft' | 'approved' | 'running' | 'completed' | 'failed' | 'stopped';

export interface BehaviorTree {
    id: string;
    version: number;
    name: string;
    description?: string;
    rootId: string;
    nodes: Record<string, BTNode>;
    status: BehaviorTreeStatus;
    createdAt: string;
    updatedAt: string;
}

// ===== UI Metadata =====

export const NODE_TYPE_META: Record<BTNodeType, { label: string; icon: string; category: BTNodeCategory; color: string }> = {
    sequence:  { label: '顺序',   icon: 'codicon-list-ordered',    category: 'composite', color: '#5c6bc0' },
    selector:  { label: '选择',   icon: 'codicon-git-merge',       category: 'composite', color: '#7e57c2' },
    parallel:  { label: '并行',   icon: 'codicon-split-horizontal',category: 'composite', color: '#26a69a' },
    condition: { label: '条件',   icon: 'codicon-question',        category: 'decorator', color: '#ffa726' },
    precondition: { label: '前置条件', icon: 'codicon-shield', category: 'decorator', color: '#ab47bc' },
    repeat:    { label: '循环',   icon: 'codicon-sync',            category: 'decorator', color: '#8d6e63' },
    timeout:   { label: '超时',   icon: 'codicon-watch',           category: 'decorator', color: '#ef5350' },
    inverter:  { label: '取反',   icon: 'codicon-arrow-swap',      category: 'decorator', color: '#78909c' },
    action:    { label: '动作',   icon: 'codicon-play',            category: 'leaf',      color: '#42a5f5' },
    wait:      { label: '等待',   icon: 'codicon-clock',           category: 'leaf',      color: '#9e9e9e' },
    humanGate:       { label: '人工审批',   icon: 'codicon-person',            category: 'leaf',      color: '#ff7043' },
    mission_monitor: { label: '任务监控',   icon: 'codicon-pulse',             category: 'leaf',      color: '#66bb6a' },
    entity_worker:   { label: '实体执行器', icon: 'codicon-server-process',    category: 'leaf',      color: '#42a5f5' },
    human_monitor:   { label: '操作员监控', icon: 'codicon-eye',               category: 'leaf',      color: '#ffa726' },
};

export const STATUS_META: Record<BTNodeStatus, { label: string; color: string }> = {
    idle:           { label: '待执行',     color: '#9e9e9e' },
    running:        { label: '执行中',     color: '#42a5f5' },
    success:        { label: '成功',       color: '#66bb6a' },
    failure:        { label: '失败',       color: '#ef5350' },
    waiting_params: { label: '等待参数输入', color: '#e65100' },
};

export const EXECUTOR_TYPE_META: Record<ExecutorType, { label: string; icon: string; color: string }> = {
    human:   { label: '人',  icon: 'codicon-person', color: '#ff9800' },
    machine: { label: '机',  icon: 'codicon-robot',  color: '#2196f3' },
};

// ===== ID Generation =====

let _btSeq = 0;

export function genBTNodeId(): string {
    return `btn_${Date.now()}_${++_btSeq}`;
}

export function genBTId(): string {
    return `bt_${Date.now()}_${++_btSeq}`;
}

// ===== Normalization (HMTA → frontend) =====

/**
 * HMTA service uses snake_case fields (tree_id, root_id, node_id).
 * This function normalizes any raw tree object into the frontend BehaviorTree format.
 */
export function normalizeBehaviorTree(raw: any): BehaviorTree | null {
    if (!raw || typeof raw !== 'object') return null;

    const rawNodes: Record<string, any> = raw.nodes;
    if (!rawNodes || typeof rawNodes !== 'object') return null;

    const treeId: string = raw.id || raw.tree_id || genBTId();
    const rootId: string = raw.rootId || raw.root_id || findRootId(rawNodes);
    const now = new Date().toISOString();

    const nodes: Record<string, BTNode> = {};
    for (const [key, rawNode] of Object.entries(rawNodes)) {
        const n = rawNode as any;
        const nodeId: string = n.id || n.node_id || key;
        nodes[nodeId] = {
            id: nodeId,
            type: n.type || 'action',
            name: n.name || nodeId,
            description: n.description,
            children: n.children,
            parallelPolicy: n.parallelPolicy || n.parallel_policy || (n.policy === 'wait_all' ? 'require_all' : n.policy === 'wait_any' ? 'require_one' : undefined),
            executorType: n.executorType || n.executor_type,
            executorId: n.executorId || n.executor_id,
            action: n.action || n.intent,
            params: n.params,
            estimatedDurationSec: n.estimatedDurationSec || n.estimated_duration_sec,
            condition: n.condition,
            abortMode: n.abortMode || n.abort_mode,
            observeKeys: n.observeKeys || n.observe_keys,
            decoratorConfig: n.decoratorConfig || n.decorator_config,
            waitDurationSec: n.waitDurationSec || n.wait_duration_sec,
            waitCondition: n.waitCondition || n.wait_condition,
            gateDescription: n.gateDescription || n.gate_description,
            canModifySubtree: n.canModifySubtree ?? n.can_modify_subtree,
            status: n.status || 'idle',
            startedAt: n.startedAt || n.started_at,
            completedAt: n.completedAt || n.completed_at,
            tickCount: n.tickCount || n.tick_count,
            failureReason: n.failureReason || n.failure_reason,
            // pass-through HMTA-specific fields used by bt-node-types rendering
            ...(n.entity ? { entity: n.entity } : {}),
            ...(n.allocation_score !== undefined ? { allocation_score: n.allocation_score } : {}),
            ...(n.allocation_breakdown ? { allocation_breakdown: n.allocation_breakdown } : {}),
            ...(n.intervention_state ? { intervention_state: n.intervention_state } : {}),
            ...(n.timeout_sec !== undefined ? { timeout_sec: n.timeout_sec } : {}),
            ...(n.options ? { options: n.options } : {}),
            ...(n.key ? { key: n.key } : {}),
            ...(n.expected !== undefined ? { expected: n.expected } : {}),
        } as BTNode;
    }

    const rootNode = nodes[rootId];

    return {
        id: treeId,
        version: raw.version || 1,
        name: raw.name || rootNode?.name || 'BehaviorTree',
        description: raw.description,
        rootId,
        nodes,
        status: raw.status || 'draft',
        createdAt: raw.createdAt || raw.created_at || now,
        updatedAt: raw.updatedAt || raw.updated_at || now,
    };
}

function findRootId(nodes: Record<string, any>): string {
    const childIds = new Set<string>();
    for (const n of Object.values(nodes)) {
        if (Array.isArray(n.children)) {
            for (const c of n.children) childIds.add(c);
        }
    }
    for (const key of Object.keys(nodes)) {
        const nodeId = (nodes[key] as any).node_id || (nodes[key] as any).id || key;
        if (!childIds.has(nodeId)) return nodeId;
    }
    return Object.keys(nodes)[0] || 'root';
}

// ===== Helpers =====

/** 从 BT action 节点 params 解析世界坐标点（用于小地图标注）。 */
export type Vec3 = { x: number; y: number; z: number };

function parseVec3Like(v: unknown): Vec3 | null {
    if (v == null || typeof v !== 'object') return null;
    const o = v as Record<string, unknown>;
    const x = Number(o.x ?? o.X);
    const y = Number(o.y ?? o.Y);
    const z = Number(o.z ?? o.Z ?? 0);
    if (Number.isNaN(x) || Number.isNaN(y)) return null;
    return { x, y, z: Number.isNaN(z) ? 0 : z };
}

function unwrapJsonMaybe(v: unknown): unknown {
    if (typeof v === 'string') {
        const s = v.trim();
        if ((s.startsWith('{') && s.endsWith('}')) || (s.startsWith('[') && s.endsWith(']'))) {
            try {
                return JSON.parse(s);
            } catch {
                return v;
            }
        }
    }
    return v;
}

/**
 * 与 HMTA capability-ontology / bt_builder 对齐：
 * - `waypoints`: 折线路径
 * - `end` / `goal` / `target` / `destination`: 单点导航目标
 * - `start` + `end`: 画起点→终点
 */
export function extractWaypointListFromBtParams(params?: Record<string, unknown> | null): Vec3[] {
    if (!params) return [];

    const p = { ...params } as Record<string, unknown>;
    const nested = p.execution_params;
    if (nested && typeof nested === 'object' && !Array.isArray(nested)) {
        for (const [k, v] of Object.entries(nested as Record<string, unknown>)) {
            if (p[k] === undefined) p[k] = v;
        }
    }
    const out: Vec3[] = [];

    const wRaw = unwrapJsonMaybe(p.waypoints);
    if (Array.isArray(wRaw)) {
        for (const item of wRaw) {
            const vec = parseVec3Like(unwrapJsonMaybe(item));
            if (vec) out.push(vec);
        }
        if (out.length > 0) return out;
    }

    const start = parseVec3Like(unwrapJsonMaybe(p.start));
    const end = parseVec3Like(unwrapJsonMaybe(p.end));
    const goal = parseVec3Like(
        unwrapJsonMaybe(
            p.goal ?? p.target ?? p.destination ?? p.point ?? p.target_position,
        ),
    );

    if (start && end) return [start, end];
    if (end) return [end];
    if (goal) return [goal];
    return [];
}

export function getChildren(tree: BehaviorTree, nodeId: string): BTNode[] {
    const node = tree.nodes[nodeId];
    if (!node?.children) return [];
    return node.children.map(cid => tree.nodes[cid]).filter(Boolean);
}

export function getParent(tree: BehaviorTree, nodeId: string): BTNode | undefined {
    for (const node of Object.values(tree.nodes)) {
        if (node.children?.includes(nodeId)) return node;
    }
    return undefined;
}

export function getAllDescendants(tree: BehaviorTree, nodeId: string): string[] {
    const result: string[] = [];
    const stack = [nodeId];
    while (stack.length > 0) {
        const current = stack.pop()!;
        const node = tree.nodes[current];
        if (node?.children) {
            for (const childId of node.children) {
                result.push(childId);
                stack.push(childId);
            }
        }
    }
    return result;
}

export function cloneBehaviorTree(tree: BehaviorTree): BehaviorTree {
    return JSON.parse(JSON.stringify(tree));
}
