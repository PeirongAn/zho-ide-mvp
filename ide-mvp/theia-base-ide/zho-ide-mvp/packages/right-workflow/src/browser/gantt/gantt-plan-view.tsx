import * as React from 'react';
import type { GanttPlan, GanttTask, GanttPlanStatus } from './gantt-schema';
import { TASK_STATUS_META, TRIGGER_TYPE_META, EXECUTOR_TYPE_META } from './gantt-schema';
import { triggerLabel } from './gantt-utils';
import { GanttToolbar } from './gantt-toolbar';
import { GanttTaskBar } from './gantt-task-bar';
import { GanttTriggerOverlay } from './gantt-trigger-overlay';

export interface GanttPlanViewProps {
    plan?: GanttPlan;
    onRequestGenerate: (objective: string) => void;
    onApprovePlan: (planId: string) => void;
    onReplan: (planId: string) => void;
    onTaskClick?: (task: GanttTask) => void;
    onTaskDecision?: (planId: string, taskId: string, decision: 'APPROVE' | 'REJECT') => void;
    onPlanEdited?: (plan: GanttPlan) => void;
    onEditingChanged?: (editing: boolean) => void;
    generating?: boolean;
    pendingHumanTaskId?: string;
}

export function GanttPlanView(props: GanttPlanViewProps): React.ReactElement {
    const { plan, onRequestGenerate, onApprovePlan, onReplan, onTaskClick, onTaskDecision, onPlanEdited, onEditingChanged, generating, pendingHumanTaskId } = props;

    const [objective, setObjective] = React.useState('');
    const [editing, setEditing] = React.useState(false);
    const [selectedTaskId, setSelectedTaskId] = React.useState<string | null>(null);

    React.useEffect(() => {
        if (pendingHumanTaskId) {
            setSelectedTaskId(pendingHumanTaskId);
        }
    }, [pendingHumanTaskId]);

    const handleGenerate = React.useCallback(() => {
        if (objective.trim()) {
            onRequestGenerate(objective.trim());
        }
    }, [objective, onRequestGenerate]);

    const handleApprove = React.useCallback(() => {
        if (plan) onApprovePlan(plan.id);
    }, [plan, onApprovePlan]);

    const handleReplan = React.useCallback(() => {
        if (plan) onReplan(plan.id);
    }, [plan, onReplan]);

    const handleTaskClick = React.useCallback((taskId: string) => {
        setSelectedTaskId(prev => prev === taskId ? null : taskId);
        if (plan && onTaskClick) {
            for (const lane of plan.lanes) {
                const t = lane.tasks.find(t => t.id === taskId);
                if (t) { onTaskClick(t); break; }
            }
        }
    }, [plan, onTaskClick]);

    const totalDuration = React.useMemo(() => {
        if (!plan || !Array.isArray(plan.lanes)) return 0;
        let max = 0;
        for (const lane of plan.lanes) {
            for (const t of (lane.tasks || [])) {
                const end = (t.estimatedStartSec || 0) + (t.estimatedDurationSec || 0);
                if (end > max) max = end;
            }
        }
        return max || 60;
    }, [plan]);

    const selectedTask = React.useMemo(() => {
        if (!plan || !selectedTaskId || !Array.isArray(plan.lanes)) return null;
        for (const lane of plan.lanes) {
            const t = (lane.tasks || []).find(t => t.id === selectedTaskId);
            if (t) return t;
        }
        return null;
    }, [plan, selectedTaskId]);

    const timeMarkers = React.useMemo(() => {
        const markers: number[] = [];
        const step = totalDuration <= 60 ? 10 : totalDuration <= 300 ? 30 : 60;
        for (let t = 0; t <= totalDuration; t += step) {
            markers.push(t);
        }
        return markers;
    }, [totalDuration]);

    return (
        <div className='gantt-plan-root'>
            <GanttToolbar
                objective={objective}
                onObjectiveChange={setObjective}
                onGenerate={handleGenerate}
                onApprove={handleApprove}
                onReplan={handleReplan}
                onToggleEdit={() => {
                    setEditing(e => {
                        const next = !e;
                        onEditingChanged?.(next);
                        return next;
                    });
                }}
                planStatus={plan?.status}
                editing={editing}
                generating={generating || false}
            />

            <div className='gantt-chart-area'>
                {!plan ? (
                    <div className='gantt-empty'>
                        <span className='gantt-empty-icon codicon codicon-graph' />
                        <span className='gantt-empty-text'>暂无任务方案</span>
                        <span className='gantt-empty-hint'>输入任务目标并点击「生成方案」让 AI 推理分配</span>
                    </div>
                ) : !Array.isArray(plan.lanes) || plan.lanes.length === 0 ? (
                    <div className='gantt-empty'>
                        <span className='gantt-empty-icon codicon codicon-warning' />
                        <span className='gantt-empty-text'>方案数据无效</span>
                        <span className='gantt-empty-hint'>AI 返回的数据格式不正确，请重新生成</span>
                    </div>
                ) : (
                    <div className='gantt-custom'>
                        {/* Time axis */}
                        <div style={{ position: 'relative', height: 20, marginBottom: 2, borderBottom: '1px solid #333', fontSize: 10, color: '#888' }}>
                            {timeMarkers.map(t => (
                                <span key={t} style={{ position: 'absolute', left: `${(t / totalDuration) * 100}%`, transform: 'translateX(-50%)' }}>
                                    {t}s
                                </span>
                            ))}
                        </div>

                        {/* Lanes */}
                        <div style={{ position: 'relative' }}>
                            {plan.lanes.map(lane => (
                                <div key={lane.executorId} className='gantt-lane'>
                                    <div className='gantt-lane-header' data-type={lane.executorType}>
                                        <span className={`codicon ${EXECUTOR_TYPE_META[lane.executorType].icon}`} />
                                        <span>{lane.executorName}</span>
                                        <span className='lane-type-badge'>
                                            {EXECUTOR_TYPE_META[lane.executorType].label}
                                        </span>
                                    </div>
                                    <div className='gantt-timeline'>
                                        {lane.tasks.map(task => (
                                            <GanttTaskBar
                                                key={task.id}
                                                task={task}
                                                totalDurationSec={totalDuration}
                                                selected={selectedTaskId === task.id}
                                                onClick={handleTaskClick}
                                            />
                                        ))}
                                    </div>
                                </div>
                            ))}
                            <GanttTriggerOverlay plan={plan} totalDurationSec={totalDuration} />
                        </div>
                    </div>
                )}
            </div>

            {/* Selected task detail */}
            {selectedTask && (
                <div className='gantt-detail-panel'>
                    <div className='gantt-detail-header'>
                        <span className={`codicon ${EXECUTOR_TYPE_META[selectedTask.executorType].icon}`}
                              style={{ color: EXECUTOR_TYPE_META[selectedTask.executorType].color }} />
                        <span>{selectedTask.name}</span>
                        <span style={{
                            padding: '1px 6px', borderRadius: 3, fontSize: 10,
                            background: TASK_STATUS_META[selectedTask.status].color, color: '#fff',
                        }}>
                            {TASK_STATUS_META[selectedTask.status].label}
                        </span>
                    </div>
                    <div className='gantt-detail-grid'>
                        <span className='gantt-detail-key'>执行者</span>
                        <span className='gantt-detail-value'>{selectedTask.executorName} ({selectedTask.executorId})</span>
                        <span className='gantt-detail-key'>动作</span>
                        <span className='gantt-detail-value'>{selectedTask.action}</span>
                        <span className='gantt-detail-key'>触发条件</span>
                        <span className='gantt-detail-value'>
                            <span className={`codicon ${TRIGGER_TYPE_META[selectedTask.trigger.type].icon}`} style={{ marginRight: 4 }} />
                            {triggerLabel(selectedTask)}
                        </span>
                        <span className='gantt-detail-key'>预计时间</span>
                        <span className='gantt-detail-value'>
                            {selectedTask.estimatedStartSec}s ~ {selectedTask.estimatedStartSec + selectedTask.estimatedDurationSec}s
                            （时长 {selectedTask.estimatedDurationSec}s）
                        </span>
                        <span className='gantt-detail-key'>进度</span>
                        <span className='gantt-detail-value'>{Math.round((selectedTask.progress || 0) * 100)}%</span>
                        {selectedTask.canModifyPlan && (
                            <>
                                <span className='gantt-detail-key'>权限</span>
                                <span className='gantt-detail-value' style={{ color: '#ff9800' }}>可修改后续方案</span>
                            </>
                        )}
                        {Object.keys(selectedTask.params || {}).length > 0 && (
                            <>
                                <span className='gantt-detail-key'>参数</span>
                                <span className='gantt-detail-value'>{JSON.stringify(selectedTask.params)}</span>
                            </>
                        )}
                        {(selectedTask.preconditions || []).length > 0 && (
                            <>
                                <span className='gantt-detail-key'>前置条件</span>
                                <span className='gantt-detail-value'>{selectedTask.preconditions.join(', ')}</span>
                            </>
                        )}
                        {(selectedTask.postconditions || []).length > 0 && (
                            <>
                                <span className='gantt-detail-key'>后置效果</span>
                                <span className='gantt-detail-value'>{selectedTask.postconditions.join(', ')}</span>
                            </>
                        )}
                    </div>
                    {selectedTask.executorType === 'human' && selectedTask.status === 'triggered' && plan && onTaskDecision && (
                        <div className='gantt-detail-actions'>
                            <button
                                className='gantt-detail-btn gantt-btn-approve-task'
                                onClick={() => onTaskDecision(plan.id, selectedTask.id, 'APPROVE')}
                            >
                                <span className='codicon codicon-check' />
                                <span>完成 / 通过</span>
                            </button>
                            <button
                                className='gantt-detail-btn gantt-btn-reject-task'
                                onClick={() => onTaskDecision(plan.id, selectedTask.id, 'REJECT')}
                            >
                                <span className='codicon codicon-close' />
                                <span>拒绝</span>
                            </button>
                        </div>
                    )}
                </div>
            )}

            {/* Status bar */}
            {plan && (
                <div className='gantt-status-bar'>
                    <span className='gantt-status-badge' data-status={plan.status}>
                        {plan.status}
                    </span>
                    <span>v{plan.version}</span>
                    <span>{plan.name}</span>
                    <span style={{ marginLeft: 'auto' }}>
                        {plan.lanes.length} 执行者 · {plan.lanes.reduce((s, l) => s + l.tasks.length, 0)} 任务
                    </span>
                </div>
            )}
        </div>
    );
}
