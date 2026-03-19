/**
 * bt-detail-panel.tsx — 行为树节点详情面板（含条件编辑 + Human Directive 卡片）
 */

import * as React from 'react';
import type { BehaviorTree, BTNode, BTCondition } from './bt-schema';
import { NODE_TYPE_META, STATUS_META, EXECUTOR_TYPE_META } from './bt-schema';
import './bt-style.css';

import {
    OperatorDirectiveCard,
    type HumanDirective,
    type HumanResponsePayload,
    type DecisionOption,
} from 'zho-node-panel/lib/browser/operator-directive-card';

export type { HumanDirective, HumanResponsePayload, DecisionOption };

export interface BTDetailPanelProps {
    node: BTNode;
    tree: BehaviorTree;
    isEditing: boolean;
    /** Active human_directive from HMTA Service for this humanGate node */
    activeDirective?: HumanDirective | null;
    /** Number of patrol points currently selected on the minimap */
    patrolPointCount?: number;
    /** Submit the currently selected patrol points */
    onSubmitPatrolPoints?: () => void;
    onHumanDecision: (decision: 'approve' | 'reject') => void;
    /** Called when the user submits a directive response */
    onHumanResponse?: (response: HumanResponsePayload) => void;
    onNodeChange?: (node: BTNode) => void;
}

// Directive types and OperatorDirectiveCard are now imported from shared module

const inputStyle: any = {
    width: '100%', padding: '4px 6px', marginTop: 2,
    background: '#2a2a3a', border: '1px solid #555',
    borderRadius: 3, color: '#e0e0e0', fontSize: 12,
    boxSizing: 'border-box',
};
const selectStyle: any = { ...inputStyle, cursor: 'pointer' };
const labelStyle: any = { fontSize: 11, color: '#888', display: 'block', marginTop: 8 };

function EditField({ label, children }: { label: string; children: React.ReactNode }) {
    return (
        <div>
            <label style={labelStyle}>{label}</label>
            {children}
        </div>
    );
}

