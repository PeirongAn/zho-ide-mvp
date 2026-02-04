import * as React from 'react';
import { NodeInfo } from '../common/protocol';

/**
 * 格式化时间显示
 */
function formatTime(timestamp: number): string {
    if (!timestamp) return '未知';
    
    const now = Date.now();
    const diff = now - timestamp;
    
    if (diff < 1000) return '刚刚';
    if (diff < 60000) return `${Math.floor(diff / 1000)}秒前`;
    if (diff < 3600000) return `${Math.floor(diff / 60000)}分钟前`;
    if (diff < 86400000) return `${Math.floor(diff / 3600000)}小时前`;
    
    return new Date(timestamp).toLocaleString('zh-CN');
}

/**
 * 节点类型显示名映射
 */
const nodeTypeLabels: Record<string, string> = {
    'unreal': 'UE5',
    'python': 'Python',
    'cli': 'CLI',
    'worker': 'Worker',
    'unknown': '未知'
};

interface NodeItemProps {
    node: NodeInfo;
    selected?: boolean;
    onSelect?: (node: NodeInfo) => void;
}

export const NodeItem: React.FC<NodeItemProps> = ({ node, selected, onSelect }) => {
    const handleClick = () => {
        if (onSelect) {
            onSelect(node);
        }
    };

    const statusClass = node.online ? 'online' : 'offline';
    const selectedClass = selected ? 'selected' : '';
    const typeLabel = nodeTypeLabels[node.nodeType] || node.nodeType;

    return (
        <div 
            className={`node-item ${statusClass} ${selectedClass}`}
            onClick={handleClick}
            role="button"
            tabIndex={0}
        >
            <span className="status-dot" title={node.online ? '在线' : '离线'} />
            <span className="node-name" title={node.nodeId}>{node.nodeId}</span>
            <span className="node-type">{typeLabel}</span>
            <span className="heartbeat" title="最后心跳">
                {formatTime(node.lastHeartbeat)}
            </span>
        </div>
    );
};

interface NodeListProps {
    nodes: NodeInfo[];
    selectedNodeId?: string;
    onSelectNode?: (node: NodeInfo) => void;
}

export const NodeList: React.FC<NodeListProps> = ({ nodes, selectedNodeId, onSelectNode }) => {
    if (nodes.length === 0) {
        return (
            <div className="node-list">
                <div className="node-list-placeholder">
                    暂无节点连接
                </div>
            </div>
        );
    }

    // 按在线状态排序，在线的在前面
    const sortedNodes = [...nodes].sort((a, b) => {
        if (a.online === b.online) {
            return a.nodeId.localeCompare(b.nodeId);
        }
        return a.online ? -1 : 1;
    });

    return (
        <div className="node-list">
            {sortedNodes.map(node => (
                <NodeItem 
                    key={node.nodeId} 
                    node={node}
                    selected={node.nodeId === selectedNodeId}
                    onSelect={onSelectNode}
                />
            ))}
        </div>
    );
};
