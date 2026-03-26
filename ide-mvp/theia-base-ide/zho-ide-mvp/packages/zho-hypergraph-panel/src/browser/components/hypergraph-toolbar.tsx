import * as React from 'react';

const ALL_NODE_KINDS = ['entity', 'capability', 'device', 'channel', 'task'];
const ALL_EDGE_KINDS = ['has_capability', 'requires', 'equips', 'provides', 'enables', 'collaborates'];

const KIND_COLORS: Record<string, string> = {
    entity: '#4A90D9', capability: '#7B61FF', device: '#F5A623',
    channel: '#50E3C2', task: '#E85D75',
    has_capability: '#7B61FF', requires: '#E85D75', equips: '#F5A623',
    provides: '#50E3C2', enables: '#7B61FF', collaborates: '#50E3C2',
};

export interface ToolbarProps {
    onRefresh: () => void;
    direction: 'TB' | 'LR';
    onDirectionChange: (d: 'TB' | 'LR') => void;
    nodeKinds: Set<string>;
    edgeKinds: Set<string>;
    onNodeKindToggle: (kind: string) => void;
    onEdgeKindToggle: (kind: string) => void;
    stats: { total_nodes: number; total_edges: number } | null;
    entityIds: string[];
    focusEntity: string;
    onFocusEntity: (id: string) => void;
}

export function HypergraphToolbar(props: ToolbarProps) {
    const { onRefresh, direction, onDirectionChange, nodeKinds, edgeKinds,
        onNodeKindToggle, onEdgeKindToggle, stats, entityIds, focusEntity, onFocusEntity } = props;

    return (
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', padding: '6px 8px',
            borderBottom: '1px solid var(--theia-border-color, #ddd)', flexWrap: 'wrap', fontSize: 12 }}>

            <button onClick={onRefresh} title="刷新"
                style={{ padding: '2px 8px', cursor: 'pointer' }}>↻ 刷新</button>

            <span style={{ borderLeft: '1px solid #ccc', height: 16 }} />

            <span style={{ fontWeight: 600 }}>布局:</span>
            <button onClick={() => onDirectionChange('LR')}
                style={{ padding: '2px 6px', cursor: 'pointer', fontWeight: direction === 'LR' ? 700 : 400 }}>← →</button>
            <button onClick={() => onDirectionChange('TB')}
                style={{ padding: '2px 6px', cursor: 'pointer', fontWeight: direction === 'TB' ? 700 : 400 }}>↓</button>

            <span style={{ borderLeft: '1px solid #ccc', height: 16 }} />

            <span style={{ fontWeight: 600 }}>节点:</span>
            {ALL_NODE_KINDS.map(k => (
                <label key={k} style={{ display: 'flex', alignItems: 'center', gap: 2, cursor: 'pointer' }}>
                    <input type="checkbox" checked={nodeKinds.has(k)} onChange={() => onNodeKindToggle(k)} />
                    <span style={{ color: KIND_COLORS[k] }}>{k}</span>
                </label>
            ))}

            <span style={{ borderLeft: '1px solid #ccc', height: 16 }} />

            <span style={{ fontWeight: 600 }}>边:</span>
            {ALL_EDGE_KINDS.map(k => (
                <label key={k} style={{ display: 'flex', alignItems: 'center', gap: 2, cursor: 'pointer' }}>
                    <input type="checkbox" checked={edgeKinds.has(k)} onChange={() => onEdgeKindToggle(k)} />
                    <span style={{ color: KIND_COLORS[k] || '#999' }}>{k}</span>
                </label>
            ))}

            <span style={{ borderLeft: '1px solid #ccc', height: 16 }} />

            <span style={{ fontWeight: 600 }}>聚焦:</span>
            <select value={focusEntity} onChange={e => onFocusEntity(e.target.value)}
                style={{ fontSize: 11, padding: '1px 4px' }}>
                <option value="">全部</option>
                {entityIds.map(id => <option key={id} value={id}>{id}</option>)}
            </select>

            {stats && (
                <span style={{ marginLeft: 'auto', color: 'var(--theia-descriptionForeground, #888)' }}>
                    {stats.total_nodes} 节点 · {stats.total_edges} 边
                </span>
            )}
        </div>
    );
}
