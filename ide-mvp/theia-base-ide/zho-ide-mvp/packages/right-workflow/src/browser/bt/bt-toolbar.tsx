/**
 * bt-toolbar.tsx — 行为树工具栏
 */

import * as React from 'react';
import type { BehaviorTree } from './bt-schema';
import { STATUS_META } from './bt-schema';
import './bt-style.css';

export interface BTToolbarProps {
    tree: BehaviorTree;
    isEditing: boolean;
    onToggleEdit: () => void;
    onApprove: () => void;
    onReplan: () => void;
}

export function BTToolbar({ tree, isEditing, onToggleEdit, onApprove, onReplan }: BTToolbarProps): React.ReactElement {
    const nodeCount = Object.keys(tree.nodes).length;
    const statusLabel = tree.status === 'draft' ? '草稿' :
                        tree.status === 'approved' ? '已批准' :
                        tree.status === 'running' ? '运行中' :
                        tree.status === 'completed' ? '已完成' :
                        tree.status === 'failed' ? '失败' : tree.status;
    const statusColor = tree.status === 'draft' ? '#9e9e9e' :
                        tree.status === 'approved' ? '#42a5f5' :
                        tree.status === 'running' ? '#66bb6a' :
                        tree.status === 'completed' ? '#4caf50' :
                        tree.status === 'failed' ? '#ef5350' : '#9e9e9e';

    return (
        <div className="bt-toolbar">
            <span style={{ fontWeight: 600, fontSize: 13 }}>{tree.name || '行为树'}</span>
            <span className="bt-status-tag" style={{ background: statusColor + '22', color: statusColor, border: `1px solid ${statusColor}` }}>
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
                <button className="danger" onClick={onReplan}>
                    ⏹ 停止 & 重规划
                </button>
            )}

            {(tree.status === 'completed' || tree.status === 'failed') && (
                <button onClick={onReplan}>
                    ↻ AI 优化重规划
                </button>
            )}
        </div>
    );
}
