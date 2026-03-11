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
import { BTDetailPanel } from './bt-detail-panel';

export interface BTViewProps {
    tree: BehaviorTree | null;
    generating?: boolean;
    onApprove?: (tree: BehaviorTree) => void;
    onReplan?: () => void;
    onHumanDecision?: (nodeId: string, decision: 'approve' | 'reject') => void;
    onTreeChange?: (tree: BehaviorTree) => void;
}

function BTViewInner({ tree, generating, onApprove, onReplan, onHumanDecision, onTreeChange }: BTViewProps): React.ReactElement {
    const [nodes, setNodes, onNodesChange] = useNodesState<Node>([]);
    const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([]);
    const [selectedNodeId, setSelectedNodeId] = React.useState<string | null>(null);
    const [isEditing, setIsEditing] = React.useState(false);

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

    const handleNodeClick = React.useCallback((_: any, node: Node) => {
        setSelectedNodeId(node.id);
    }, []);

    const handlePaneClick = React.useCallback(() => {
        setSelectedNodeId(null);
    }, []);

    const selectedNode = tree && selectedNodeId ? tree.nodes[selectedNodeId] : null;

    if (!tree) {
        return (
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100%', color: '#888', fontSize: 14 }}>
                {generating ? '正在生成行为树...' : '暂无行为树方案。请在 Task Panel 中发起规划。'}
            </div>
        );
    }

    return (
        <div style={{ width: '100%', height: '100%', display: 'flex', flexDirection: 'column' }}>
            <BTToolbar
                tree={tree}
                isEditing={isEditing}
                onToggleEdit={() => setIsEditing(!isEditing)}
                onApprove={() => onApprove?.(tree)}
                onReplan={() => onReplan?.()}
            />
            <div style={{ flex: 1, position: 'relative' }}>
                <ReactFlow
                    nodes={nodes}
                    edges={edges}
                    onNodesChange={onNodesChange}
                    onEdgesChange={onEdgesChange}
                    onNodeClick={handleNodeClick}
                    onPaneClick={handlePaneClick}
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

                {selectedNode && (
                    <BTDetailPanel
                        node={selectedNode}
                        tree={tree}
                        isEditing={isEditing}
                        onHumanDecision={(decision) => {
                            if (selectedNodeId) onHumanDecision?.(selectedNodeId, decision);
                        }}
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
