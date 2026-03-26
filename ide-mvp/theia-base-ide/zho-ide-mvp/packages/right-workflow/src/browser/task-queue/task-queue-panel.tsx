import * as React from 'react';
import './task-queue-style.css';

// ── Types ─────────────────────────────────────────────────────────────────────

export type TaskStatus = 'pending' | 'assigned' | 'executing' | 'completed' | 'failed' | 'skipped';

export interface TaskQueueItem {
    id: string;
    intent: string;
    entity: string;
    status: TaskStatus;
    depends_on: string[];
    bt_pattern?: string;
    human_supervisor?: string;
    description?: string;
    started_at?: number | null;
    completed_at?: number | null;
    elapsed_ms?: number | null;
    failure_reason?: string | null;
}

export interface TaskQueueSummary {
    total: number;
    completed: number;
    failed: number;
    executing: number;
    pending: number;
    skipped: number;
}

// ── Entity Worker state (from backend) ───────────────────────────────────────

export type WorkerPhase = 'idle' | 'executing' | 'human_fallback';

export interface TransitionEntry {
    ts: number;
    from: string;
    to: string;
    trigger: string;
    task_id?: string;
    step?: string;
}

export interface EntityWorkerState {
    entity_id: string;
    phase: WorkerPhase;
    current_task_id: string | null;
    exec_steps: string[];
    step_index: number;
    detection_halted: boolean;
    fallback_elapsed_sec: number | null;
    exec_elapsed_sec: number | null;
    transition_log: TransitionEntry[];
}

export interface TaskQueueUpdate {
    task_id: string;
    timestamp_ms: number;
    tasks: TaskQueueItem[];
    summary: TaskQueueSummary;
    entity_workers?: Record<string, EntityWorkerState>;
}

interface TaskQueuePanelProps {
    update: TaskQueueUpdate | null;
    onTaskClick?: (task: TaskQueueItem) => void;
    highlightedEntityId?: string | null;
    onEntitySelect?: (entityId: string) => void;
}

// ── Zone ID → 中文 display_name mapping (from scene_map.json) ────────────────

const ZONE_DISPLAY_NAMES: Record<string, string> = {
    center_tower_1f:   '中央塔',
    center_tower_2f:   '中央塔（2楼）',
    inner_courtyard:   '中庭',
    upper_ring:        '2楼环廊',
    outer_ring:        '外环',
    cp_alpha:          '控制点A（南）',
    cp_bravo:          '控制点B（东北）',
    cp_charlie:        '控制点C（西北）',
    stairs_south_west: '南楼梯（西）',
    stairs_south_east: '南楼梯（东）',
    stairs_northwest:  '西北楼梯',
    stairs_northeast:  '东北楼梯',
    zone_hall:         '大厅',
};

