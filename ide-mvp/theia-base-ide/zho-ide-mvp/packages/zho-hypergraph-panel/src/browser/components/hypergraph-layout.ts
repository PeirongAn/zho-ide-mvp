import dagre from '@dagrejs/dagre';
import type { Node, Edge } from '@xyflow/react';
import type { HypergraphData } from '../../common/protocol';

export interface NodeStyleConfig {
    color: string;
    width: number;
    height: number;
    icon: string;
}

const NODE_STYLE: Record<string, NodeStyleConfig> = {
    entity:     { color: '#4A90D9', width: 180, height: 60, icon: '🤖' },
    capability: { color: '#7B61FF', width: 160, height: 50, icon: '⚡' },
    device:     { color: '#F5A623', width: 140, height: 50, icon: '📱' },
    channel:    { color: '#50E3C2', width: 130, height: 44, icon: '📡' },
    task:       { color: '#E85D75', width: 160, height: 50, icon: '📋' },
};

const EDGE_STYLE: Record<string, { color: string; dash?: string; animated: boolean }> = {
    has_capability: { color: '#7B61FF', animated: false },
    requires:       { color: '#E85D75', dash: '5,5', animated: false },
    collaborates:   { color: '#50E3C2', animated: true },
    equips:         { color: '#F5A623', animated: false },
    provides:       { color: '#50E3C2', animated: false },
    enables:        { color: '#7B61FF', dash: '3,3', animated: false },
};

export function getNodeStyle(kind: string): NodeStyleConfig {
    return NODE_STYLE[kind] ?? NODE_STYLE.entity;
}

/** Map a provides-edge weight [0, 1] to a green→red gradient color. */
function weightToColor(w: number): string {
    const t = Math.max(0, Math.min(1, w));
    const r = Math.round(255 * (1 - t));
    const g = Math.round(200 * t);
    return `rgb(${r}, ${g}, 50)`;
}

export function layoutHypergraph(
    data: HypergraphData,
    direction: 'TB' | 'LR' = 'LR',
    filters?: { nodeKinds?: Set<string>; edgeKinds?: Set<string> },
): { nodes: Node[]; edges: Edge[] } {
    const g = new dagre.graphlib.Graph();
    g.setDefaultEdgeLabel(() => ({}));
    g.setGraph({ rankdir: direction, nodesep: 60, ranksep: 100, marginx: 30, marginy: 30 });

    const filteredNodes = Object.entries(data.nodes).filter(
        ([, n]) => !filters?.nodeKinds || filters.nodeKinds.has(n.kind),
    );
    const nodeIdSet = new Set(filteredNodes.map(([id]) => id));

    for (const [id, node] of filteredNodes) {
        const style = getNodeStyle(node.kind);
        g.setNode(id, { width: style.width, height: style.height });
    }

    const rfEdges: Edge[] = [];
    for (const [edgeId, edge] of Object.entries(data.edges)) {
        if (filters?.edgeKinds && !filters.edgeKinds.has(edge.kind)) continue;

        const nodeList = edge.nodes.filter(n => nodeIdSet.has(n));
        if (nodeList.length < 2) continue;

        const baseStyle = EDGE_STYLE[edge.kind] ?? { color: '#999', animated: false };
        const edgeColor = edge.kind === 'provides'
            ? weightToColor(edge.weight)
            : baseStyle.color;

        if (nodeList.length === 2) {
            g.setEdge(nodeList[0], nodeList[1]);
            rfEdges.push({
                id: edgeId,
                source: nodeList[0],
                target: nodeList[1],
                type: 'smoothstep',
                animated: baseStyle.animated,
                style: { stroke: edgeColor, strokeDasharray: baseStyle.dash, strokeWidth: edge.kind === 'provides' && edge.weight < 1 ? 3 : 1 },
                label: `${edge.kind} (${edge.weight.toFixed(2)})`,
                data: { ...edge, edgeId },
            });
        } else {
            const centerId = `_he_${edgeId}`;
            g.setNode(centerId, { width: 24, height: 24 });
            for (const nid of nodeList) {
                g.setEdge(centerId, nid);
                rfEdges.push({
                    id: `${edgeId}__${nid}`,
                    source: centerId,
                    target: nid,
                    type: 'smoothstep',
                    animated: baseStyle.animated,
                    style: { stroke: edgeColor, strokeDasharray: baseStyle.dash },
                });
            }
        }
    }

    dagre.layout(g);

    const rfNodes: Node[] = filteredNodes.map(([id, node]) => {
        const pos = g.node(id);
        const style = getNodeStyle(node.kind);
        return {
            id,
            type: 'hypergraphNode',
            position: {
                x: (pos?.x ?? 0) - style.width / 2,
                y: (pos?.y ?? 0) - style.height / 2,
            },
            data: { id, kind: node.kind, attrs: node.attrs, style },
        };
    });

    return { nodes: rfNodes, edges: rfEdges };
}
