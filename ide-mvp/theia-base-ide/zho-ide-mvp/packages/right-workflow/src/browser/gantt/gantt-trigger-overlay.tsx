import * as React from 'react';
import type { GanttPlan } from './gantt-schema';
import { findGanttTask } from './gantt-utils';

export interface GanttTriggerOverlayProps {
    plan: GanttPlan;
    totalDurationSec: number;
}

interface Arrow {
    key: string;
    x1Pct: number;
    y1: number;
    x2Pct: number;
    y2: number;
}

export function GanttTriggerOverlay({ plan, totalDurationSec }: GanttTriggerOverlayProps): React.ReactElement {
    const arrows: Arrow[] = [];

    if (totalDurationSec <= 0) return <></>;

    const laneYMap = new Map<string, number>();
    let yIdx = 0;
    for (const lane of plan.lanes) {
        laneYMap.set(lane.executorId, yIdx);
        yIdx++;
    }

    const rowHeight = 36;
    const taskMidY = 18;

    for (const lane of plan.lanes) {
        for (const task of lane.tasks) {
            if (task.trigger.type === 'dependency' && task.trigger.dependencies) {
                for (const depId of task.trigger.dependencies) {
                    const dep = findGanttTask(plan, depId);
                    if (!dep) continue;

                    const srcLaneY = laneYMap.get(dep.lane.executorId) ?? 0;
                    const tgtLaneY = laneYMap.get(lane.executorId) ?? 0;

                    const srcEndPct = ((dep.task.estimatedStartSec + dep.task.estimatedDurationSec) / totalDurationSec) * 100;
                    const tgtStartPct = (task.estimatedStartSec / totalDurationSec) * 100;

                    arrows.push({
                        key: `${depId}->${task.id}`,
                        x1Pct: srcEndPct,
                        y1: srcLaneY * rowHeight + taskMidY,
                        x2Pct: tgtStartPct,
                        y2: tgtLaneY * rowHeight + taskMidY,
                    });
                }
            }
        }
    }

    if (arrows.length === 0) return <></>;

    return (
        <svg className='gantt-dep-overlay'>
            <defs>
                <marker id='arrowhead' markerWidth='8' markerHeight='6' refX='8' refY='3' orient='auto'>
                    <polygon points='0 0, 8 3, 0 6' fill='#666' />
                </marker>
            </defs>
            {arrows.map(a => (
                <line
                    key={a.key}
                    x1={`${a.x1Pct}%`} y1={a.y1}
                    x2={`${a.x2Pct}%`} y2={a.y2}
                />
            ))}
        </svg>
    );
}
