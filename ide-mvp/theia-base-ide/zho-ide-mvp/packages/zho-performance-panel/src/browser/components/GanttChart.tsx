/**
 * gantt-chart.tsx — 任务执行甘特图
 *
 * 数据源: `profiler_gantt` WebSocket 消息 (from Zenoh zho/bt/profiler/gantt)
 *
 * 每条 lane 对应一个执行体（机器或人）；
 * 每个色条代表一次 BT 动作执行记录，颜色反映最终状态。
 * 支持：悬浮详情 Tooltip、点击高亮、颜色编码。
 */

import * as React from 'react';

// ── Types ────────────────────────────────────────────────────────────────────

export interface GanttTask {
    node_id: string;
    node_name: string;
    entity_id: string;
    intent?: string;
    action?: string;
    started_at: number;   // absolute ms timestamp
    ended_at?: number;    // null if still running
    duration_ms?: number;
    status: 'success' | 'failure' | 'running' | 'timeout';
    feedback?: string;
}

export interface GanttData {
    task_id: string;
    start_time: number;   // epoch ms, baseline for X axis
    total_duration_ms: number;
    lanes: Array<{
        entity_id: string;
        entity_type: 'machine' | 'human';
        display_name?: string;
        tasks: GanttTask[];
    }>;
}

interface GanttChartProps {
    data: GanttData | null;
    /** Called when user clicks a task bar — parent can highlight BT node */
    onTaskSelect?: (nodeId: string) => void;
    highlightedNodeId?: string | null;
}

// ── Colors ───────────────────────────────────────────────────────────────────

const STATUS_COLORS: Record<GanttTask['status'], { bar: string; border: string }> = {
    success: { bar: '#2e7d32', border: '#66bb6a' },
    failure: { bar: '#b71c1c', border: '#ef5350' },
    running: { bar: '#0d47a1', border: '#42a5f5' },
    timeout: { bar: '#e65100', border: '#ffa726' },
};

const INTERVENTION_COLORS = { bar: '#bf360c', border: '#ff6e40' };
const INTERVENTION_BG = `repeating-linear-gradient(
    -45deg,
    ${INTERVENTION_COLORS.bar},
    ${INTERVENTION_COLORS.bar} 4px,
    #d84315 4px,
    #d84315 8px
)`;

function isIntervention(task: GanttTask): boolean {
    return task.intent === 'human_intervention';
}

function getTaskColors(task: GanttTask): { bar: string; border: string; background: string } {
    if (isIntervention(task)) {
        return { bar: INTERVENTION_COLORS.bar, border: INTERVENTION_COLORS.border, background: INTERVENTION_BG };
    }
    const c = STATUS_COLORS[task.status];
    return { bar: c.bar, border: c.border, background: c.bar };
}

const ENTITY_TYPE_COLOR: Record<string, string> = {
    machine: '#1565c0',
    human: '#6a1b9a',
};

const ROW_HEIGHT = 34;
const LABEL_WIDTH = 120;
const MIN_BAR_PX = 6;
const CHART_MIN_WIDTH = 600;

// ── Tooltip ───────────────────────────────────────────────────────────────────

interface TooltipState {
    task: GanttTask;
    x: number;
    y: number;
}

function TaskTooltip({ task, x, y }: TooltipState): React.ReactElement {
    const dur = task.duration_ms !== undefined
        ? `${(task.duration_ms / 1000).toFixed(2)}s`
        : task.ended_at
            ? `${((task.ended_at - task.started_at) / 1000).toFixed(2)}s`
            : '进行中';
    const intervention = isIntervention(task);
    return (
        <div style={{
            position: 'fixed', left: x + 12, top: y - 8,
            background: '#1a1a2e',
            border: `1px solid ${intervention ? INTERVENTION_COLORS.border : '#444'}`,
            borderRadius: 6, padding: '8px 12px', fontSize: 12,
            color: '#e0e0e0', zIndex: 9999, maxWidth: 280,
            pointerEvents: 'none', boxShadow: '0 4px 12px rgba(0,0,0,0.5)',
        } as any}>
            {intervention && (
                <div style={{
                    display: 'inline-block', padding: '1px 6px', borderRadius: 3,
                    background: 'rgba(255,110,64,0.2)', border: `1px solid ${INTERVENTION_COLORS.border}`,
                    color: INTERVENTION_COLORS.border, fontSize: 10, fontWeight: 700, marginBottom: 4,
                } as any}>
                    人工介入
                </div>
            )}
            <div style={{ fontWeight: 700, marginBottom: 4, color: intervention ? INTERVENTION_COLORS.border : '#90caf9' } as any}>
                {task.node_name}
            </div>
            {!intervention && (task.intent || task.action) && (
                <div style={{ color: '#80cbc4', marginBottom: 2 } as any}>{task.intent || task.action}</div>
            )}
            <div style={{ color: '#888', marginBottom: 2 } as any}>{task.entity_id}</div>
            <div style={{ marginBottom: 2 } as any}>
                <span style={{ color: (intervention ? INTERVENTION_COLORS : STATUS_COLORS[task.status]).border } as any}>
                    {intervention ? '介入中' : task.status.toUpperCase()}
                </span>
                {' · '}{dur}
            </div>
            {task.feedback && (
                <div style={{
                    fontSize: 11, marginTop: 4, borderTop: '1px solid #333', paddingTop: 4,
                    color: intervention ? '#ffab91' : '#ef5350',
                } as any}>
                    {intervention ? `原因: ${task.feedback}` : task.feedback}
                </div>
            )}
        </div>
    );
}

