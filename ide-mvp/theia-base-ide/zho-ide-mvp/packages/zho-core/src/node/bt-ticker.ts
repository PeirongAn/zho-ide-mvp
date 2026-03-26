/**
 * BehaviorTreeTicker — 行为树 tick 驱动执行引擎
 *
 * 替代 TriggerEvaluator，实现:
 *   1. 定时 tick（500ms）从根节点递归遍历
 *   2. 事件驱动：Blackboard 状态变化 → Conditional Abort → immediateReTick
 *   3. Composite/Decorator/Leaf 节点的标准 BT 语义
 *   4. HumanGate 暂停等待人工决策
 */

import { Emitter, Event, Disposable } from '@theia/core/lib/common';
import type { Blackboard } from './bt-blackboard';

// Use the shared schema types — they live in the frontend package but are
// plain TS interfaces, so we re-export a compatible subset here to keep the
// backend self-contained and avoid a cross-package import at runtime.

export type BTNodeType = 'sequence' | 'selector' | 'parallel'
    | 'condition' | 'repeat' | 'timeout' | 'inverter'
    | 'action' | 'wait' | 'humanGate'
    | 'mission_monitor' | 'entity_worker' | 'human_monitor';

export type BTNodeStatus = 'idle' | 'running' | 'success' | 'failure';

export interface BTCondition {
    type: string;
    entityId?: string;
    field?: string;
    operator?: string;
    value?: any;
    expression?: string;
}

export interface BTNodeRef {
    id: string;
    type: BTNodeType;
    name: string;
    children?: string[];
    parallelPolicy?: 'require_all' | 'require_one';
    executorType?: 'human' | 'machine';
    executorId?: string;
    action?: string;
    params?: Record<string, any>;
    estimatedDurationSec?: number;
    condition?: BTCondition;
    abortMode?: 'none' | 'self' | 'lower' | 'both';
    observeKeys?: string[];
    decoratorConfig?: { maxRepeat?: number; timeoutMs?: number };
    waitDurationSec?: number;
    waitCondition?: BTCondition;
    gateDescription?: string;
    canModifySubtree?: boolean;
    status: BTNodeStatus;
    startedAt?: number;
    completedAt?: number;
    tickCount?: number;
    failureReason?: string;
}

export interface BehaviorTreeRef {
    id: string;
    version: number;
    name: string;
    rootId: string;
    nodes: Record<string, BTNodeRef>;
    status: string;
}

// ===== Events =====

export interface BTActionEvent {
    treeId: string;
    nodeId: string;
    node: BTNodeRef;
}

export interface BTNodeStatusEvent {
    treeId: string;
    nodeId: string;
    status: BTNodeStatus;
    previousStatus: BTNodeStatus;
    failureReason?: string;
}

export interface BTHumanGateEvent {
    treeId: string;
    nodeId: string;
    gateDescription?: string;
    canModifySubtree?: boolean;
    executorId?: string;
}

// ===== Ticker =====

const TICK_INTERVAL_MS = 500;

export class BehaviorTreeTicker {

    private tree?: BehaviorTreeRef;
    private blackboard?: Blackboard;
    private tickTimer?: NodeJS.Timeout;
    private abortObservers: Map<string, Disposable> = new Map();
    private ticking = false;
    private pendingReTick = false;

    // Nodes waiting for external completion (action / humanGate)
    private runningActions: Set<string> = new Set();
    private runningHumanGates: Set<string> = new Set();
    private repeatCounters: Map<string, number> = new Map();
    private timeoutTimers: Map<string, NodeJS.Timeout> = new Map();
    private waitTimers: Map<string, NodeJS.Timeout> = new Map();

    // ===== Events =====

    private readonly _onActionStarted = new Emitter<BTActionEvent>();
    readonly onActionStarted: Event<BTActionEvent> = this._onActionStarted.event;

    private readonly _onNodeStatusChanged = new Emitter<BTNodeStatusEvent>();
    readonly onNodeStatusChanged: Event<BTNodeStatusEvent> = this._onNodeStatusChanged.event;

    private readonly _onHumanGateReached = new Emitter<BTHumanGateEvent>();
    readonly onHumanGateReached: Event<BTHumanGateEvent> = this._onHumanGateReached.event;

