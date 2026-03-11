/**
 * GanttPlan ↔ gantt-task-react 数据转换工具
 */

import type { Task, ViewMode } from 'gantt-task-react';
import type { GanttPlan, GanttTask, GanttLane, ExecutorType } from './gantt-schema';

const MACHINE_COLOR = '#2196f3';
const MACHINE_PROGRESS_COLOR = '#1565c0';
const HUMAN_COLOR = '#ff9800';
const HUMAN_PROGRESS_COLOR = '#e65100';
const COMPLETED_COLOR = '#4caf50';
const FAILED_COLOR = '#f44336';
const PENDING_COLOR = '#9e9e9e';

function statusToColors(task: GanttTask): { barColor: string; barProgressColor: string } {
    if (task.status === 'completed') return { barColor: COMPLETED_COLOR, barProgressColor: COMPLETED_COLOR };
    if (task.status === 'failed') return { barColor: FAILED_COLOR, barProgressColor: FAILED_COLOR };
    if (task.status === 'pending') return { barColor: PENDING_COLOR, barProgressColor: PENDING_COLOR };
    if (task.executorType === 'human') return { barColor: HUMAN_COLOR, barProgressColor: HUMAN_PROGRESS_COLOR };
    return { barColor: MACHINE_COLOR, barProgressColor: MACHINE_PROGRESS_COLOR };
}

export function ganttPlanToTasks(plan: GanttPlan): Task[] {
    const baseTime = Date.now();
    const tasks: Task[] = [];

    for (const lane of plan.lanes) {
        const projectId = `lane_${lane.executorId}`;
        tasks.push({
            start: new Date(baseTime),
            end: new Date(baseTime + getLaneDuration(lane) * 1000),
            name: lane.executorName,
            id: projectId,
            type: 'project',
            progress: getLaneProgress(lane),
            hideChildren: false,
            styles: {
                backgroundColor: lane.executorType === 'human' ? HUMAN_COLOR : MACHINE_COLOR,
                progressColor: lane.executorType === 'human' ? HUMAN_PROGRESS_COLOR : MACHINE_PROGRESS_COLOR,
            },
        });

        for (const task of lane.tasks) {
            const start = new Date(baseTime + task.estimatedStartSec * 1000);
            const end = new Date(baseTime + (task.estimatedStartSec + task.estimatedDurationSec) * 1000);
            const colors = statusToColors(task);

            const deps = task.trigger.type === 'dependency' && task.trigger.dependencies
                ? task.trigger.dependencies
                : [];

            tasks.push({
                start,
                end,
                name: task.name,
                id: task.id,
                type: 'task',
                progress: task.progress * 100,
                project: projectId,
                dependencies: deps,
                styles: {
                    backgroundColor: colors.barColor,
                    progressColor: colors.barProgressColor,
                },
            });
        }
    }

    return tasks;
}

function getLaneDuration(lane: GanttLane): number {
    let max = 0;
    for (const t of lane.tasks) {
        const end = t.estimatedStartSec + t.estimatedDurationSec;
        if (end > max) max = end;
    }
    return max || 60;
}

function getLaneProgress(lane: GanttLane): number {
    if (lane.tasks.length === 0) return 0;
    const total = lane.tasks.length;
    const completed = lane.tasks.filter(t => t.status === 'completed').length;
    return Math.round((completed / total) * 100);
}

export function findGanttTask(plan: GanttPlan, taskId: string): { lane: GanttLane; task: GanttTask; laneIdx: number; taskIdx: number } | undefined {
    for (let li = 0; li < plan.lanes.length; li++) {
        const lane = plan.lanes[li];
        for (let ti = 0; ti < lane.tasks.length; ti++) {
            if (lane.tasks[ti].id === taskId) {
                return { lane, task: lane.tasks[ti], laneIdx: li, taskIdx: ti };
            }
        }
    }
    return undefined;
}

export function getAllTasks(plan: GanttPlan): GanttTask[] {
    return plan.lanes.flatMap(lane => lane.tasks);
}

export function triggerLabel(task: GanttTask): string {
    const t = task.trigger;
    switch (t.type) {
        case 'immediate': return '立即执行';
        case 'event': return `事件: ${t.event || ''}${t.entityId ? ` (${t.entityId})` : ''}`;
        case 'dependency': return `依赖: ${t.dependencies?.join(', ') || ''}`;
        case 'compound': return `复合(${t.operator || 'and'}): ${t.expression || ''}`;
        default: return '';
    }
}

export function executorTypeLabel(type: ExecutorType): string {
    return type === 'human' ? '人' : '机';
}
