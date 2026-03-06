import * as React from 'react';
import { NodeInfo } from '../common/protocol';

function formatTime(timestamp: number): string {
    if (!timestamp) return '未知';
    const diff = Date.now() - timestamp;
    if (diff < 1000) return '刚刚';
    if (diff < 60000) return `${Math.floor(diff / 1000)}秒前`;
    if (diff < 3600000) return `${Math.floor(diff / 60000)}分钟前`;
    if (diff < 86400000) return `${Math.floor(diff / 3600000)}小时前`;
    return new Date(timestamp).toLocaleString('zh-CN');
}

const nodeTypeLabels: Record<string, string> = {
    'unreal': 'UE5',
    'robot': '机器人',
    'uav': '无人机',
    'human': '人员',
    'object': '物体',
    'python': 'Python',
    'cli': 'CLI',
    'worker': 'Worker',
    'unknown': '未知'
};

const nodeTypeIcons: Record<string, string> = {
    'robot': 'codicon-pulse',
    'uav': 'codicon-rocket',
    'human': 'codicon-person',
    'object': 'codicon-package',
    'unreal': 'codicon-vm',
    'python': 'codicon-terminal',
    'cli': 'codicon-terminal',
    'worker': 'codicon-server-process',
};

const stateLabels: Record<string, { text: string; className: string }> = {
    'IDLE': { text: '空闲', className: 'state-idle' },
    'WORKING': { text: '工作中', className: 'state-working' },
    'MOVING': { text: '移动中', className: 'state-working' },
    'ERROR': { text: '异常', className: 'state-error' },
};

function formatCoord(v: number): string {
    return v.toFixed(0);
}

interface NodeItemProps {
    node: NodeInfo;
    selected?: boolean;
    planningActive?: boolean;
    onSelect?: (node: NodeInfo) => void;
    onFocus?: (node: NodeInfo) => void;
    onPlanPath?: (node: NodeInfo) => void;
}

export const NodeItem: React.FC<NodeItemProps> = ({ node, selected, planningActive, onSelect, onFocus, onPlanPath }) => {
    const statusClass = node.online ? 'online' : 'offline';
    const selectedClass = selected ? 'selected' : '';
    const typeLabel = nodeTypeLabels[node.nodeType] || node.nodeType;
    const iconClass = nodeTypeIcons[node.nodeType] || 'codicon-circle-outline';
    const stateInfo = node.entityState ? stateLabels[node.entityState] : undefined;
    const hasPose = node.pose && node.online;
    const batteryPct = node.battery != null ? Math.round(node.battery * 100) : undefined;

    return (
        <div
            className={`node-item ${statusClass} ${selectedClass}`}
            onClick={() => onSelect?.(node)}
            role="button"
            tabIndex={0}
        >
            <div className="node-item-header">
                <span className="status-dot" title={node.online ? '在线' : '离线'} />
                <span className={`node-icon codicon ${iconClass}`} />
                <span className="node-name" title={node.nodeId}>{node.displayName || node.nodeId}</span>
                <span className="node-type">{typeLabel}</span>
                {stateInfo && (
                    <span className={`node-state ${stateInfo.className}`}>{stateInfo.text}</span>
                )}
            </div>
            {hasPose && (
                <div className="node-detail">
                    <span className="node-pose" title="位置 (X, Y, Z)">
                        ({formatCoord(node.pose!.x)}, {formatCoord(node.pose!.y)}, {formatCoord(node.pose!.z)})
                    </span>
                    {batteryPct != null && (
                        <span className="node-battery" title={`电量 ${batteryPct}%`}>
                            <span className="battery-bar">
                                <span
                                    className={`battery-fill ${batteryPct < 20 ? 'low' : ''}`}
                                    style={{ width: `${batteryPct}%` }}
                                />
                            </span>
                            <span className="battery-text">{batteryPct}%</span>
                        </span>
                    )}
                    {onFocus && (
                        <button
                            className="node-focus-btn"
                            title="聚焦到此实体"
                            onClick={(e) => { e.stopPropagation(); onFocus(node); }}
                        >
                            <span className="codicon codicon-eye" />
                        </button>
                    )}
                    {onPlanPath && !planningActive && (
                        <button
                            className="node-plan-btn"
                            title="规划路径"
                            onClick={(e) => { e.stopPropagation(); onPlanPath(node); }}
                        >
                            <span className="codicon codicon-compass" />
                        </button>
                    )}
                </div>
            )}
            {node.objectMeta && (
                <div className="node-detail node-object-meta">
                    {node.objectMeta.objectType && node.objectMeta.objectType !== 'object' && (
                        <span className="node-obj-type">{node.objectMeta.objectType}</span>
                    )}
                    {node.objectMeta.extent && (
                        <span className="node-obj-dim">
                            {node.objectMeta.extent.x.toFixed(0)}×{node.objectMeta.extent.y.toFixed(0)}×{node.objectMeta.extent.z.toFixed(0)}
                        </span>
                    )}
                    {node.objectMeta.material && (
                        <span className="node-obj-mat">{node.objectMeta.material}</span>
                    )}
                    {node.objectMeta.isStatic && <span className="node-obj-flag">静态</span>}
                </div>
            )}
            {!hasPose && !node.online && (
                <div className="node-detail">
                    <span className="node-offline-hint">离线 · {formatTime(node.lastHeartbeat)}</span>
                </div>
            )}
        </div>
    );
};

interface NodeListProps {
    nodes: NodeInfo[];
    selectedNodeId?: string;
    planningEntityId?: string;
    onSelectNode?: (node: NodeInfo) => void;
    onFocusNode?: (node: NodeInfo) => void;
    onPlanPath?: (node: NodeInfo) => void;
}

export const NodeList: React.FC<NodeListProps> = ({ nodes, selectedNodeId, planningEntityId, onSelectNode, onFocusNode, onPlanPath }) => {
    if (nodes.length === 0) {
        return (
            <div className="node-list">
                <div className="node-list-placeholder">
                    暂无节点连接
                </div>
            </div>
        );
    }

    const sortedNodes = [...nodes].sort((a, b) => {
        if (a.online === b.online) return a.nodeId.localeCompare(b.nodeId);
        return a.online ? -1 : 1;
    });

    return (
        <div className="node-list">
            {sortedNodes.map(node => (
                <NodeItem
                    key={node.nodeId}
                    node={node}
                    selected={node.nodeId === selectedNodeId}
                    planningActive={!!planningEntityId}
                    onSelect={onSelectNode}
                    onFocus={onFocusNode}
                    onPlanPath={onPlanPath}
                />
            ))}
        </div>
    );
};