    private readonly _onTreeCompleted = new Emitter<{ treeId: string; status: BTNodeStatus }>();
    readonly onTreeCompleted: Event<{ treeId: string; status: BTNodeStatus }> = this._onTreeCompleted.event;

    // ===== Lifecycle =====

    activate(tree: BehaviorTreeRef, blackboard: Blackboard): void {
        this.deactivate();
        this.tree = tree;
        this.blackboard = blackboard;

        console.log(`[BTTicker] Activated tree "${tree.name}" (${tree.id}), ${Object.keys(tree.nodes).length} nodes`);

        this.registerAbortObservers();

        this.tickTimer = setInterval(() => this.safeTick(), TICK_INTERVAL_MS);

        // Initial tick
        this.safeTick();
    }

    deactivate(): void {
        if (this.tickTimer) {
            clearInterval(this.tickTimer);
            this.tickTimer = undefined;
        }
        for (const d of this.abortObservers.values()) d.dispose();
        this.abortObservers.clear();
        for (const t of this.timeoutTimers.values()) clearTimeout(t);
        this.timeoutTimers.clear();
        for (const t of this.waitTimers.values()) clearTimeout(t);
        this.waitTimers.clear();
        this.runningActions.clear();
        this.runningHumanGates.clear();
        this.repeatCounters.clear();
        this.tree = undefined;
        this.blackboard = undefined;
        this.ticking = false;
        this.pendingReTick = false;
    }

    isActive(): boolean {
        return !!this.tree;
    }

    getTree(): BehaviorTreeRef | undefined {
        return this.tree;
    }

    // ===== External feedback =====

    onActionCompleted(nodeId: string): void {
        if (!this.tree) return;
        const node = this.tree.nodes[nodeId];
        if (!node) return;

        this.runningActions.delete(nodeId);
        this.setNodeStatus(node, 'success');
        this.immediateReTick();
    }

    onActionFailed(nodeId: string, reason?: string): void {
        if (!this.tree) return;
        const node = this.tree.nodes[nodeId];
        if (!node) return;

        this.runningActions.delete(nodeId);
        node.failureReason = reason;
        this.setNodeStatus(node, 'failure');
        this.immediateReTick();
    }

    onHumanDecision(nodeId: string, decision: 'approve' | 'reject'): void {
        if (!this.tree) return;
        const node = this.tree.nodes[nodeId];
        if (!node) return;

        this.runningHumanGates.delete(nodeId);
        this.setNodeStatus(node, decision === 'approve' ? 'success' : 'failure');
        if (decision === 'reject') {
            node.failureReason = 'Human rejected';
        }
        this.immediateReTick();
    }

    // ===== Tick =====

    immediateReTick(): void {
        if (this.ticking) {
            this.pendingReTick = true;
            return;
        }
        this.safeTick();
    }

    private safeTick(): void {
        if (!this.tree || this.ticking) return;
        this.ticking = true;
        try {
            const rootNode = this.tree.nodes[this.tree.rootId];
            if (!rootNode) {
                console.error(`[BTTicker] Root node "${this.tree.rootId}" not found`);
                return;
            }

            const result = this.tickNode(rootNode);

            if (result === 'success' || result === 'failure') {
                this.tree.status = result === 'success' ? 'completed' : 'failed';
                console.log(`[BTTicker] Tree "${this.tree.name}" completed with status: ${result}`);
                this._onTreeCompleted.fire({ treeId: this.tree.id, status: result });

                if (this.tickTimer) {
                    clearInterval(this.tickTimer);
                    this.tickTimer = undefined;
                }
            }
        } catch (err) {
            console.error('[BTTicker] Tick error:', err);
        } finally {
            this.ticking = false;
            if (this.pendingReTick) {
                this.pendingReTick = false;
                setTimeout(() => this.safeTick(), 0);
            }
        }
    }

