import * as React from 'react';
import { ReactFlow, MiniMap, Controls, Background, BackgroundVariant, useNodesState, useEdgesState, type Node, type Edge } from '@xyflow/react';
import '@xyflow/react/dist/style.css';

import type { HypergraphData, HypergraphStats } from '../../common/protocol';
import { layoutHypergraph } from './hypergraph-layout';
import { hypergraphNodeTypes } from './hypergraph-node-types';
import { HypergraphToolbar } from './hypergraph-toolbar';
import { HypergraphDetailPanel } from './hypergraph-detail-panel';
import { DemoScenarioDashboard } from './demo-scenario-dashboard';

const ALL_NODE_KINDS = new Set(['entity', 'capability', 'device', 'channel', 'task']);
const ALL_EDGE_KINDS = new Set(['has_capability', 'requires', 'equips', 'provides', 'enables', 'collaborates']);

type ViewTab = 'graph' | 'dashboard';

export interface HypergraphViewProps {
    backendUrl: string;
}

export function HypergraphView({ backendUrl }: HypergraphViewProps) {
    const [activeTab, setActiveTab] = React.useState<ViewTab>('graph');
    const [graphData, setGraphData] = React.useState<HypergraphData | null>(null);
    const [stats, setStats] = React.useState<HypergraphStats | null>(null);
    const [direction, setDirection] = React.useState<'TB' | 'LR'>('LR');
    const [nodeKinds, setNodeKinds] = React.useState(new Set(ALL_NODE_KINDS));
    const [edgeKinds, setEdgeKinds] = React.useState(new Set(ALL_EDGE_KINDS));
    const [focusEntity, setFocusEntity] = React.useState('');
    const [selectedNode, setSelectedNode] = React.useState<any>(null);
    const [selectedEdge, setSelectedEdge] = React.useState<any>(null);
    const [error, setError] = React.useState<string | null>(null);

    const [nodes, setNodes, onNodesChange] = useNodesState([] as Node[]);
    const [edges, setEdges, onEdgesChange] = useEdgesState([] as Edge[]);

    const fetchGraph = React.useCallback(async () => {
        try {
            setError(null);
            const url = focusEntity
                ? `${backendUrl}/api/v1/capability/graph/entity/${encodeURIComponent(focusEntity)}`
                : `${backendUrl}/api/v1/capability/graph`;
            const resp = await fetch(url);
            if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
            const data: HypergraphData = await resp.json();
            setGraphData(data);

            const statsResp = await fetch(`${backendUrl}/api/v1/capability/graph/stats`);
            if (statsResp.ok) {
                setStats(await statsResp.json());
            }
        } catch (e: any) {
            setError(e.message ?? String(e));
        }
    }, [backendUrl, focusEntity]);

    React.useEffect(() => { fetchGraph(); }, [fetchGraph]);

    React.useEffect(() => {
        if (!graphData) return;
        const result = layoutHypergraph(graphData, direction, { nodeKinds, edgeKinds });
        setNodes(result.nodes);
        setEdges(result.edges);
    }, [graphData, direction, nodeKinds, edgeKinds]);

    const entityIds = React.useMemo(() => {
        if (!graphData) return [];
        return Object.entries(graphData.nodes)
            .filter(([, n]) => n.kind === 'entity')
            .map(([id]) => id);
    }, [graphData]);

    const toggleKind = (set: Set<string>, kind: string): Set<string> => {
        const next = new Set(set);
        if (next.has(kind)) next.delete(kind);
        else next.add(kind);
        return next;
    };

    const onNodeClick = React.useCallback((_: any, node: any) => {
        setSelectedEdge(null);
        setSelectedNode({ id: node.id, kind: node.data.kind, attrs: node.data.attrs });
    }, []);

    const onEdgeClick = React.useCallback((_: any, edge: any) => {
        if (!edge.data) return;
        setSelectedNode(null);
        setSelectedEdge(edge.data);
    }, []);

    const tabStyle = (tab: ViewTab): React.CSSProperties => ({
        padding: '4px 14px', cursor: 'pointer', fontSize: 12, fontWeight: activeTab === tab ? 700 : 400,
        background: activeTab === tab ? 'var(--theia-editor-background, #fff)' : 'transparent',
        border: 'none', borderBottom: activeTab === tab ? '2px solid #4A90D9' : '2px solid transparent',
        color: activeTab === tab ? '#4A90D9' : 'var(--theia-foreground, #555)',
    });

    return (
        <div style={{ width: '100%', height: '100%', display: 'flex', flexDirection: 'column', position: 'relative' }}>
            {/* Tab bar */}
            <div style={{ display: 'flex', gap: 0, borderBottom: '1px solid var(--theia-border-color, #ddd)' }}>
                <button style={tabStyle('graph')} onClick={() => setActiveTab('graph')}>超图拓扑</button>
                <button style={tabStyle('dashboard')} onClick={() => setActiveTab('dashboard')}>演示仪表盘</button>
            </div>

            {activeTab === 'graph' && (
                <>
                    <HypergraphToolbar
                        onRefresh={fetchGraph}
                        direction={direction}
                        onDirectionChange={setDirection}
                        nodeKinds={nodeKinds}
                        edgeKinds={edgeKinds}
                        onNodeKindToggle={k => setNodeKinds(toggleKind(nodeKinds, k))}
                        onEdgeKindToggle={k => setEdgeKinds(toggleKind(edgeKinds, k))}
                        stats={stats}
                        entityIds={entityIds}
                        focusEntity={focusEntity}
                        onFocusEntity={setFocusEntity}
                    />

                    {error && (
                        <div style={{ padding: 12, color: '#E85D75', background: '#FFF0F0', fontSize: 12 }}>
                            连接失败: {error}
                            <button onClick={fetchGraph} style={{ marginLeft: 8, cursor: 'pointer' }}>重试</button>
                        </div>
                    )}

                    <div style={{ flex: 1, position: 'relative' }}>
                        <ReactFlow
                            nodes={nodes}
                            edges={edges}
                            onNodesChange={onNodesChange}
                            onEdgesChange={onEdgesChange}
                            onNodeClick={onNodeClick}
                            onEdgeClick={onEdgeClick}
                            nodeTypes={hypergraphNodeTypes}
                            fitView
                            minZoom={0.1}
                            maxZoom={3}
                            attributionPosition="bottom-left"
                        >
                            <Controls />
                            <MiniMap
                                nodeStrokeWidth={3}
                                zoomable
                                pannable
                            />
                            <Background variant={BackgroundVariant.Dots} gap={16} size={1} />
                        </ReactFlow>

                        <HypergraphDetailPanel
                            selectedNode={selectedNode}
                            selectedEdge={selectedEdge}
                            onClose={() => { setSelectedNode(null); setSelectedEdge(null); }}
                        />
                    </div>
                </>
            )}

            {activeTab === 'dashboard' && (
                <div style={{ flex: 1, overflow: 'auto' }}>
                    <DemoScenarioDashboard backendUrl={backendUrl} />
                </div>
            )}
        </div>
    );
}