export function BTDetailPanel({ node, tree: _tree, isEditing, activeDirective, patrolPointCount, onSubmitPatrolPoints, onHumanDecision, onHumanResponse, onNodeChange }: BTDetailPanelProps): React.ReactElement {
    const typeMeta = NODE_TYPE_META[node.type];
    const statusMeta = STATUS_META[node.status];
    const emit = (patch: Partial<BTNode>) => onNodeChange?.({ ...node, ...patch });

    const rows: Array<{ label: string; value: string | React.ReactNode }> = [
        { label: '类型', value: <span style={{ color: typeMeta?.color }}>{typeMeta?.label || node.type}</span> },
        { label: '状态', value: <span style={{ color: statusMeta?.color }}>{statusMeta?.label || node.status}</span> },
    ];

    if (node.description) {
        rows.push({ label: '描述', value: node.description });
    }

    if (node.executorType && !isEditing) {
        const execMeta = EXECUTOR_TYPE_META[node.executorType];
        rows.push({ label: '执行者', value: `${execMeta?.label} · ${node.executorId || '-'}` });
    }

    if (node.action && !isEditing) {
        rows.push({ label: '动作', value: node.action });
    }

    if (node.params && !isEditing) {
        const paramStr = Object.entries(node.params)
            .map(([k, v]) => `${k}: ${typeof v === 'object' ? JSON.stringify(v).substring(0, 60) : v}`)
            .join(', ');
        rows.push({ label: '参数', value: paramStr || '-' });
    }

    if (node.condition && !isEditing) {
        const cond = node.condition;
        const condStr = cond.expression || `${cond.entityId}.${cond.type} ${cond.operator} ${JSON.stringify(cond.value)}`;
        rows.push({ label: '条件', value: condStr });
    }

    if (node.abortMode && node.abortMode !== 'none' && !isEditing) {
        rows.push({ label: '中断模式', value: node.abortMode });
    }

    if (node.observeKeys?.length && !isEditing) {
        rows.push({ label: '监听键', value: node.observeKeys.join(', ') });
    }

    if (node.estimatedDurationSec && !isEditing) {
        rows.push({ label: '预估耗时', value: `${node.estimatedDurationSec}s` });
    }

    if (node.startedAt) {
        const elapsed = node.completedAt
            ? ((node.completedAt - node.startedAt) / 1000).toFixed(1) + 's'
            : ((Date.now() - node.startedAt) / 1000).toFixed(1) + 's (进行中)';
        rows.push({ label: '实际耗时', value: elapsed });
    }

    if (node.failureReason) {
        rows.push({ label: '失败原因', value: <span style={{ color: '#ef5350' }}>{node.failureReason}</span> });
    }

    if (node.gateDescription && !isEditing) {
        rows.push({ label: '审批说明', value: node.gateDescription });
    }

    const showHumanActions = node.type === 'humanGate' && node.status === 'running';

    return (
        <div className="bt-detail-panel">
            <h3>{node.name}</h3>

            {rows.map((r, i) => (
                <div key={i} className="bt-detail-row">
                    <span className="bt-detail-label">{r.label}</span>
                    <span className="bt-detail-value">{r.value}</span>
                </div>
            ))}

            {/* ── HMTA Directive Card (takes priority over legacy approve/reject) ── */}
            {showHumanActions && activeDirective && onHumanResponse && (
                <div style={{ marginTop: 10, borderTop: '1px solid #444', paddingTop: 8 } as any}>
                    <OperatorDirectiveCard
                        directive={activeDirective}
                        compact={false}
                        patrolPointCount={patrolPointCount}
                        onResponse={onHumanResponse}
                        onSubmitPatrolPoints={onSubmitPatrolPoints}
                    />
                </div>
            )}

            {/* Legacy simple approve/reject when no rich directive is available */}
            {showHumanActions && !activeDirective && (
                <div className="bt-detail-actions">
                    <button className="approve" onClick={() => onHumanDecision('approve')}>✓ 批准</button>
                    <button className="reject" onClick={() => onHumanDecision('reject')}>✖ 拒绝</button>
                </div>
            )}

            {isEditing && onNodeChange && (
                <div style={{ marginTop: 10, borderTop: '1px solid #444', paddingTop: 8 }}>
                    <EditField label="节点名称">
                        <input value={node.name} onChange={e => emit({ name: e.target.value })} style={inputStyle} />
                    </EditField>

                    {node.description !== undefined && (
                        <EditField label="描述">
                            <input value={node.description || ''} onChange={e => emit({ description: e.target.value })} style={inputStyle} />
                        </EditField>
                    )}

                    {/* Condition 节点编辑 */}
                    {node.type === 'condition' && (
                        <>
                            <EditField label="条件表达式">
                                <input
                                    value={node.condition?.expression || ''}
                                    placeholder='例: Dog-A.state != STUCK && Dog-A.online == true'
                                    onChange={e => emit({
                                        condition: { ...node.condition, type: 'expression', expression: e.target.value } as BTCondition,
                                    })}
                                    style={inputStyle}
                                />
                            </EditField>
                            <EditField label="中断模式 (abortMode)">
                                <select
                                    value={node.abortMode || 'none'}
                                    onChange={e => emit({ abortMode: e.target.value as any })}
                                    style={selectStyle}
                                >
                                    <option value="none">none — 不中断</option>
                                    <option value="self">self — 条件失败时中断自身子树</option>
                                    <option value="lower">lower — 条件成真时中断低优先级兄弟</option>
                                    <option value="both">both — 两者兼具</option>
                                </select>
                            </EditField>
                            <EditField label="监听键 (observeKeys, 逗号分隔)">
                                <input
                                    value={(node.observeKeys || []).join(', ')}
                                    placeholder='例: Dog-A.state, Dog-A.online'
                                    onChange={e => emit({
                                        observeKeys: e.target.value.split(',').map(s => s.trim()).filter(Boolean),
                                    })}
                                    style={inputStyle}
                                />
                            </EditField>
                        </>
                    )}

                    {/* Action 节点编辑 */}
                    {node.type === 'action' && (
                        <>
                            <EditField label="执行者类型">
                                <select
                                    value={node.executorType || 'machine'}
                                    onChange={e => emit({ executorType: e.target.value as any })}
                                    style={selectStyle}
                                >
                                    <option value="machine">机器</option>
                                    <option value="human">人</option>
                                </select>
                            </EditField>
                            <EditField label="执行者 ID">
                                <input
                                    value={node.executorId || ''}
                                    onChange={e => emit({ executorId: e.target.value })}
                                    style={inputStyle}
                                />
                            </EditField>
                            <EditField label="动作">
                                <input
                                    value={node.action || ''}
                                    onChange={e => emit({ action: e.target.value })}
                                    style={inputStyle}
                                />
                            </EditField>
                            <EditField label="参数 (JSON)">
                                <textarea
                                    value={node.params ? JSON.stringify(node.params, null, 2) : '{}'}
                                    onChange={e => {
                                        try { emit({ params: JSON.parse(e.target.value) }); } catch { /* ignore parse errors while typing */ }
                                    }}
                                    rows={4}
                                    style={{ ...inputStyle, fontFamily: 'monospace', resize: 'vertical' } as any}
                                />
                            </EditField>
                            <EditField label="预估耗时 (秒)">
                                <input
                                    type="number"
                                    value={node.estimatedDurationSec || 0}
                                    onChange={e => emit({ estimatedDurationSec: Number(e.target.value) || 0 })}
                                    style={inputStyle}
                                />
                            </EditField>
                        </>
                    )}

                    {/* HumanGate 节点编辑 */}
                    {node.type === 'humanGate' && (
                        <>
                            <EditField label="审批说明">
                                <input
                                    value={node.gateDescription || ''}
                                    onChange={e => emit({ gateDescription: e.target.value })}
                                    style={inputStyle}
                                />
                            </EditField>
                            <EditField label="允许修改子树">
                                <select
                                    value={node.canModifySubtree ? 'true' : 'false'}
                                    onChange={e => emit({ canModifySubtree: e.target.value === 'true' })}
                                    style={selectStyle}
                                >
                                    <option value="true">是</option>
                                    <option value="false">否</option>
                                </select>
                            </EditField>
                        </>
                    )}

                    {/* Wait 节点编辑 */}
                    {node.type === 'wait' && (
                        <EditField label="等待时间 (秒)">
                            <input
                                type="number"
                                value={(node as any).waitDurationSec || 0}
                                onChange={e => emit({ waitDurationSec: Number(e.target.value) || 0 } as any)}
                                style={inputStyle}
                            />
                        </EditField>
                    )}

                    {/* Decorator config */}
                    {(node.type === 'repeat' || node.type === 'timeout') && (
                        <>
                            {node.type === 'repeat' && (
                                <EditField label="最大重复次数">
                                    <input
                                        type="number"
                                        value={node.decoratorConfig?.maxRepeat || 1}
                                        onChange={e => emit({
                                            decoratorConfig: { ...node.decoratorConfig, maxRepeat: Number(e.target.value) || 1 },
                                        })}
                                        style={inputStyle}
                                    />
                                </EditField>
                            )}
                            {node.type === 'timeout' && (
                                <EditField label="超时 (毫秒)">
                                    <input
                                        type="number"
                                        value={node.decoratorConfig?.timeoutMs || 30000}
                                        onChange={e => emit({
                                            decoratorConfig: { ...node.decoratorConfig, timeoutMs: Number(e.target.value) || 30000 },
                                        })}
                                        style={inputStyle}
                                    />
                                </EditField>
                            )}
                        </>
                    )}
                </div>
            )}
        </div>
    );
}
