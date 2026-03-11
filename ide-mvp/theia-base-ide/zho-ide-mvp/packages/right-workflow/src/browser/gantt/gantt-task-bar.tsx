import * as React from 'react';
import type { GanttTask } from './gantt-schema';
import { TRIGGER_TYPE_META } from './gantt-schema';
import { triggerLabel } from './gantt-utils';

export interface GanttTaskBarProps {
    task: GanttTask;
    totalDurationSec: number;
    selected: boolean;
    onClick: (taskId: string) => void;
}

export function GanttTaskBar({ task, totalDurationSec, selected, onClick }: GanttTaskBarProps): React.ReactElement {
    const leftPct = totalDurationSec > 0 ? (task.estimatedStartSec / totalDurationSec) * 100 : 0;
    const widthPct = totalDurationSec > 0 ? (task.estimatedDurationSec / totalDurationSec) * 100 : 10;

    const triggerMeta = TRIGGER_TYPE_META[task.trigger?.type] || TRIGGER_TYPE_META.immediate;
    const isHumanTriggered = task.executorType === 'human' && task.status === 'triggered';

    return (
        <div
            className={`gantt-task-bar${selected ? ' selected' : ''}${isHumanTriggered ? ' human-triggered' : ''}`}
            data-executor={task.executorType}
            data-status={task.status}
            style={{
                left: `${leftPct}%`,
                width: `${Math.max(widthPct, 2)}%`,
            }}
            onClick={() => onClick(task.id)}
            title={`${task.name}\n${triggerLabel(task)}`}
        >
            <div className='task-progress' style={{ width: `${(task.progress || 0) * 100}%` }} />
            <span className={`trigger-icon codicon ${triggerMeta.icon}`} />
            <span className='task-label'>{task.name}</span>
        </div>
    );
}
