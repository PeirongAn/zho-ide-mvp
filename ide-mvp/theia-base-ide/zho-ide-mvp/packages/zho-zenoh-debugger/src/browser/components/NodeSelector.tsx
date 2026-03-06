import * as React from 'react';
import { ManifestData, ManifestNode } from '../../common/protocol';

interface Props {
    manifest: ManifestData | null;
    selectedNode: ManifestNode | null;
    onSelect: (node: ManifestNode) => void;
}

export const NodeSelector: React.FC<Props> = ({ manifest, selectedNode, onSelect }) => {
    if (!manifest || manifest.nodeCount === 0) {
        return <div className='zdbg-empty'>无节点（请运行 generate.ps1）</div>;
    }

    const grouped = new Map<string, ManifestNode[]>();
    for (const node of manifest.nodes) {
        const group = grouped.get(node.source) || [];
        group.push(node);
        grouped.set(node.source, group);
    }

    return (
        <div className='zdbg-node-list'>
            {Array.from(grouped.entries()).map(([source, nodes]) => (
                <NodeGroup
                    key={source}
                    source={source}
                    nodes={nodes}
                    selectedNode={selectedNode}
                    onSelect={onSelect}
                />
            ))}
        </div>
    );
};

const NodeGroup: React.FC<{
    source: string;
    nodes: ManifestNode[];
    selectedNode: ManifestNode | null;
    onSelect: (node: ManifestNode) => void;
}> = ({ source, nodes, selectedNode, onSelect }) => {
    const [expanded, setExpanded] = React.useState(true);

    return (
        <div className='zdbg-node-group'>
            <div className='zdbg-group-header' onClick={() => setExpanded(!expanded)}>
                <span className={`codicon codicon-chevron-${expanded ? 'down' : 'right'}`} />
                <span className='zdbg-group-name'>{source}</span>
                <span className='zdbg-group-count'>{nodes.length}</span>
            </div>
            {expanded && nodes.map(node => (
                <div
                    key={node.protoType}
                    className={`zdbg-node-item ${selectedNode?.protoType === node.protoType ? 'selected' : ''}`}
                    onClick={() => onSelect(node)}
                    title={`${node.protoType}\n${node.zenohTopic}\n${node.description}`}
                >
                    <span className='codicon codicon-symbol-structure' />
                    <span className='zdbg-node-item-name'>{node.messageName}</span>
                </div>
            ))}
        </div>
    );
};
