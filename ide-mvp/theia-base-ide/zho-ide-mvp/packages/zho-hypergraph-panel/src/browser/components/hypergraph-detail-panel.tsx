import * as React from 'react';

interface DetailPanelProps {
    selectedNode: { id: string; kind: string; attrs: Record<string, any> } | null;
    selectedEdge: { edgeId: string; kind: string; weight: number; nodes: string[]; attrs: Record<string, any> } | null;
    onClose: () => void;
}

const SKIP_ATTRS = new Set(['entity_type', 'type', 'status', 'source', 'input_schema', 'preconditions', 'effects', 'ue_action_type', 'ue_param_layout', 'channel_quality_map']);

function renderValue(v: any): string {
    if (v === null || v === undefined) return '—';
    if (typeof v === 'object') return JSON.stringify(v, null, 1);
    if (typeof v === 'number') return Number(v).toFixed(v % 1 === 0 ? 0 : 3);
    return String(v);
}

function CollapsibleSection({ title, icon, defaultOpen, children }: {
    title: string; icon: string; defaultOpen?: boolean; children: React.ReactNode
}) {
    const [open, setOpen] = React.useState(defaultOpen ?? false);
    return (
        <div style={{ marginTop: 8, borderTop: '1px solid var(--theia-border-color, #eee)', paddingTop: 6 }}>
            <div
                onClick={() => setOpen(!open)}
                style={{ cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 4, fontWeight: 600, fontSize: 11 }}
            >
                <span className={`codicon codicon-${open ? 'chevron-down' : 'chevron-right'}`} style={{ fontSize: 10 }} />
                <span className={`codicon codicon-${icon}`} style={{ fontSize: 10 }} />
                {title}
            </div>
            {open && <div style={{ marginTop: 4, paddingLeft: 4 }}>{children}</div>}
        </div>
    );
}

function InputSchemaTable({ schema }: { schema: Record<string, any> }) {
    const entries = Object.entries(schema);
    if (entries.length === 0) return <div style={{ color: '#888', fontSize: 10 }}>无参数定义</div>;
    return (
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 10 }}>
            <thead>
                <tr style={{ borderBottom: '1px solid var(--theia-border-color, #ddd)' }}>
                    <th style={{ textAlign: 'left', padding: 2 }}>参数</th>
                    <th style={{ textAlign: 'left', padding: 2 }}>类型</th>
                    <th style={{ textAlign: 'center', padding: 2 }}>必填</th>
                    <th style={{ textAlign: 'left', padding: 2 }}>来源</th>
                </tr>
            </thead>
            <tbody>
                {entries.map(([name, def]) => (
                    <tr key={name} style={{ borderBottom: '1px solid var(--theia-border-color, #f0f0f0)' }}>
                        <td style={{ padding: 2, fontWeight: 500 }} title={def.description || ''}>{name}</td>
                        <td style={{ padding: 2, color: '#888' }}>{def.type || '?'}</td>
                        <td style={{ padding: 2, textAlign: 'center' }}>{def.required ? '✓' : '—'}</td>
                        <td style={{ padding: 2, color: '#888' }}>{def.source || '—'}</td>
                    </tr>
                ))}
            </tbody>
        </table>
    );
}

function PreconditionList({ items, blackboard }: { items: string[]; blackboard?: Record<string, any> }) {
    if (items.length === 0) return <div style={{ color: '#888', fontSize: 10 }}>无前置条件</div>;
    const bb = blackboard || {};
    return (
        <div>
            {items.map(pc => {
                const satisfied = !!bb[pc];
                return (
                    <div key={pc} style={{ fontSize: 10, display: 'flex', alignItems: 'center', gap: 4, marginBottom: 2 }}>
                        <span style={{ color: satisfied ? '#66bb6a' : '#ef5350' }}>
                            {satisfied ? '✓' : '✗'}
                        </span>
                        <span>{pc}</span>
                    </div>
                );
            })}
        </div>
    );
}

function EffectList({ items }: { items: string[] }) {
    if (items.length === 0) return <div style={{ color: '#888', fontSize: 10 }}>无效果定义</div>;
    return (
        <div>
            {items.map(eff => (
                <div key={eff} style={{ fontSize: 10, display: 'flex', alignItems: 'center', gap: 4, marginBottom: 2 }}>
                    <span style={{ color: '#42a5f5' }}>→</span>
                    <span>{eff}</span>
                </div>
            ))}
        </div>
    );
}

