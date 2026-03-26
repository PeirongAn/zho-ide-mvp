import * as React from 'react';
import { Handle, Position } from '@xyflow/react';
import type { NodeStyleConfig } from './hypergraph-layout';

interface HypergraphNodeData {
    id: string;
    kind: string;
    attrs: Record<string, any>;
    style: NodeStyleConfig;
}

function HypergraphNodeComponent({ data }: { data: HypergraphNodeData }) {
    const { style, kind, attrs, id } = data;
    const label = attrs?.display_name || attrs?.entity_id || id;
    const hasLearned = attrs?.optimal_x !== undefined;
    const borderColor = hasLearned ? '#FFD700' : style.color;
    const borderWidth = hasLearned ? 2 : 1;

    return (
        <div
            style={{
                background: style.color + '15',
                border: `${borderWidth}px solid ${borderColor}`,
                borderRadius: 8,
                padding: '6px 10px',
                minWidth: style.width,
                fontSize: 12,
                fontFamily: 'var(--theia-ui-font-family, sans-serif)',
                cursor: 'pointer',
            }}
        >
            <Handle type="target" position={Position.Left} style={{ background: style.color }} />
            <div style={{ fontWeight: 600, color: style.color, marginBottom: 2 }}>
                {style.icon} {kind}
            </div>
            <div style={{ color: 'var(--theia-foreground, #333)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: style.width - 20 }}>
                {label}
            </div>
            {kind === 'entity' && attrs?.status && (
                <div style={{ fontSize: 10, color: attrs.status === 'online' ? '#4CAF50' : '#F44336', marginTop: 2 }}>
                    ● {attrs.status}
                    {attrs.battery !== undefined && ` | 🔋 ${Math.round(attrs.battery * 100)}%`}
                </div>
            )}
            {kind === 'device' && (() => {
                const battery = attrs?.constraints?.battery;
                const deviceStatus = attrs?.status || 'unknown';
                const degraded = battery !== undefined && battery < 0.3;
                const statusColor = deviceStatus === 'online'
                    ? (degraded ? '#FF9800' : '#4CAF50')
                    : '#F44336';
                return (
                    <div style={{ fontSize: 10, color: statusColor, marginTop: 2 }}>
                        ● {deviceStatus} ({attrs?.type || ''})
                        {battery !== undefined && (
                            <span style={{ marginLeft: 4, color: battery < 0.15 ? '#F44336' : battery < 0.3 ? '#FF9800' : '#4CAF50' }}>
                                🔋 {Math.round(battery * 100)}%
                            </span>
                        )}
                        {degraded && <span style={{ color: '#F44336', fontWeight: 700, marginLeft: 2 }}>⚠</span>}
                    </div>
                );
            })()}
            {hasLearned && (
                <div style={{ fontSize: 10, color: '#FFD700', marginTop: 2 }}>
                    ★ optimal_x: {Number(attrs.optimal_x).toFixed(2)}
                </div>
            )}
            <Handle type="source" position={Position.Right} style={{ background: style.color }} />
        </div>
    );
}

export const hypergraphNodeTypes = {
    hypergraphNode: HypergraphNodeComponent,
};