const ZONE_ID_PATTERN = new RegExp(
    Object.keys(ZONE_DISPLAY_NAMES)
        .sort((a, b) => b.length - a.length)
        .map(k => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
        .join('|'),
    'g',
);

function localizeZoneIds(text: string | undefined | null): string {
    if (!text) return '';
    return text.replace(ZONE_ID_PATTERN, match => ZONE_DISPLAY_NAMES[match] ?? match);
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function statusIcon(status: TaskStatus): string {
    switch (status) {
        case 'pending':   return '⏳';
        case 'assigned':  return '📋';
        case 'executing': return '▶';
        case 'completed': return '✓';
        case 'failed':    return '✗';
        case 'skipped':   return '⊘';
        default:          return '?';
    }
}

function formatDuration(ms: number | null | undefined): string {
    if (ms == null) return '';
    if (ms < 1000) return `${ms}ms`;
    return `${(ms / 1000).toFixed(1)}s`;
}

function patternLabel(pattern: string | undefined): string {
    if (!pattern) return '';
    if (pattern.includes('supervised')) return 'supervised';
    if (pattern.includes('autonomous')) return 'autonomous';
    if (pattern.includes('human')) return 'human_plan';
    return pattern;
}

// ── Task Row ──────────────────────────────────────────────────────────────────

interface TaskRowProps {
    task: TaskQueueItem;
    allTasks: TaskQueueItem[];
    onTaskClick?: (task: TaskQueueItem) => void;
}

const TaskRow: React.FC<TaskRowProps> = ({ task, allTasks, onTaskClick }) => {
    const hasDeps = task.depends_on && task.depends_on.length > 0;
    const depTasks = hasDeps
        ? task.depends_on.map(id => allTasks.find(t => t.id === id)).filter(Boolean) as TaskQueueItem[]
        : [];

    const pattern = patternLabel(task.bt_pattern);

    const elapsedMs: number | null = (() => {
        if (task.elapsed_ms != null) return task.elapsed_ms;
        if (task.status === 'executing' && task.started_at) {
            return Math.round((Date.now() / 1000 - task.started_at) * 1000);
        }
        return null;
    })();

    return (
        <div
            className={`tqp-task-row ${task.status}`}
            onClick={() => onTaskClick?.(task)}
            title={localizeZoneIds(task.description) || `${localizeZoneIds(task.intent)} [${task.id}]`}
        >
            {hasDeps && (
                <span className="tqp-dep-indent" title={`depends on: ${task.depends_on.map(id => localizeZoneIds(id)).join(', ')}`}>
                    ↳
                </span>
            )}
            <span className={`tqp-status-icon ${task.status}`}>
                {statusIcon(task.status)}
            </span>
            <div className="tqp-task-content">
                <div className="tqp-task-title">
                    <span className="tqp-intent-badge">{localizeZoneIds(task.intent)}</span>
                    <span>{localizeZoneIds(task.description) || localizeZoneIds(task.id)}</span>
                </div>
                <div className="tqp-task-meta">
                    {depTasks.length > 0 && (
                        <span className="tqp-dep-label">
                            after: {depTasks.map(d => localizeZoneIds(d.intent)).join(', ')}
                        </span>
                    )}
                    {elapsedMs != null && (
                        <span className="tqp-duration">{formatDuration(elapsedMs)}</span>
                    )}
                    {task.failure_reason && (
                        <span className="tqp-failure-reason">⚠ {localizeZoneIds(task.failure_reason)}</span>
                    )}
                    {pattern && (
                        <span className={`tqp-pattern-badge ${pattern}`}>{pattern}</span>
                    )}
                </div>
            </div>
        </div>
    );
};

// ── Phase badge helpers ───────────────────────────────────────────────────────

function phaseBadgeLabel(phase: WorkerPhase): string {
    switch (phase) {
        case 'idle': return 'idle';
        case 'executing': return 'executing';
        case 'human_fallback': return 'human_fb';
    }
}

function stepProgressLabel(ws: EntityWorkerState): string {
    if (ws.phase !== 'executing' || ws.exec_steps.length <= 1) return '';
    const current = ws.exec_steps[ws.step_index] || '';
    return `${current} ${ws.step_index + 1}/${ws.exec_steps.length}`;
}

// ── Entity Group ──────────────────────────────────────────────────────────────

interface EntityGroupProps {
    entityId: string;
    tasks: TaskQueueItem[];
    allTasks: TaskQueueItem[];
    onTaskClick?: (task: TaskQueueItem) => void;
    workerState?: EntityWorkerState;
    highlighted?: boolean;
    onEntitySelect?: (entityId: string) => void;
}

const EntityGroup: React.FC<EntityGroupProps> = ({ entityId, tasks, allTasks, onTaskClick, workerState, highlighted, onEntitySelect }) => {
    const [collapsed, setCollapsed] = React.useState(false);
    const isHuman = tasks[0]?.bt_pattern?.includes('human') || entityId.startsWith('operator');

    const executing = tasks.filter(t => t.status === 'executing').length;
    const completed = tasks.filter(t => t.status === 'completed').length;
    const failed = tasks.filter(t => t.status === 'failed').length;

    const handleHeaderClick = () => {
        setCollapsed(c => !c);
        onEntitySelect?.(entityId);
    };

    const stepProg = workerState ? stepProgressLabel(workerState) : '';

    return (
        <div className={`tqp-entity-group${highlighted ? ' ew-highlighted' : ''}`}>
            <div
                className={`tqp-entity-header${collapsed ? ' collapsed' : ''}`}
                onClick={handleHeaderClick}
            >
                <span className="tqp-chevron">▼</span>
                <span>{ZONE_DISPLAY_NAMES[entityId] || entityId}</span>
                <span style={{ color: '#6c7086', fontWeight: 400, marginLeft: 4 }}>
                    ({tasks.length} tasks
                    {executing > 0 ? `, ${executing} running` : ''}
                    {failed > 0 ? `, ${failed} failed` : ''}
                    {completed > 0 ? `, ${completed} done` : ''})
                </span>
                {workerState && (
                    <>
                        <span className={`ew-phase-badge ${workerState.phase}`}>
                            {phaseBadgeLabel(workerState.phase)}
                        </span>
                        {stepProg && <span className="ew-step-progress">{stepProg}</span>}
                        {workerState.detection_halted && (
                            <span className="ew-detection-halted">HALTED</span>
                        )}
                    </>
                )}
                <span className={`tqp-entity-type-badge${isHuman ? ' human' : ''}`}>
                    {isHuman ? 'human' : 'robot'}
                </span>
            </div>
            {!collapsed && tasks.map(task => (
                <TaskRow
                    key={task.id}
                    task={task}
                    allTasks={allTasks}
                    onTaskClick={onTaskClick}
                />
            ))}
        </div>
    );
};

// ── Progress Bar ──────────────────────────────────────────────────────────────

interface ProgressBarProps {
    summary: TaskQueueSummary;
}

const ProgressBar: React.FC<ProgressBarProps> = ({ summary }) => {
    const { total, completed, failed, executing, pending } = summary;
    const pct = (n: number) => total > 0 ? `${Math.round(n / total * 100)}%` : '0%';

    return (
        <div className="tqp-progress-bar-wrap">
            <div className="tqp-progress-summary">
                <span className="tqp-stat-completed">✓ {completed} completed</span>
                {failed > 0 && <span className="tqp-stat-failed">✗ {failed} failed</span>}
                {executing > 0 && <span className="tqp-stat-executing">▶ {executing} running</span>}
                <span className="tqp-stat-pending">⏳ {pending} pending</span>
                <span style={{ marginLeft: 'auto', color: '#6c7086' }}>{total} total</span>
            </div>
            <div className="tqp-progress-bar">
                <div className="tqp-bar-completed" style={{ width: pct(completed) }} />
                <div className="tqp-bar-failed"    style={{ width: pct(failed) }} />
                <div className="tqp-bar-executing" style={{ width: pct(executing) }} />
            </div>
        </div>
    );
};

// ── Main Panel ────────────────────────────────────────────────────────────────

export const TaskQueuePanel: React.FC<TaskQueuePanelProps> = ({ update, onTaskClick, highlightedEntityId, onEntitySelect }) => {
    // Auto-scroll to first executing task
    const executingRef = React.useRef<HTMLDivElement | null>(null);
    React.useEffect(() => {
        executingRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }, [update]);

    if (!update || update.tasks.length === 0) {
        return (
            <div className="task-queue-panel">
                <div className="tqp-empty">
                    任务队列为空。启动任务后将在此处显示实时进度。
                </div>
            </div>
        );
    }

    const { tasks, summary, entity_workers } = update;

    // Group tasks by entity, preserving declaration order
    const entityOrder: string[] = [];
    const byEntity: Record<string, TaskQueueItem[]> = {};
    for (const task of tasks) {
        if (!byEntity[task.entity]) {
            byEntity[task.entity] = [];
            entityOrder.push(task.entity);
        }
        byEntity[task.entity].push(task);
    }

    return (
        <div className="task-queue-panel">
            <ProgressBar summary={summary} />
            <div className="tqp-list">
                {entityOrder.map(entityId => (
                    <EntityGroup
                        key={entityId}
                        entityId={entityId}
                        tasks={byEntity[entityId]}
                        allTasks={tasks}
                        onTaskClick={onTaskClick}
                        workerState={entity_workers?.[entityId]}
                        highlighted={highlightedEntityId === entityId}
                        onEntitySelect={onEntitySelect}
                    />
                ))}
            </div>
        </div>
    );
};
