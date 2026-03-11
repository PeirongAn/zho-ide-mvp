import * as React from 'react';
import type { GanttPlan, GanttTask, GanttLane, TriggerCondition, TriggerType, ExecutorType } from './gantt-schema';
import { genGanttTaskId, TRIGGER_TYPE_META, EXECUTOR_TYPE_META } from './gantt-schema';
import { getAllTasks } from './gantt-utils';

export interface GanttEditorProps {
    plan: GanttPlan;
    onPlanChange: (plan: GanttPlan) => void;
}

interface EditingTask {
    taskId: string;
    laneIdx: number;
    taskIdx: number;
}

export function GanttEditor({ plan, onPlanChange }: GanttEditorProps): React.ReactElement {
    const [editingTask, setEditingTask] = React.useState<EditingTask | null>(null);
    const [showAddTask, setShowAddTask] = React.useState(false);
    const [addLaneIdx, setAddLaneIdx] = React.useState(0);

    const currentTask = React.useMemo(() => {
        if (!editingTask) return null;
        return plan.lanes[editingTask.laneIdx]?.tasks[editingTask.taskIdx] ?? null;
    }, [editingTask, plan]);

    const handleTaskFieldChange = (field: keyof GanttTask, value: any) => {
        if (!editingTask) return;
        const updated = structuredClone(plan);
        const task = updated.lanes[editingTask.laneIdx].tasks[editingTask.taskIdx];
        (task as any)[field] = value;
        updated.updatedAt = Date.now();
        onPlanChange(updated);
    };

    const handleTriggerChange = (field: keyof TriggerCondition, value: any) => {
        if (!editingTask) return;
        const updated = structuredClone(plan);
        const task = updated.lanes[editingTask.laneIdx].tasks[editingTask.taskIdx];
        (task.trigger as any)[field] = value;
        updated.updatedAt = Date.now();
        onPlanChange(updated);
    };

    const handleDeleteTask = () => {
        if (!editingTask) return;
        const updated = structuredClone(plan);
        updated.lanes[editingTask.laneIdx].tasks.splice(editingTask.taskIdx, 1);
        updated.updatedAt = Date.now();
        setEditingTask(null);
        onPlanChange(updated);
    };

    const handleAddTask = (laneIdx: number, action: string, name: string) => {
        const updated = structuredClone(plan);
        const lane = updated.lanes[laneIdx];
        const lastTask = lane.tasks[lane.tasks.length - 1];
        const startSec = lastTask ? lastTask.estimatedStartSec + lastTask.estimatedDurationSec : 0;

        const newTask: GanttTask = {
            id: genGanttTaskId(),
            name,
            executorType: lane.executorType,
            executorId: lane.executorId,
            executorName: lane.executorName,
            action,
            params: {},
            trigger: { type: 'dependency', dependencies: lastTask ? [lastTask.id] : [] },
            canModifyPlan: lane.executorType === 'human',
            estimatedStartSec: startSec,
            estimatedDurationSec: 15,
            preconditions: [],
            postconditions: [],
            status: 'pending',
            progress: 0,
        };
        lane.tasks.push(newTask);
        updated.updatedAt = Date.now();
        setShowAddTask(false);
        onPlanChange(updated);
    };

    const allTasks = getAllTasks(plan);

    return (
        <div className='gantt-detail-panel' style={{ maxHeight: 300 }}>
            <div className='gantt-detail-header'>
                <span className='codicon codicon-edit' />
                <span>编辑模式</span>
            </div>

            {/* Task list for editing */}
            <div style={{ marginBottom: 8 }}>
                {plan.lanes.map((lane, li) => (
                    <div key={lane.executorId} style={{ marginBottom: 4 }}>
                        <div style={{ fontSize: 11, fontWeight: 600, marginBottom: 2, color: EXECUTOR_TYPE_META[lane.executorType].color }}>
                            {lane.executorName}
                            <button
                                style={{ marginLeft: 6, fontSize: 10, cursor: 'pointer', background: 'none', border: '1px solid #555', color: '#aaa', borderRadius: 2, padding: '0 4px' }}
                                onClick={() => { setAddLaneIdx(li); setShowAddTask(true); }}
                            >+ 添加</button>
                        </div>
                        {lane.tasks.map((task, ti) => (
                            <div
                                key={task.id}
                                style={{
                                    display: 'flex', alignItems: 'center', gap: 6, padding: '2px 4px',
                                    cursor: 'pointer', fontSize: 11,
                                    background: editingTask?.taskId === task.id ? 'rgba(255,255,255,0.05)' : 'transparent',
                                    borderRadius: 2,
                                }}
                                onClick={() => setEditingTask({ taskId: task.id, laneIdx: li, taskIdx: ti })}
                            >
                                <span style={{ color: '#888', width: 20, textAlign: 'right' }}>{ti + 1}.</span>
                                <span>{task.name}</span>
                                <span style={{ color: '#666', marginLeft: 'auto' }}>{task.action}</span>
                            </div>
                        ))}
                    </div>
                ))}
            </div>

            {/* Add task dialog */}
            {showAddTask && (
                <AddTaskDialog
                    laneIdx={addLaneIdx}
                    laneName={plan.lanes[addLaneIdx]?.executorName ?? ''}
                    laneType={plan.lanes[addLaneIdx]?.executorType ?? 'machine'}
                    onAdd={handleAddTask}
                    onCancel={() => setShowAddTask(false)}
                />
            )}

            {/* Edit selected task */}
            {currentTask && editingTask && (
                <div style={{ borderTop: '1px solid #333', paddingTop: 6, marginTop: 4 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 4 }}>
                        <span style={{ fontWeight: 600, fontSize: 11 }}>编辑: {currentTask.name}</span>
                        <button
                            style={{ marginLeft: 'auto', fontSize: 10, cursor: 'pointer', background: '#b71c1c', color: '#fff', border: 'none', borderRadius: 2, padding: '2px 6px' }}
                            onClick={handleDeleteTask}
                        >删除</button>
                    </div>
                    <div className='gantt-detail-grid'>
                        <span className='gantt-detail-key'>名称</span>
                        <input
                            style={{ background: '#1e1e1e', border: '1px solid #444', color: '#ccc', padding: '2px 4px', fontSize: 11, borderRadius: 2 }}
                            value={currentTask.name}
                            onChange={e => handleTaskFieldChange('name', e.target.value)}
                        />
                        <span className='gantt-detail-key'>动作</span>
                        <input
                            style={{ background: '#1e1e1e', border: '1px solid #444', color: '#ccc', padding: '2px 4px', fontSize: 11, borderRadius: 2 }}
                            value={currentTask.action}
                            onChange={e => handleTaskFieldChange('action', e.target.value)}
                        />
                        <span className='gantt-detail-key'>开始(秒)</span>
                        <input
                            type='number' min={0}
                            style={{ background: '#1e1e1e', border: '1px solid #444', color: '#ccc', padding: '2px 4px', fontSize: 11, width: 60, borderRadius: 2 }}
                            value={currentTask.estimatedStartSec}
                            onChange={e => handleTaskFieldChange('estimatedStartSec', Number(e.target.value) || 0)}
                        />
                        <span className='gantt-detail-key'>时长(秒)</span>
                        <input
                            type='number' min={1}
                            style={{ background: '#1e1e1e', border: '1px solid #444', color: '#ccc', padding: '2px 4px', fontSize: 11, width: 60, borderRadius: 2 }}
                            value={currentTask.estimatedDurationSec}
                            onChange={e => handleTaskFieldChange('estimatedDurationSec', Number(e.target.value) || 1)}
                        />
                        <span className='gantt-detail-key'>触发类型</span>
                        <select
                            style={{ background: '#1e1e1e', border: '1px solid #444', color: '#ccc', padding: '2px 4px', fontSize: 11, borderRadius: 2 }}
                            value={currentTask.trigger.type}
                            onChange={e => handleTriggerChange('type', e.target.value as TriggerType)}
                        >
                            {Object.entries(TRIGGER_TYPE_META).map(([k, v]) => (
                                <option key={k} value={k}>{v.label}</option>
                            ))}
                        </select>
                        {currentTask.trigger.type === 'event' && (
                            <>
                                <span className='gantt-detail-key'>事件名</span>
                                <input
                                    style={{ background: '#1e1e1e', border: '1px solid #444', color: '#ccc', padding: '2px 4px', fontSize: 11, borderRadius: 2 }}
                                    value={currentTask.trigger.event ?? ''}
                                    onChange={e => handleTriggerChange('event', e.target.value)}
                                />
                                <span className='gantt-detail-key'>实体ID</span>
                                <input
                                    style={{ background: '#1e1e1e', border: '1px solid #444', color: '#ccc', padding: '2px 4px', fontSize: 11, borderRadius: 2 }}
                                    value={currentTask.trigger.entityId ?? ''}
                                    onChange={e => handleTriggerChange('entityId', e.target.value)}
                                />
                            </>
                        )}
                        {currentTask.trigger.type === 'dependency' && (
                            <>
                                <span className='gantt-detail-key'>依赖任务</span>
                                <select
                                    multiple
                                    style={{ background: '#1e1e1e', border: '1px solid #444', color: '#ccc', padding: '2px 4px', fontSize: 11, minHeight: 40, borderRadius: 2 }}
                                    value={currentTask.trigger.dependencies ?? []}
                                    onChange={e => {
                                        const selected = Array.from(e.target.selectedOptions).map(o => o.value);
                                        handleTriggerChange('dependencies', selected);
                                    }}
                                >
                                    {allTasks.filter(t => t.id !== currentTask.id).map(t => (
                                        <option key={t.id} value={t.id}>{t.name} ({t.executorName})</option>
                                    ))}
                                </select>
                            </>
                        )}
                        <span className='gantt-detail-key'>可改方案</span>
                        <label style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 11 }}>
                            <input
                                type='checkbox'
                                checked={currentTask.canModifyPlan}
                                onChange={e => handleTaskFieldChange('canModifyPlan', e.target.checked)}
                            />
                            允许修改后续方案
                        </label>
                    </div>
                </div>
            )}
        </div>
    );
}

