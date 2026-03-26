/**
 * ProficiencyProposalCard — 人工确认能力熟练度调整建议
 *
 * 任务执行完成后，由反馈管道计算出每个实体各能力的熟练度建议值。
 * 操作员可以逐项审批、手动调整或拒绝，最终点击"确认应用"将结果
 * 发回后端更新 CapabilityRegistry。
 */

import * as React from 'react';

export interface ProficiencyProposal {
    entity_id: string;
    entity_name: string;
    capability_id: string;
    capability_name: string;
    is_human?: boolean;
    current_proficiency: number;
    proposed_proficiency: number;
    delta: number;
    reason: string;
    effective_alpha?: number;
    metrics: {
        // Robot metrics
        success_rate: number;
        duration_eff: number;
        intervention_rate: number;
        total_tasks?: number;
        evaluated_tasks?: number;
        cancelled_tasks?: number;
        confidence?: number;
        // Human-specific metrics
        response_rate?: number;
        effectiveness?: number;
        speed_eff?: number;
        total_escalations?: number;
        timeouts?: number;
        responses?: number;
        effective_responses?: number;
        ineffective_responses?: number;
    };
}

export interface ConfirmedProposal {
    entity_id: string;
    capability_id: string;
    confirmed_proficiency: number;
    accepted: boolean;
}

export interface ProficiencyProposalCardProps {
    taskId: string;
    proposals: ProficiencyProposal[];
    onConfirm: (taskId: string, confirmations: ConfirmedProposal[]) => void;
    onDismiss: () => void;
}

function profColor(v: number): string {
    if (v >= 0.8) return '#00B05D';
    if (v >= 0.5) return '#ffb74d';
    return '#ef5350';
}

function deltaLabel(delta: number): React.ReactElement {
    if (Math.abs(delta) < 0.005) {
        return <span style={{ color: '#888', fontSize: 11 } as any}>持平</span>;
    }
    const sign = delta > 0 ? '+' : '';
    const color = delta > 0 ? '#00B05D' : '#ef5350';
    return (
        <span style={{ color, fontSize: 11, fontWeight: 600 } as any}>
            {sign}{(delta * 100).toFixed(0)}%
        </span>
    );
}

function ProfBar({ value, proposed }: { value: number; proposed?: number }): React.ReactElement {
    return (
        <div style={{ position: 'relative', height: 6, background: '#2a2a3a', borderRadius: 3, overflow: 'hidden', flex: 1 } as any}>
            <div style={{
                width: `${value * 100}%`, height: '100%',
                background: profColor(value), borderRadius: 3, opacity: proposed !== undefined ? 0.4 : 1,
            } as any} />
            {proposed !== undefined && (
                <div style={{
                    position: 'absolute', top: 0, left: 0,
                    width: `${proposed * 100}%`, height: '100%',
                    background: profColor(proposed), borderRadius: 3,
                    border: '1px solid rgba(255,255,255,0.3)',
                } as any} />
            )}
        </div>
    );
}

interface RowState {
    accepted: boolean;
    value: number;
    showSlider: boolean;
}

