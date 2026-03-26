/**
 * bt-toolbar.tsx — 行为树工具栏
 */

import * as React from 'react';
import type { BehaviorTree } from './bt-schema';
import './bt-style.css';

export interface BTToolbarProps {
    tree: BehaviorTree;
    isEditing: boolean;
    onToggleEdit: () => void;
    onApprove: () => void;
    onReplan: () => void;
    /** Sends bt_stop to backend, then triggers replan */
    onStop?: () => void;
    /** Proceed to next phase */
    onNextPhase?: () => void;
    /** Failure detail from HMTA execution (passed via bt_completed) */
    failureDetail?: string;
    failedNode?: string;
    failureType?: string;
    /** Phase info */
    phaseCompleted?: { phase_id: string; status: string; total_phases: number } | null;
}

export function BTToolbar({ tree, isEditing, onToggleEdit, onApprove, onReplan, onStop, onNextPhase, failureDetail, failedNode, failureType, phaseCompleted }: BTToolbarProps): React.ReactElement {
    const nodeCount = Object.keys(tree.nodes).length;

    const STATUS_LABEL: Record<string, string> = {
        draft: '草稿',
        approved: '已批准',
        running: '运行中',
        completed: '已完成',
        failed: '失败',
        stopped: '已停止',
    };
    const STATUS_COLOR: Record<string, string> = {
        draft: '#9e9e9e',
        approved: '#42a5f5',
        running: '#66bb6a',
        completed: '#4caf50',
        failed: '#ef5350',
        stopped: '#ff9800',
    };

    const statusLabel = STATUS_LABEL[tree.status] ?? tree.status;
    const statusColor = STATUS_COLOR[tree.status] ?? '#9e9e9e';

    return (
        <div className="bt-toolbar">
            <span style={{ fontWeight: 600, fontSize: 13 }}>{tree.name || '行为树'}</span>
            <span
                className="bt-status-tag"
                style={{ background: statusColor + '22', color: statusColor, border: `1px solid ${statusColor}` }}
            >
                {statusLabel}
            </span>
            <span style={{ fontSize: 11, color: '#888' }}>{nodeCount} 节点</span>

            <div style={{ flex: 1 }} />

            {tree.status === 'draft' && (
                <>
                    <button onClick={onToggleEdit}>
                        {isEditing ? '✓ 完成编辑' : '✏ 编辑'}
                    </button>
                    <button className="primary" onClick={onApprove}>
                        ✓ 批准执行
                    </button>
                    <button onClick={onReplan}>
                        ↻ 重新规划
                    </button>
                </>
            )}

            {tree.status === 'running' && (
                <>
                    {/* Stop-only: sends bt_stop to HMTA, does NOT auto-replan */}
                    <button
                        className="danger"
                        onClick={onStop ?? onReplan}
                        title="停止 HMTA 执行引擎，保留当前行为树"
                    >
                        ⏹ 停止执行
                    </button>
                    {/* Replan: stops then triggers a new plan */}
                    <button
                        onClick={onReplan}
                        title="停止执行并重新规划"
                    >
                        ↻ 重新规划
                    </button>
                </>
            )}

            {(tree.status === 'completed' || tree.status === 'stopped') && (
                <>
                    <span style={{ fontSize: 11, color: statusColor, marginRight: 6 }}>
                        {tree.status === 'stopped' ? '已手动停止' : '阶段完成'}
                    </span>
                    {onNextPhase && phaseCompleted && phaseCompleted.total_phases > 1 && (
                        <button className="primary" onClick={onNextPhase}>
                            ▶ 下一阶段
                        </button>
                    )}
                    <button onClick={onReplan}>
                        ↻ 重新规划
                    </button>
                </>
            )}

            {tree.status === 'failed' && (
                <>
                    <span style={{ fontSize: 11, color: '#ef5350', marginRight: 6 }} title={failureDetail || ''}>
                        执行失败{failedNode ? ` [${failedNode}]` : ''}
                        {failureDetail ? `: ${failureDetail.substring(0, 60)}${failureDetail.length > 60 ? '…' : ''}` : ''}
                    </span>
                    {onNextPhase && phaseCompleted && phaseCompleted.total_phases > 1 && (
                        <button onClick={onNextPhase} title="跳过失败阶段，继续下一个">
                            ▶ 跳过，下一阶段
                        </button>
                    )}
                    <button onClick={onReplan}>
                        ↻ 重新规划
                    </button>
                </>
            )}
        </div>
    );
}