function AddTaskDialog(props: {
    laneIdx: number;
    laneName: string;
    laneType: ExecutorType;
    onAdd: (laneIdx: number, action: string, name: string) => void;
    onCancel: () => void;
}): React.ReactElement {
    const [name, setName] = React.useState('');
    const [action, setAction] = React.useState('');

    const presets = props.laneType === 'human'
        ? [{ action: 'approve_plan', name: '审批方案' }, { action: 'plan_path', name: '规划路径' }, { action: 'edit_plan', name: '编辑方案' }, { action: 'remote_control', name: '远程操控' }]
        : [{ action: 'MOVE', name: '移动到点' }, { action: 'PATROL', name: '巡逻' }, { action: 'SCAN', name: '扫描' }, { action: 'WAIT', name: '等待' }];

    return (
        <div style={{ border: '1px solid #555', borderRadius: 3, padding: 8, marginBottom: 6, background: '#252525' }}>
            <div style={{ fontSize: 11, fontWeight: 600, marginBottom: 4 }}>添加任务到 {props.laneName}</div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginBottom: 6 }}>
                {presets.map(p => (
                    <button
                        key={p.action}
                        style={{
                            fontSize: 10, cursor: 'pointer', padding: '2px 8px', borderRadius: 2,
                            border: action === p.action ? '1px solid #7c4dff' : '1px solid #555',
                            background: action === p.action ? 'rgba(124,77,255,0.15)' : 'transparent',
                            color: '#ccc',
                        }}
                        onClick={() => { setAction(p.action); setName(p.name); }}
                    >{p.name}</button>
                ))}
            </div>
            <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
                <input
                    placeholder='任务名称'
                    style={{ flex: 1, background: '#1e1e1e', border: '1px solid #444', color: '#ccc', padding: '2px 6px', fontSize: 11, borderRadius: 2 }}
                    value={name}
                    onChange={e => setName(e.target.value)}
                />
                <input
                    placeholder='动作'
                    style={{ width: 80, background: '#1e1e1e', border: '1px solid #444', color: '#ccc', padding: '2px 6px', fontSize: 11, borderRadius: 2 }}
                    value={action}
                    onChange={e => setAction(e.target.value)}
                />
                <button
                    style={{ fontSize: 10, cursor: 'pointer', background: '#4caf50', color: '#fff', border: 'none', borderRadius: 2, padding: '3px 10px' }}
                    disabled={!name || !action}
                    onClick={() => props.onAdd(props.laneIdx, action, name)}
                >添加</button>
                <button
                    style={{ fontSize: 10, cursor: 'pointer', background: '#555', color: '#ccc', border: 'none', borderRadius: 2, padding: '3px 8px' }}
                    onClick={props.onCancel}
                >取消</button>
            </div>
        </div>
    );
}