    private tickNode(node: BTNodeRef): BTNodeStatus {
        node.tickCount = (node.tickCount || 0) + 1;

        switch (node.type) {
            case 'sequence':  return this.tickSequence(node);
            case 'selector':  return this.tickSelector(node);
            case 'parallel':  return this.tickParallel(node);
            case 'condition': return this.tickCondition(node);
            case 'repeat':    return this.tickRepeat(node);
            case 'timeout':   return this.tickTimeout(node);
            case 'inverter':  return this.tickInverter(node);
            case 'action':    return this.tickAction(node);
            case 'wait':      return this.tickWait(node);
            case 'humanGate': return this.tickHumanGate(node);
            // Generic HMTA custom nodes — executed by the Python backend;
            // the frontend ticker just accepts whatever status the snapshot reports.
            case 'mission_monitor': return this.tickBackendManaged(node);
            case 'entity_worker':   return this.tickBackendManaged(node);
            case 'human_monitor':   return this.tickBackendManaged(node);
            default:
                console.warn(`[BTTicker] Unknown node type: ${node.type}`);
                return this.setNodeStatus(node, 'failure');
        }
    }

    // ===== Composite =====

    private tickSequence(node: BTNodeRef): BTNodeStatus {
        if (!node.children?.length) return this.setNodeStatus(node, 'success');

        for (const childId of node.children) {
            const child = this.tree!.nodes[childId];
            if (!child) continue;

            if (child.status === 'success') continue;

            const result = this.tickNode(child);
            if (result === 'running') return this.setNodeStatus(node, 'running');
            if (result === 'failure') return this.setNodeStatus(node, 'failure');
        }

        return this.setNodeStatus(node, 'success');
    }

    private tickSelector(node: BTNodeRef): BTNodeStatus {
        if (!node.children?.length) return this.setNodeStatus(node, 'failure');

        for (const childId of node.children) {
            const child = this.tree!.nodes[childId];
            if (!child) continue;

            const result = this.tickNode(child);
            if (result === 'running') return this.setNodeStatus(node, 'running');
            if (result === 'success') return this.setNodeStatus(node, 'success');
        }

        return this.setNodeStatus(node, 'failure');
    }

    private tickParallel(node: BTNodeRef): BTNodeStatus {
        if (!node.children?.length) return this.setNodeStatus(node, 'success');

        let runningCount = 0;
        let successCount = 0;
        let failureCount = 0;

        for (const childId of node.children) {
            const child = this.tree!.nodes[childId];
            if (!child) continue;

            const result = child.status === 'success' || child.status === 'failure'
                ? child.status
                : this.tickNode(child);

            if (result === 'running') runningCount++;
            else if (result === 'success') successCount++;
            else if (result === 'failure') failureCount++;
        }

        const policy = node.parallelPolicy || 'require_all';

        if (policy === 'require_all') {
            if (failureCount > 0) return this.setNodeStatus(node, 'failure');
            if (runningCount > 0) return this.setNodeStatus(node, 'running');
            return this.setNodeStatus(node, 'success');
        } else {
            if (successCount > 0) return this.setNodeStatus(node, 'success');
            if (runningCount > 0) return this.setNodeStatus(node, 'running');
            return this.setNodeStatus(node, 'failure');
        }
    }

    // ===== Decorator =====

    private tickCondition(node: BTNodeRef): BTNodeStatus {
        if (!this.blackboard || !node.condition) {
            return this.setNodeStatus(node, 'failure');
        }

        const result = this.blackboard.evaluateCondition(node.condition);

        if (!result) return this.setNodeStatus(node, 'failure');

        if (node.children?.length) {
            const child = this.tree!.nodes[node.children[0]];
            if (child) return this.setNodeStatus(node, this.tickNode(child));
        }

        return this.setNodeStatus(node, 'success');
    }

    private tickRepeat(node: BTNodeRef): BTNodeStatus {
        const maxRepeat = node.decoratorConfig?.maxRepeat ?? Infinity;
        const counter = this.repeatCounters.get(node.id) || 0;

        if (!node.children?.length) return this.setNodeStatus(node, 'success');
        const child = this.tree!.nodes[node.children[0]];
        if (!child) return this.setNodeStatus(node, 'success');

        if (counter >= maxRepeat) {
            return this.setNodeStatus(node, 'success');
        }

        const result = this.tickNode(child);

        if (result === 'running') return this.setNodeStatus(node, 'running');

        if (result === 'success' || result === 'failure') {
            this.repeatCounters.set(node.id, counter + 1);
            if (counter + 1 >= maxRepeat) {
                return this.setNodeStatus(node, result);
            }
            this.resetSubtreeStatus(child);
            return this.setNodeStatus(node, 'running');
        }

        return this.setNodeStatus(node, 'running');
    }