export const ProficiencyProposalCard: React.FC<ProficiencyProposalCardProps> = ({
    taskId, proposals, onConfirm, onDismiss,
}) => {
    const [rows, setRows] = React.useState<Record<string, RowState>>(() => {
        const init: Record<string, RowState> = {};
        for (const p of proposals) {
            const key = `${p.entity_id}::${p.capability_id}`;
            init[key] = { accepted: true, value: p.proposed_proficiency, showSlider: false };
        }
        return init;
    });

    const setRow = (key: string, patch: Partial<RowState>) => {
        setRows(prev => ({ ...prev, [key]: { ...prev[key], ...patch } }));
    };

    const handleApplyAll = () => {
        const confirmations: ConfirmedProposal[] = proposals.map(p => {
            const key = `${p.entity_id}::${p.capability_id}`;
            const row = rows[key];
            return {
                entity_id: p.entity_id,
                capability_id: p.capability_id,
                confirmed_proficiency: row.accepted ? row.value : p.current_proficiency,
                accepted: row.accepted,
            };
        });
        onConfirm(taskId, confirmations);
    };

    // Group by entity
    const byEntity = new Map<string, { name: string; isHuman: boolean; items: ProficiencyProposal[] }>();
    for (const p of proposals) {
        if (!byEntity.has(p.entity_id)) {
            byEntity.set(p.entity_id, { name: p.entity_name, isHuman: !!p.is_human, items: [] });
        }
        byEntity.get(p.entity_id)!.items.push(p);
    }

    const acceptedCount = Object.values(rows).filter(r => r.accepted).length;

    return (
        <div style={{
            border: '1px solid #ffa726', borderRadius: 8, background: '#1a1610',
            fontFamily: 'var(--theia-ui-font-family, sans-serif)', overflow: 'hidden',
        } as any}>
            {/* Header */}
            <div style={{
                background: 'rgba(255,167,38,0.12)', borderBottom: '1px solid #ffa726',
                padding: '8px 12px', display: 'flex', alignItems: 'center', gap: 8,
            } as any}>
                <span className="codicon codicon-lightbulb" style={{ color: '#ffa726', fontSize: 14 } as any} />
                <span style={{ flex: 1, fontSize: 13, fontWeight: 600, color: '#ffa726' } as any}>
                    能力熟练度建议
                </span>
                <span style={{ fontSize: 11, color: '#888' } as any}>
                    {acceptedCount}/{proposals.length} 项已接受
                </span>
                <button
                    onClick={onDismiss}
                    style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#666', fontSize: 16, lineHeight: 1, padding: '0 2px' } as any}
                    title="关闭"
                >×</button>
            </div>

            {/* Body */}
            <div style={{ padding: '10px 12px', maxHeight: 340, overflowY: 'auto' } as any}>
                {Array.from(byEntity.entries()).map(([entityId, { name, isHuman, items }]) => (
                    <div key={entityId} style={{ marginBottom: 12 } as any}>
                        <div style={{ fontSize: 11, color: isHuman ? '#64b5f6' : '#888', marginBottom: 6, display: 'flex', alignItems: 'center', gap: 5 } as any}>
                            <span className={`codicon codicon-${isHuman ? 'person' : 'robot'}`} style={{ fontSize: 11 } as any} />
                            <span style={{ textTransform: 'uppercase', letterSpacing: '0.05em' } as any}>{name}</span>
                        </div>
                        {items.map(p => {
                            const key = `${p.entity_id}::${p.capability_id}`;
                            const row = rows[key];
                            return (
                                <div key={key} style={{
                                    border: `1px solid ${row.accepted ? (p.is_human ? '#1a3a5a' : '#333') : '#444'}`,
                                    borderRadius: 6, marginBottom: 6, padding: '8px 10px',
                                    background: row.accepted ? (p.is_human ? '#0e1a2a' : '#12121e') : '#1a1a1a',
                                    opacity: row.accepted ? 1 : 0.6,
                                } as any}>
                                    {/* Capability name row */}
                                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 5 } as any}>
                                        <span style={{ fontSize: 12, color: row.accepted ? '#e0e0e0' : '#888', flex: 1 } as any}>
                                            {p.capability_name}
                                            {p.is_human && (
                                                <span style={{
                                                    marginLeft: 6, fontSize: 9, padding: '1px 5px',
                                                    borderRadius: 3, background: '#1565c0', color: '#90caf9',
                                                    verticalAlign: 'middle',
                                                } as any}>操作员</span>
                                            )}
                                        </span>
                                        {deltaLabel(p.delta)}
                                        {/* Approve/Reject toggle */}
                                        <button
                                            onClick={() => setRow(key, { accepted: !row.accepted })}
                                            style={{
                                                fontSize: 10, padding: '2px 6px', borderRadius: 3, cursor: 'pointer', border: 'none',
                                                background: row.accepted ? '#1a7f37' : '#444',
                                                color: row.accepted ? '#fff' : '#aaa',
                                            } as any}
                                        >{row.accepted ? '已接受' : '已拒绝'}</button>
                                        {/* Adjust toggle */}
                                        {row.accepted && (
                                            <button
                                                onClick={() => setRow(key, { showSlider: !row.showSlider })}
                                                style={{
                                                    fontSize: 10, padding: '2px 6px', borderRadius: 3, cursor: 'pointer',
                                                    border: '1px solid #555', background: 'none', color: '#888',
                                                } as any}
                                            >调整</button>
                                        )}
                                    </div>

                                    {/* Proficiency bars */}
                                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 } as any}>
                                        <span style={{ fontSize: 10, color: '#666', minWidth: 30 } as any}>
                                            {(p.current_proficiency * 100).toFixed(0)}%
                                        </span>
                                        <ProfBar value={p.current_proficiency} proposed={row.accepted ? row.value : undefined} />
                                        <span style={{ fontSize: 10, color: profColor(row.value), minWidth: 30, textAlign: 'right' } as any}>
                                            {row.accepted ? `→ ${(row.value * 100).toFixed(0)}%` : '不变'}
                                        </span>
                                    </div>

                                    {/* Slider (when adjusting) */}
                                    {row.accepted && row.showSlider && (
                                        <div style={{ marginTop: 6, display: 'flex', alignItems: 'center', gap: 8 } as any}>
                                            <span style={{ fontSize: 10, color: '#666' } as any}>手动设值</span>
                                            <input
                                                type="range" min={0} max={100} step={1}
                                                value={Math.round(row.value * 100)}
                                                onChange={e => setRow(key, { value: parseInt(e.target.value) / 100 })}
                                                style={{ flex: 1 } as any}
                                            />
                                            <span style={{ fontSize: 11, color: profColor(row.value), minWidth: 32, textAlign: 'right' } as any}>
                                                {(row.value * 100).toFixed(0)}%
                                            </span>
                                        </div>
                                    )}

                                    {/* Reason text */}
                                    <div style={{ fontSize: 10, color: '#666', marginTop: 4, lineHeight: 1.4 } as any}>
                                        {p.reason}
                                    </div>

                                    {/* Mini metrics */}
                                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, marginTop: 4, fontSize: 10, color: '#555' } as any}>
                                        {p.is_human ? (
                                            <>
                                                <span>响应率 <span style={{ color: '#aaa' } as any}>{((p.metrics.response_rate ?? 0) * 100).toFixed(0)}%</span></span>
                                                <span>有效率 <span style={{ color: '#aaa' } as any}>{((p.metrics.effectiveness ?? 0) * 100).toFixed(0)}%</span></span>
                                                <span>响应速度 <span style={{ color: '#aaa' } as any}>{((p.metrics.speed_eff ?? 1) * 100).toFixed(0)}%</span></span>
                                                {(p.metrics.timeouts ?? 0) > 0 && (
                                                    <span style={{ color: '#ef5350' } as any} title="超时次数">
                                                        ⏱ 超时 {p.metrics.timeouts} 次
                                                    </span>
                                                )}
                                                {(p.metrics.ineffective_responses ?? 0) > 0 && (
                                                    <span style={{ color: '#ffb74d' } as any} title="操作员响应后机器仍失败次数">
                                                        ⚠ 无效介入 {p.metrics.ineffective_responses} 次
                                                    </span>
                                                )}
                                            </>
                                        ) : (
                                            <>
                                                <span>成功率 <span style={{ color: '#aaa' } as any}>{(p.metrics.success_rate * 100).toFixed(0)}%</span></span>
                                                <span>用时效率 <span style={{ color: '#aaa' } as any}>{(p.metrics.duration_eff * 100).toFixed(0)}%</span></span>
                                                <span>介入率 <span style={{ color: '#aaa' } as any}>{(p.metrics.intervention_rate * 100).toFixed(0)}%</span></span>
                                                {(p.metrics.cancelled_tasks ?? 0) > 0 && (
                                                    <span title={`${p.metrics.cancelled_tasks} 个任务因任务结束取消，已从计算中排除`}>
                                                        <span style={{ color: '#666' } as any}>样本</span>{' '}
                                                        <span style={{ color: '#888' } as any}>{p.metrics.evaluated_tasks}/{p.metrics.total_tasks}</span>
                                                        {(p.metrics.confidence ?? 1) < 0.8 && (
                                                            <span style={{ color: '#ffa726', marginLeft: 2 } as any} title="样本置信度较低">⚠</span>
                                                        )}
                                                    </span>
                                                )}
                                            </>
                                        )}
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                ))}
            </div>

            {/* Footer */}
            <div style={{
                borderTop: '1px solid #2a2a3a', padding: '8px 12px',
                display: 'flex', gap: 8, justifyContent: 'flex-end', background: '#0e0e18',
            } as any}>
                <button
                    onClick={onDismiss}
                    style={{
                        padding: '5px 14px', borderRadius: 4, border: '1px solid #444',
                        background: 'none', color: '#aaa', cursor: 'pointer', fontSize: 12,
                    } as any}
                >忽略</button>
                <button
                    onClick={handleApplyAll}
                    disabled={proposals.length === 0}
                    style={{
                        padding: '5px 14px', borderRadius: 4, border: 'none',
                        background: '#ffa726', color: '#1a1610', cursor: 'pointer',
                        fontSize: 12, fontWeight: 600,
                    } as any}
                >确认应用 ({acceptedCount})</button>
            </div>
        </div>
    );
};
