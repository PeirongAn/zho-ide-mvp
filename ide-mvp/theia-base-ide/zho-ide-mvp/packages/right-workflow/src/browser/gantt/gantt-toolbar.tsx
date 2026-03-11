import * as React from 'react';
import type { GanttPlanStatus } from './gantt-schema';

export interface GanttToolbarProps {
    objective: string;
    onObjectiveChange: (v: string) => void;
    onGenerate: () => void;
    onApprove: () => void;
    onReplan: () => void;
    onToggleEdit: () => void;
    planStatus?: GanttPlanStatus;
    editing: boolean;
    generating: boolean;
}

export function GanttToolbar(props: GanttToolbarProps): React.ReactElement {
    const {
        objective, onObjectiveChange, onGenerate, onApprove, onReplan,
        onToggleEdit, planStatus, editing, generating,
    } = props;

    return (
        <div className='gantt-toolbar'>
            <input
                className='gantt-toolbar-objective'
                placeholder='输入任务目标，如: 2只狗巡逻 A/B 区域'
                value={objective}
                onChange={e => onObjectiveChange(e.target.value)}
            />
            <button
                className='gantt-toolbar-btn gantt-btn-generate'
                onClick={onGenerate}
                disabled={generating || !objective.trim()}
                title='AI 生成方案'
            >
                <span className='codicon codicon-sparkle' />
                <span>{generating ? '生成中...' : '生成方案'}</span>
            </button>
            {planStatus === 'draft' && (
                <button className='gantt-toolbar-btn gantt-btn-approve' onClick={onApprove} title='审批通过并激活'>
                    <span className='codicon codicon-check' />
                    <span>审批</span>
                </button>
            )}
            {(planStatus === 'executing' || planStatus === 'approved') && (
                <button className='gantt-toolbar-btn gantt-btn-replan' onClick={onReplan} title='重新规划'>
                    <span className='codicon codicon-refresh' />
                    <span>重规划</span>
                </button>
            )}
            <button
                className={`gantt-toolbar-btn gantt-btn-edit${editing ? ' active' : ''}`}
                onClick={onToggleEdit}
                title={editing ? '退出编辑' : '编辑模式'}
            >
                <span className={`codicon ${editing ? 'codicon-check' : 'codicon-edit'}`} />
            </button>
        </div>
    );
}