    private tickTimeout(node: BTNodeRef): BTNodeStatus {
        const timeoutMs = node.decoratorConfig?.timeoutMs ?? 30000;

        if (!node.children?.length) return this.setNodeStatus(node, 'failure');
        const child = this.tree!.nodes[node.children[0]];
        if (!child) return this.setNodeStatus(node, 'failure');

        if (!node.startedAt) {
            node.startedAt = Date.now();
            this.timeoutTimers.set(node.id, setTimeout(() => {
                if (node.status === 'running') {
                    this.abortSubtree(node.id);
                    node.failureReason = `Timeout after ${timeoutMs}ms`;
                    this.setNodeStatus(node, 'failure');
                    this.immediateReTick();
                }
            }, timeoutMs));
        }

        const result = this.tickNode(child);
        if (result !== 'running') {
            const timer = this.timeoutTimers.get(node.id);
            if (timer) { clearTimeout(timer); this.timeoutTimers.delete(node.id); }
        }
        return this.setNodeStatus(node, result);
    }

    private tickInverter(node: BTNodeRef): BTNodeStatus {
        if (!node.children?.length) return this.setNodeStatus(node, 'failure');
        const child = this.tree!.nodes[node.children[0]];
        if (!child) return this.setNodeStatus(node, 'failure');

        const result = this.tickNode(child);
        if (result === 'running') return this.setNodeStatus(node, 'running');
        return this.setNodeStatus(node, result === 'success' ? 'failure' : 'success');
    }

    // ===== Leaf =====

    private tickAction(node: BTNodeRef): BTNodeStatus {
        if (this.runningActions.has(node.id)) {
            return node.status;
        }

        if (node.status === 'success' || node.status === 'failure') {
            return node.status;
        }

        node.startedAt = Date.now();
        this.runningActions.add(node.id);
        this.setNodeStatus(node, 'running');

        this._onActionStarted.fire({
            treeId: this.tree!.id,
            nodeId: node.id,
            node: { ...node },
        });

        return 'running';
    }

    private tickWait(node: BTNodeRef): BTNodeStatus {
        if (node.status === 'success') return 'success';

        if (node.waitCondition && this.blackboard) {
            const met = this.blackboard.evaluateCondition(node.waitCondition);
            if (met) return this.setNodeStatus(node, 'success');
            return this.setNodeStatus(node, 'running');
        }

        if (node.waitDurationSec) {
            if (!node.startedAt) {
                node.startedAt = Date.now();
                this.waitTimers.set(node.id, setTimeout(() => {
                    this.setNodeStatus(node, 'success');
                    this.immediateReTick();
                }, node.waitDurationSec * 1000));
                return this.setNodeStatus(node, 'running');
            }
            return node.status;
        }

        return this.setNodeStatus(node, 'success');
    }

    /**
     * Backend-managed nodes (mission_monitor, entity_worker, human_monitor).
     * Their real execution happens in Python py_trees; the frontend just
     * preserves the status reported by the backend snapshot.
     */
    private tickBackendManaged(node: BTNodeRef): BTNodeStatus {
        // Keep the status that the backend snapshot assigned; default to running
        return node.status || 'running';
    }

    private tickHumanGate(node: BTNodeRef): BTNodeStatus {
        if (this.runningHumanGates.has(node.id)) {
            return node.status;
        }

        if (node.status === 'success' || node.status === 'failure') {
            return node.status;
        }

        node.startedAt = Date.now();
        this.runningHumanGates.add(node.id);
        this.setNodeStatus(node, 'running');

        this._onHumanGateReached.fire({
            treeId: this.tree!.id,
            nodeId: node.id,
            gateDescription: node.gateDescription,
            canModifySubtree: node.canModifySubtree,
            executorId: node.executorId,
        });

        return 'running';
    }

    // ===== Abort =====

    private registerAbortObservers(): void {
        if (!this.tree || !this.blackboard) return;

        for (const node of Object.values(this.tree.nodes)) {
            if (node.type !== 'condition') continue;
            if (!node.abortMode || node.abortMode === 'none') continue;
            if (!node.observeKeys?.length && !node.condition?.entityId) continue;

            const keys = node.observeKeys?.length
                ? node.observeKeys
                : this.inferObserveKeys(node);

            for (const key of keys) {
                const disposable = this.blackboard.observe(key, () => {
                    this.handleAbortCheck(node);
                });
                this.abortObservers.set(`${node.id}:${key}`, disposable);
            }
        }
    }

