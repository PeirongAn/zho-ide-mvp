/**
 * bt-layout.ts — 使用 dagre 对行为树进行自上而下的自动布局
 */

import dagre from '@dagrejs/dagre';
import type { Node, Edge } from '@xyflow/react';
import type { BehaviorTree } from './bt-schema';

const NODE_WIDTH = 200;
const NODE_HEIGHT = 60;

export function layoutBehaviorTree(
    tree: BehaviorTree,
): { nodes: Node[]; edges: Edge[] } {
    const g = new dagre.graphlib.Graph();
    g.setDefaultEdgeLabel(() => ({}));
    g.setGraph({ rankdir: 'TB', nodesep: 40, ranksep: 80, marginx: 20, marginy: 20 });

    for (const node of Object.values(tree.nodes)) {
        g.setNode(node.id, { width: NODE_WIDTH, height: NODE_HEIGHT });
    }

    const edges: Edge[] = [];
    for (const node of Object.values(tree.nodes)) {
        if (node.children) {
            for (const childId of node.children) {
                if (tree.nodes[childId]) {
                    const edgeId = `e-${node.id}-${childId}`;
                    g.setEdge(node.id, childId);
                    edges.push({
                        id: edgeId,
                        source: node.id,
                        target: childId,
                        type: 'smoothstep',
                        animated: false,
                    });
                }
            }
        }
    }

    dagre.layout(g);

    const nodes: Node[] = Object.values(tree.nodes).map(node => {
        const pos = g.node(node.id);
        return {
            id: node.id,
            type: 'btNode',
            position: {
                x: (pos?.x ?? 0) - NODE_WIDTH / 2,
                y: (pos?.y ?? 0) - NODE_HEIGHT / 2,
            },
            data: { ...node, treeId: tree.id },
        };
    });

    return { nodes, edges };
}
