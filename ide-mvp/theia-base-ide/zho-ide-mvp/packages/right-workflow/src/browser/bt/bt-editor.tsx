/**
 * bt-editor.tsx — 行为树编辑功能
 *
 * 提供增删改节点、调整父子关系等编辑能力。
 * 编辑后的树可以保存为新版本。
 */

import type { BehaviorTree, BTNode, BTNodeType } from './bt-schema';
import { genBTNodeId, getNodeCategory } from './bt-schema';

export function addNode(
    tree: BehaviorTree,
    parentId: string,
    type: BTNodeType,
    name: string,
    insertIndex?: number,
): BehaviorTree {
    const parent = tree.nodes[parentId];
    if (!parent) throw new Error(`Parent node ${parentId} not found`);

    const category = getNodeCategory(parent.type);
    if (category === 'leaf') throw new Error('Cannot add children to a leaf node');

    const newId = genBTNodeId();
    const newNode: BTNode = {
        id: newId,
        type,
        name,
        status: 'idle',
        children: getNodeCategory(type) !== 'leaf' ? [] : undefined,
    };

    const newNodes = { ...tree.nodes, [newId]: newNode };
    const parentChildren = [...(parent.children || [])];
    if (insertIndex !== undefined && insertIndex >= 0) {
        parentChildren.splice(insertIndex, 0, newId);
    } else {
        parentChildren.push(newId);
    }
    newNodes[parentId] = { ...parent, children: parentChildren };

    return {
        ...tree,
        nodes: newNodes,
        updatedAt: new Date().toISOString(),
    };
}

export function removeNode(tree: BehaviorTree, nodeId: string): BehaviorTree {
    if (nodeId === tree.rootId) throw new Error('Cannot remove root node');

    const descendants = collectDescendants(tree, nodeId);
    const toRemove = new Set([nodeId, ...descendants]);

    const newNodes: Record<string, BTNode> = {};
    for (const [id, node] of Object.entries(tree.nodes)) {
        if (toRemove.has(id)) continue;
        newNodes[id] = {
            ...node,
            children: node.children?.filter(c => !toRemove.has(c)),
        };
    }

    return {
        ...tree,
        nodes: newNodes,
        updatedAt: new Date().toISOString(),
    };
}

export function updateNode(tree: BehaviorTree, nodeId: string, patch: Partial<BTNode>): BehaviorTree {
    const node = tree.nodes[nodeId];
    if (!node) throw new Error(`Node ${nodeId} not found`);

    return {
        ...tree,
        nodes: {
            ...tree.nodes,
            [nodeId]: { ...node, ...patch, id: nodeId },
        },
        updatedAt: new Date().toISOString(),
    };
}

export function moveNode(tree: BehaviorTree, nodeId: string, newParentId: string, insertIndex?: number): BehaviorTree {
    if (nodeId === tree.rootId) throw new Error('Cannot move root node');

    const newNodes = { ...tree.nodes };

    for (const node of Object.values(newNodes)) {
        if (node.children?.includes(nodeId)) {
            newNodes[node.id] = {
                ...node,
                children: node.children.filter(c => c !== nodeId),
            };
            break;
        }
    }

    const newParent = newNodes[newParentId];
    if (!newParent) throw new Error(`New parent ${newParentId} not found`);
    const parentChildren = [...(newParent.children || [])];
    if (insertIndex !== undefined && insertIndex >= 0) {
        parentChildren.splice(insertIndex, 0, nodeId);
    } else {
        parentChildren.push(nodeId);
    }
    newNodes[newParentId] = { ...newParent, children: parentChildren };

    return {
        ...tree,
        nodes: newNodes,
        updatedAt: new Date().toISOString(),
    };
}

function collectDescendants(tree: BehaviorTree, nodeId: string): string[] {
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