    private inferObserveKeys(node: BTNodeRef): string[] {
        if (!node.condition?.entityId) return [];
        const entityId = node.condition.entityId;
        switch (node.condition.type) {
            case 'entity_state': return [`${entityId}.state`];
            case 'entity_position': return [`${entityId}.pose`];
            default: return [`${entityId}.state`];
        }
    }

    private handleAbortCheck(condNode: BTNodeRef): void {
        if (!this.tree || !this.blackboard || !condNode.condition) return;

        const conditionNowTrue = this.blackboard.evaluateCondition(condNode.condition);
        const mode = condNode.abortMode || 'none';

        if (mode === 'self' || mode === 'both') {
            if (!conditionNowTrue && condNode.status === 'running') {
                const parent = this.findParent(condNode.id);
                if (parent) {
                    console.log(`[BTTicker] Abort(self): condition "${condNode.name}" failed → aborting subtree`);
                    this.abortSubtree(parent.id);
                    this.immediateReTick();
                }
            }
        }

        if (mode === 'lower' || mode === 'both') {
            if (conditionNowTrue) {
                const parent = this.findParent(condNode.id);
                if (parent?.type === 'selector' && parent.children) {
                    const myIndex = parent.children.indexOf(
                        this.findParentOfCondition(condNode.id) || condNode.id
                    );
                    if (myIndex >= 0) {
                        for (let i = myIndex + 1; i < parent.children.length; i++) {
                            const sibling = this.tree.nodes[parent.children[i]];
                            if (sibling && sibling.status === 'running') {
                                console.log(`[BTTicker] Abort(lower): aborting sibling "${sibling.name}"`);
                                this.abortSubtree(sibling.id);
                            }
                        }
                        this.immediateReTick();
                    }
                }
            }
        }
    }

    abortSubtree(nodeId: string): void {
        if (!this.tree) return;
        const node = this.tree.nodes[nodeId];
        if (!node) return;

        if (node.status === 'running') {
            this.runningActions.delete(nodeId);
            this.runningHumanGates.delete(nodeId);
            const timer = this.timeoutTimers.get(nodeId);
            if (timer) { clearTimeout(timer); this.timeoutTimers.delete(nodeId); }
            const wTimer = this.waitTimers.get(nodeId);
            if (wTimer) { clearTimeout(wTimer); this.waitTimers.delete(nodeId); }

            node.failureReason = 'Aborted by condition change';
            this.setNodeStatus(node, 'failure');
        }

        if (node.children) {
            for (const childId of node.children) {
                this.abortSubtree(childId);
            }
        }
    }

    // ===== Helpers =====

    private setNodeStatus(node: BTNodeRef, status: BTNodeStatus): BTNodeStatus {
        const prev = node.status;
        if (prev !== status) {
            node.status = status;
            if (status === 'success' || status === 'failure') {
                node.completedAt = Date.now();
            }
            if (this.tree) {
                this._onNodeStatusChanged.fire({
                    treeId: this.tree.id,
                    nodeId: node.id,
                    status,
                    previousStatus: prev,
                    failureReason: node.failureReason,
                });
            }
        }
        return status;
    }

    private resetSubtreeStatus(node: BTNodeRef): void {
        node.status = 'idle';
        node.startedAt = undefined;
        node.completedAt = undefined;
        node.failureReason = undefined;
        this.runningActions.delete(node.id);
        this.runningHumanGates.delete(node.id);

        if (node.children) {
            for (const childId of node.children) {
                const child = this.tree?.nodes[childId];
                if (child) this.resetSubtreeStatus(child);
            }
        }
    }

    private findParent(nodeId: string): BTNodeRef | undefined {
        if (!this.tree) return undefined;
        for (const n of Object.values(this.tree.nodes)) {
            if (n.children?.includes(nodeId)) return n;
        }
        return undefined;
    }

    private findParentOfCondition(condNodeId: string): string | undefined {
        const parent = this.findParent(condNodeId);
        if (!parent) return undefined;
        return parent.id;
    }

    // ===== Dispose =====

    dispose(): void {
        this.deactivate();
        this._onActionStarted.dispose();
        this._onNodeStatusChanged.dispose();
        this._onHumanGateReached.dispose();
        this._onTreeCompleted.dispose();
    }
}