export function HypergraphDetailPanel({ selectedNode, selectedEdge, onClose }: DetailPanelProps) {
    if (!selectedNode && !selectedEdge) return null;

    const isCapability = selectedNode?.kind === 'capability';
    const inputSchema = selectedNode?.attrs?.input_schema;
    const preconditions: string[] = selectedNode?.attrs?.preconditions || [];
    const effects: string[] = selectedNode?.attrs?.effects || [];
    const ueActionType = selectedNode?.attrs?.ue_action_type;

    return (
        <div style={{
            position: 'absolute', right: 0, top: 0, bottom: 0, width: 280,
            background: 'var(--theia-editor-background, #fff)',
            borderLeft: '1px solid var(--theia-border-color, #ddd)',
            padding: 12, fontSize: 12, overflowY: 'auto', zIndex: 10,
        }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}>
                <span style={{ fontWeight: 700 }}>详情</span>
                <button onClick={onClose} style={{ cursor: 'pointer', border: 'none', background: 'none' }}>✕</button>
            </div>

            {selectedNode && (
                <>
                    <div style={{ fontWeight: 600, color: '#4A90D9', marginBottom: 6 }}>
                        {selectedNode.kind}: {selectedNode.id}
                    </div>
                    {ueActionType && (
                        <div style={{ fontSize: 10, color: '#80cbc4', marginBottom: 4 }}>
                            UE actionType: <strong>{ueActionType}</strong>
                        </div>
                    )}
                    <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                        <tbody>
                            {Object.entries(selectedNode.attrs)
                                .filter(([k]) => !SKIP_ATTRS.has(k))
                                .map(([k, v]) => (
                                    <tr key={k} style={{ borderBottom: '1px solid var(--theia-border-color, #eee)' }}>
                                        <td style={{ padding: '3px 4px', color: '#888', whiteSpace: 'nowrap' }}>{k}</td>
                                        <td style={{ padding: '3px 4px', wordBreak: 'break-all' }}>{renderValue(v)}</td>
                                    </tr>
                                ))}
                        </tbody>
                    </table>

                    {isCapability && inputSchema && typeof inputSchema === 'object' && (
                        <CollapsibleSection title="Input Schema" icon="symbol-parameter" defaultOpen>
                            <InputSchemaTable schema={inputSchema} />
                        </CollapsibleSection>
                    )}

                    {isCapability && preconditions.length > 0 && (
                        <CollapsibleSection title="Preconditions" icon="shield">
                            <PreconditionList items={preconditions} />
                        </CollapsibleSection>
                    )}

                    {isCapability && effects.length > 0 && (
                        <CollapsibleSection title="Effects" icon="arrow-right">
                            <EffectList items={effects} />
                        </CollapsibleSection>
                    )}
                </>
            )}

            {selectedEdge && (
                <>
                    <div style={{ fontWeight: 600, color: '#7B61FF', marginBottom: 6 }}>
                        {selectedEdge.kind}
                    </div>
                    <div style={{ marginBottom: 4 }}>
                        {selectedEdge.nodes.join(' ↔ ')}
                    </div>
                    <div style={{ marginBottom: 8 }}>
                        weight: <strong>{selectedEdge.weight.toFixed(3)}</strong>
                    </div>
                    {Object.keys(selectedEdge.attrs).length > 0 && (
                        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                            <tbody>
                                {Object.entries(selectedEdge.attrs).map(([k, v]) => (
                                    <tr key={k} style={{ borderBottom: '1px solid var(--theia-border-color, #eee)' }}>
                                        <td style={{ padding: '3px 4px', color: '#888', whiteSpace: 'nowrap' }}>{k}</td>
                                        <td style={{ padding: '3px 4px', wordBreak: 'break-all' }}>{renderValue(v)}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    )}

                    {selectedEdge.attrs?.proficiency_history && (
                        <div style={{ marginTop: 8 }}>
                            <div style={{ fontWeight: 600, marginBottom: 4 }}>proficiency 历史</div>
                            {(selectedEdge.attrs.proficiency_history as Array<{ value: number }>).map((h, i) => (
                                <span key={i} style={{ marginRight: 4 }}>{Number(h.value).toFixed(2)}</span>
                            ))}
                        </div>
                    )}
                </>
            )}
        </div>
    );
}