// ── Main Component ────────────────────────────────────────────────────────────

export function GanttChart({ data, onTaskSelect, highlightedNodeId }: GanttChartProps): React.ReactElement {
    const [tooltip, setTooltip] = React.useState<TooltipState | null>(null);
    const containerRef = React.useRef<HTMLDivElement>(null);

    if (!data || !data.lanes?.length) {
        return (
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: 120, color: '#888', fontSize: 13 } as any}>
                暂无执行记录。行为树执行后甘特图将在此显示。
            </div>
        );
    }

    const totalMs = Math.max(data.total_duration_ms, 1);
    const containerWidth = Math.max(
        (containerRef.current?.clientWidth ?? CHART_MIN_WIDTH) - LABEL_WIDTH - 16,
        CHART_MIN_WIDTH - LABEL_WIDTH,
    );

    const msToPercent = (ms: number) => (ms / totalMs) * 100;

    // X axis tick marks (every ~10s or dynamic)
    const tickCount = 5;
    const tickMs = totalMs / tickCount;
    const ticks = Array.from({ length: tickCount + 1 }, (_, i) => i * tickMs);

    const totalHeight = data.lanes.length * ROW_HEIGHT + 36 /* header */ + 24 /* axis */;

    return (
        <div
            ref={containerRef}
            style={{ width: '100%', overflowX: 'auto', userSelect: 'none', fontFamily: 'var(--theia-ui-font-family, sans-serif)' } as any}
            onMouseLeave={() => setTooltip(null)}
        >
            <div style={{ minWidth: CHART_MIN_WIDTH, height: totalHeight, position: 'relative' } as any}>
                {/* Column: labels */}
                <div style={{
                    position: 'absolute', left: 0, top: 36, width: LABEL_WIDTH,
                    height: data.lanes.length * ROW_HEIGHT,
                } as any}>
                    {data.lanes.map((lane, i) => (
                        <div key={`gantt-lane-label-${i}-${lane.entity_id}`} style={{
                            height: ROW_HEIGHT, display: 'flex', alignItems: 'center',
                            paddingLeft: 8, paddingRight: 4,
                            borderBottom: '1px solid #2a2a3a',
                            fontSize: 11, color: ENTITY_TYPE_COLOR[lane.entity_type] || '#aaa',
                            overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                        } as any} title={lane.entity_id}>
                            <span style={{ marginRight: 4 } as any}>
                                {lane.entity_type === 'human' ? '👤' : '🤖'}
                            </span>
                            {lane.display_name || lane.entity_id}
                        </div>
                    ))}
                </div>

                {/* Column: chart area */}
                <div style={{
                    position: 'absolute', left: LABEL_WIDTH, top: 36,
                    right: 0,
                    height: data.lanes.length * ROW_HEIGHT,
                    background: '#12121e',
                } as any}>
                    {/* Vertical grid lines */}
                    {ticks.map((ms, i) => (
                        <div key={i} style={{
                            position: 'absolute',
                            left: `${msToPercent(ms)}%`,
                            top: 0, bottom: 0,
                            borderLeft: i === 0 ? '1px solid #555' : '1px solid #2a2a3a',
                        } as any} />
                    ))}

                    {/* Lane rows */}
                    {data.lanes.map((lane, laneIdx) => (
                        <div key={`gantt-lane-row-${laneIdx}-${lane.entity_id}`} style={{
                            position: 'absolute',
                            top: laneIdx * ROW_HEIGHT, left: 0, right: 0,
                            height: ROW_HEIGHT,
                            borderBottom: '1px solid #2a2a3a',
                        } as any}>
                            {lane.tasks.map((task, taskIdx) => {
                                const offsetMs = Math.max(0, task.started_at - data.start_time);
                                const durationMs = task.duration_ms
                                    ?? (task.ended_at ? task.ended_at - task.started_at : totalMs - offsetMs);
                                const leftPct = msToPercent(offsetMs);
                                const widthPct = Math.max(msToPercent(durationMs), (MIN_BAR_PX / containerWidth) * 100);
                                const colors = getTaskColors(task);
                                const isHighlighted = task.node_id === highlightedNodeId;
                                const intervention = isIntervention(task);

                                return (
                                    <div
                                        key={`gantt-bar-${laneIdx}-${taskIdx}-${task.node_id}-${task.started_at}`}
                                        title={task.node_name}
                                        onClick={() => onTaskSelect?.(task.node_id)}
                                        onMouseMove={e => setTooltip({ task, x: e.clientX, y: e.clientY })}
                                        style={{
                                            position: 'absolute',
                                            left: `${leftPct}%`,
                                            width: `${widthPct}%`,
                                            top: intervention ? 2 : 4,
                                            height: intervention ? ROW_HEIGHT - 4 : ROW_HEIGHT - 8,
                                            background: colors.background,
                                            border: `2px solid ${isHighlighted ? '#fff' : colors.border}`,
                                            borderRadius: 3,
                                            cursor: 'pointer',
                                            overflow: 'hidden',
                                            display: 'flex', alignItems: 'center', paddingLeft: 4,
                                            fontSize: 10, color: '#e0e0e0',
                                            boxShadow: isHighlighted ? `0 0 6px ${colors.border}` : undefined,
                                            transition: 'box-shadow 0.2s',
                                            zIndex: intervention ? 2 : 1,
                                        } as any}
                                    >
                                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } as any}>
                                            {intervention ? task.node_name : (task.intent || task.node_name)}
                                        </span>
                                        {task.status === 'running' && (
                                            <span style={{ marginLeft: 4, animation: 'bt-dot-blink 1s infinite' } as any}>…</span>
                                        )}
                                    </div>
                                );
                            })}
                        </div>
                    ))}
                </div>

                {/* X axis header */}
                <div style={{
                    position: 'absolute', left: LABEL_WIDTH, top: 0, right: 0, height: 36,
                    display: 'flex', alignItems: 'flex-end', paddingBottom: 4,
                    borderBottom: '1px solid #444',
                } as any}>
                    {ticks.map((ms, i) => (
                        <div key={i} style={{
                            position: 'absolute',
                            left: `${msToPercent(ms)}%`,
                            fontSize: 10, color: '#888',
                            transform: 'translateX(-50%)',
                        } as any}>
                            {ms === 0 ? '0s' : `${(ms / 1000).toFixed(0)}s`}
                        </div>
                    ))}
                </div>

                {/* Left corner header */}
                <div style={{
                    position: 'absolute', left: 0, top: 0, width: LABEL_WIDTH, height: 36,
                    display: 'flex', alignItems: 'flex-end', paddingBottom: 4, paddingLeft: 8,
                    borderBottom: '1px solid #444', fontSize: 11, color: '#666',
                } as any}>
                    执行体
                </div>
            </div>

            {/* Legend */}
            <div style={{ display: 'flex', gap: 12, paddingLeft: LABEL_WIDTH, marginTop: 6, fontSize: 11, color: '#888' } as any}>
                {(Object.entries(STATUS_COLORS) as [GanttTask['status'], { bar: string; border: string }][]).map(([s, c]) => (
                    <span key={s} style={{ display: 'flex', alignItems: 'center', gap: 4 } as any}>
                        <span style={{ width: 12, height: 10, background: c.bar, border: `1px solid ${c.border}`, borderRadius: 2, display: 'inline-block' } as any} />
                        {s === 'success' ? '成功' : s === 'failure' ? '失败' : s === 'running' ? '进行中' : '超时'}
                    </span>
                ))}
                <span style={{ display: 'flex', alignItems: 'center', gap: 4 } as any}>
                    <span style={{
                        width: 12, height: 10, background: INTERVENTION_BG,
                        border: `1px solid ${INTERVENTION_COLORS.border}`, borderRadius: 2, display: 'inline-block',
                    } as any} />
                    人工介入
                </span>
            </div>

            {tooltip && <TaskTooltip {...tooltip} />}
        </div>
    );
}
