/**
 * bt-view.tsx — 行为树主视图组件 (ReactFlow)
 */

import * as React from 'react';
import {
    ReactFlow,
    Background,
    Controls,
    MiniMap,
    useNodesState,
    useEdgesState,
    ReactFlowProvider,
    type Node,
    type Edge,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import type { BehaviorTree, BTNodeStatus } from './bt-schema';
import { btNodeTypes } from './bt-node-types';
import { layoutBehaviorTree } from './bt-layout';
import { BTToolbar } from './bt-toolbar';
import { BTDetailPanel, type HumanResponsePayload } from './bt-detail-panel';

// ── py_trees status → BTNodeStatus mapping ──────────────────────────────────
const PYTREES_STATUS_MAP: Record<string, BTNodeStatus> = {
    RUNNING: 'running',
    SUCCESS: 'success',
    FAILURE: 'failure',
    INVALID: 'idle',
    // lower-case variants (defensive)
    running: 'running',
    success: 'success',
    failure: 'failure',
    invalid: 'idle',
};

export interface BTTickSnapshot {
    tick: number;
    timestamp: number;
    root_status: string;
    nodes: Record<string, {
        status: string;
        feedback: string | null;
        is_active: boolean;
    }>;
}

export interface BTEditAction {
    edit_type: 'reassign' | 'add_node' | 'remove_node' | 'modify_node' | 'regenerate';
    node_id?: string;
    new_entity?: string;
    node_data?: any;
}

export interface BTViewProps {
    tree: BehaviorTree | null;
    generating?: boolean;
    tickSnapshot?: BTTickSnapshot | null;
    activeDirective?: any | null;
    patrolPointCount?: number;
    onSubmitPatrolPoints?: () => void;
    availableEntities?: string[];
    onApprove?: (tree: BehaviorTree) => void;
    onReplan?: () => void;
    /** Stop execution without triggering replan */
    onStop?: () => void;
    onHumanDecision?: (nodeId: string, decision: 'approve' | 'reject') => void;
    onHumanResponse?: (response: HumanResponsePayload) => void;
    onTreeChange?: (tree: BehaviorTree) => void;
    onBTEdit?: (action: BTEditAction) => void;
    /** Failure info from HMTA (passed through when tree.status === 'failed') */
    failureDetail?: string;
    failedNode?: string;
    failureType?: string;
    /** Phase transition */
    onNextPhase?: () => void;
    phaseCompleted?: { phase_id: string; status: string; total_phases: number } | null;
    /** Entity worker linkage */
    highlightedEntityId?: string | null;
    onEntityWorkerSelect?: (entityId: string) => void;
}

interface ContextMenuState {
    visible: boolean;
    x: number;
    y: number;
    nodeId: string | null;
}

function BTViewInner({ tree, generating, tickSnapshot, activeDirective, patrolPointCount, onSubmitPatrolPoints, availableEntities, onApprove, onReplan, onStop, onHumanDecision, onHumanResponse, onTreeChange, onBTEdit, failureDetail, failedNode, failureType, onNextPhase, phaseCompleted, highlightedEntityId, onEntityWorkerSelect }: BTViewProps): React.ReactElement {
    const [nodes, setNodes, onNodesChange] = useNodesState<Node>([]);
    const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([]);
    const [selectedNodeId, setSelectedNodeId] = React.useState<string | null>(null);
    const [isEditing, setIsEditing] = React.useState(false);
    const [contextMenu, setContextMenu] = React.useState<ContextMenuState>({ visible: false, x: 0, y: 0, nodeId: null });
    const [reassignTarget, setReassignTarget] = React.useState<string | null>(null);

    React.useEffect(() => {
        if (!tree) {
            setNodes([]);
            setEdges([]);
            return;
        }
        const layout = layoutBehaviorTree(tree);
        setNodes(layout.nodes);
        setEdges(layout.edges);
    }, [tree, setNodes, setEdges]);

    React.useEffect(() => {
        if (!tree) return;
        setNodes(prevNodes =>
            prevNodes.map(n => {
                const btNode = tree.nodes[n.id];
                if (btNode) {
                    return { ...n, data: { ...btNode, treeId: tree.id } };
                }
                return n;
            })
        );
        setEdges(prevEdges =>
            prevEdges.map(e => {
                const sourceNode = tree.nodes[e.source];
                const targetNode = tree.nodes[e.target];
                const status = targetNode?.status || sourceNode?.status || 'idle';
                const className = status === 'running' ? 'bt-edge-running'
                    : status === 'success' ? 'bt-edge-success'
                    : status === 'failure' ? 'bt-edge-failure'
                    : '';
                return { ...e, className, animated: status === 'running' };
            })
        );
    }, [tree, setNodes, setEdges]);

    // ── bt_tick_snapshot: batch-update node statuses from py_trees ────────────
    React.useEffect(() => {
        if (!tickSnapshot?.nodes) return;
        setNodes(prevNodes =>
            prevNodes.map(n => {
                const snap = tickSnapshot.nodes[n.data?.name as string];
                if (!snap) return n;
                const btStatus: BTNodeStatus = PYTREES_STATUS_MAP[snap.status] ?? 'idle';
                if ((n.data as any)?.status === btStatus) return n; // no change
                return {
                    ...n,
                    data: {
                        ...n.data,
                        status: btStatus,
                        failureReason: snap.status === 'FAILURE' ? (snap.feedback ?? undefined) : undefined,
                    },
                };
            })
        );
        setEdges(prevEdges =>
            prevEdges.map(e => {
                const targetSnap = tickSnapshot.nodes[e.target ?? ''];
                const status: BTNodeStatus = targetSnap
                    ? (PYTREES_STATUS_MAP[targetSnap.status] ?? 'idle')
                    : 'idle';
                const className = status === 'running' ? 'bt-edge-running'
                    : status === 'success' ? 'bt-edge-success'
                    : status === 'failure' ? 'bt-edge-failure' : '';
                return { ...e, className, animated: status === 'running' };
            })
        );
    }, [tickSnapshot, setNodes, setEdges]);

    // ── Entity worker highlight: mark matching nodes with a CSS class ──────
    React.useEffect(() => {
        if (!highlightedEntityId || !tree) return;
        setNodes(prev => prev.map(n => {
            const nodeData = n.data as any;
            const isTarget = nodeData?.type === 'entity_worker' && nodeData?.entity === highlightedEntityId;
            const cls = isTarget ? 'bt-node-entity-highlighted' : '';
            if ((n.className || '') === cls) return n;
            return { ...n, className: cls };
        }));
    }, [highlightedEntityId, tree, setNodes]);

    const handleNodeClick = React.useCallback((_: any, node: Node) => {
        setSelectedNodeId(node.id);
        setContextMenu({ visible: false, x: 0, y: 0, nodeId: null });
        const nodeData = node.data as any;
        if (nodeData?.type === 'entity_worker' && nodeData?.entity && onEntityWorkerSelect) {
            onEntityWorkerSelect(nodeData.entity);
        }
    }, [onEntityWorkerSelect]);

    const handlePaneClick = React.useCallback(() => {
        setSelectedNodeId(null);
        setContextMenu({ visible: false, x: 0, y: 0, nodeId: null });
    }, []);

    const handleNodeContextMenu = React.useCallback((event: React.MouseEvent, node: Node) => {
        event.preventDefault();
        setContextMenu({ visible: true, x: event.clientX, y: event.clientY, nodeId: node.id });
    }, []);

    const handleContextMenuAction = React.useCallback((action: 'reassign' | 'add_node' | 'remove_node') => {
        if (!contextMenu.nodeId || !onBTEdit) return;
        if (action === 'reassign') {
            setReassignTarget(contextMenu.nodeId);
            setContextMenu({ visible: false, x: 0, y: 0, nodeId: null });
            return;
        }
        onBTEdit({ edit_type: action, node_id: contextMenu.nodeId });
        setContextMenu({ visible: false, x: 0, y: 0, nodeId: null });
    }, [contextMenu.nodeId, onBTEdit]);

    const handleReassignSelect = React.useCallback((entityId: string) => {
        if (!reassignTarget || !onBTEdit) return;
        onBTEdit({ edit_type: 'reassign', node_id: reassignTarget, new_entity: entityId });
        setReassignTarget(null);
    }, [reassignTarget, onBTEdit]);

    const selectedNode = tree && selectedNodeId ? tree.nodes[selectedNodeId] : null;

    if (!tree) {
        return (
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100%', color: '#888', fontSize: 14 }}>
                {generating ? '正在生成行为树...' : '暂无行为树方案。请在 Task Panel 中发起规划。'}
            </div>
        );
    }

    return (
        <div style={{ width: '100%', height: '100%', display: 'flex', flexDirection: 'column', minHeight: 0, overflow: 'hidden' }}>
            <BTToolbar
                tree={tree}
                isEditing={isEditing}
                onToggleEdit={() => setIsEditing(!isEditing)}
                onApprove={() => onApprove?.(tree)}
                onReplan={() => onReplan?.()}
                onStop={onStop}
                failureDetail={failureDetail}
                failedNode={failedNode}
                failureType={failureType}
                onNextPhase={onNextPhase}
                phaseCompleted={phaseCompleted}
            />
            <div style={{ flex: 1, position: 'relative', minHeight: 0, overflow: 'hidden' }}>
                <ReactFlow
                    nodes={nodes}
                    edges={edges}
                    onNodesChange={onNodesChange}
                    onEdgesChange={onEdgesChange}
                    onNodeClick={handleNodeClick}
                    onPaneClick={handlePaneClick}
                    onNodeContextMenu={handleNodeContextMenu}
                    nodeTypes={btNodeTypes}
                    fitView
                    snapToGrid
                    snapGrid={[15, 15]}
                    deleteKeyCode={null}
                    proOptions={{ hideAttribution: true }}
                >
                    <Background gap={15} />
                    <Controls showInteractive={false} />
                    <MiniMap
                        nodeStrokeWidth={3}
                        pannable
                        zoomable
                    />
                </ReactFlow>

                {/* Context menu */}
                {contextMenu.visible && (
                    <div style={{
                        position: 'fixed', left: contextMenu.x, top: contextMenu.y,
                        background: 'var(--theia-menu-background, #252526)',
                        border: '1px solid var(--theia-menu-border, #454545)',
                        borderRadius: 4, boxShadow: '0 4px 12px rgba(0,0,0,0.5)',
                        zIndex: 9999, minWidth: 160, padding: '4px 0',
                        fontSize: 12,
                    } as any}>
                        <div
                            style={{ padding: '6px 12px', cursor: 'pointer', color: 'var(--theia-foreground)' } as any}
                            onMouseEnter={e => (e.target as HTMLElement).style.background = 'var(--theia-menu-selectionBackground, #094771)'}
                            onMouseLeave={e => (e.target as HTMLElement).style.background = 'transparent'}
                            onClick={() => handleContextMenuAction('reassign')}
                        >
                            <span className="codicon codicon-person" style={{ marginRight: 6 } as any} />
                            重新分配实体
                        </div>
                        <div
                            style={{ padding: '6px 12px', cursor: 'pointer', color: 'var(--theia-foreground)' } as any}
                            onMouseEnter={e => (e.target as HTMLElement).style.background = 'var(--theia-menu-selectionBackground, #094771)'}
                            onMouseLeave={e => (e.target as HTMLElement).style.background = 'transparent'}
                            onClick={() => handleContextMenuAction('add_node')}
                        >
                            <span className="codicon codicon-add" style={{ marginRight: 6 } as any} />
                            新增子节点
                        </div>
                        <div style={{ borderTop: '1px solid var(--theia-menu-separatorBackground, #454545)', margin: '4px 0' } as any} />
                        <div
                            style={{ padding: '6px 12px', cursor: 'pointer', color: '#ef5350' } as any}
                            onMouseEnter={e => (e.target as HTMLElement).style.background = 'var(--theia-menu-selectionBackground, #094771)'}
                            onMouseLeave={e => (e.target as HTMLElement).style.background = 'transparent'}
                            onClick={() => handleContextMenuAction('remove_node')}
                        >
                            <span className="codicon codicon-trash" style={{ marginRight: 6 } as any} />
                            删除节点
                        </div>
                    </div>
                )}

                {/* Entity reassign dialog */}
                {reassignTarget && (
                    <div style={{
                        position: 'absolute', top: 0, left: 0, right: 0, bottom: 0,
                        background: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center',
                        zIndex: 9999,
                    } as any} onClick={() => setReassignTarget(null)}>
                        <div style={{
                            background: 'var(--theia-editor-background, #1e1e1e)',
                            border: '1px solid #555', borderRadius: 6,
                            padding: 16, minWidth: 200, maxHeight: 300, overflowY: 'auto',
                        } as any} onClick={e => e.stopPropagation()}>
                            <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 8, color: 'var(--theia-foreground)' } as any}>
                                选择新实体 (节点: {reassignTarget})
                            </div>
                            {(availableEntities || []).map(entityId => (
                                <div
                                    key={entityId}
                                    style={{
                                        padding: '6px 8px', cursor: 'pointer', borderRadius: 3,
                                        fontSize: 12, color: 'var(--theia-foreground)',
                                    } as any}
                                    onMouseEnter={e => (e.target as HTMLElement).style.background = '#094771'}
                                    onMouseLeave={e => (e.target as HTMLElement).style.background = 'transparent'}
                                    onClick={() => handleReassignSelect(entityId)}
                                >
                                    {entityId}
                                </div>
                            ))}
                            {(!availableEntities || availableEntities.length === 0) && (
                                <div style={{ fontSize: 11, color: '#888' } as any}>没有可用实体</div>
                            )}
                        </div>
                    </div>
                )}

                {selectedNode && (
                    <BTDetailPanel
                        node={selectedNode}
                        tree={tree}
                        isEditing={isEditing}
                        activeDirective={selectedNode.type === 'humanGate' ? activeDirective : null}
                        patrolPointCount={patrolPointCount}
                        onSubmitPatrolPoints={onSubmitPatrolPoints}
                        onHumanDecision={(decision) => {
                            if (selectedNodeId) onHumanDecision?.(selectedNodeId, decision);
                        }}
                        onHumanResponse={onHumanResponse}
                        onNodeChange={(updatedNode) => {
                            if (!tree || !onTreeChange) return;
                            const newTree = { ...tree, nodes: { ...tree.nodes, [updatedNode.id]: updatedNode } };
                            onTreeChange(newTree);
                        }}
                    />
                )}
            </div>
        </div>
    );
}

export function BTView(props: BTViewProps): React.ReactElement {
    return (
        <ReactFlowProvider>
            <BTViewInner {...props} />
        </ReactFlowProvider>
    );
}
