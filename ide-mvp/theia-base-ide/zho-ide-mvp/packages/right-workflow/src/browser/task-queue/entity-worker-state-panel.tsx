import * as React from 'react';
import type { EntityWorkerState, WorkerPhase, TransitionEntry } from './task-queue-panel';

// ── Trigger → Chinese labels ─────────────────────────────────────────────────

const TRIGGER_LABELS: Record<string, string> = {
    task_picked: '领取任务',
    step_advance: '步骤推进',
    all_steps_completed: '全部完成',
    execution_failure: '执行失败',
    dispatch_error_step: '派发失败',
    escalate_failure: '失败升级',
    escalate_timeout: '超时升级',
    command_timeout: '命令超时',
    operator_skipped: '操作员跳过',
    retry_with_params: '人工重试',
    redispatch_error: '重派失败',
    fallback_timeout: '等待超时',
    detection_halt: '检测冻结',
    external_terminate: '外部终止',
    no_task_or_cmd: '无任务重置',
    no_task: '无任务',
    initialise: '初始化',
};

function triggerLabel(trigger: string): string {
    return TRIGGER_LABELS[trigger] || trigger;
}

function formatTime(ts: number): string {
    const d = new Date(ts * 1000);
    return d.toLocaleTimeString('zh-CN', { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

// ── Phase node colours ───────────────────────────────────────────────────────

const PHASE_CONFIG: Record<WorkerPhase, { label: string; cls: string }> = {
    idle: { label: 'idle', cls: 'ew-sm-idle' },
    executing: { label: 'executing', cls: 'ew-sm-executing' },
    human_fallback: { label: 'human_fb', cls: 'ew-sm-human-fallback' },
};

const PHASES: WorkerPhase[] = ['idle', 'executing', 'human_fallback'];

// ── State Machine Diagram ────────────────────────────────────────────────────

interface StateMachineDiagramProps {
    currentPhase: WorkerPhase;
    stepLabel: string;
    detectionHalted: boolean;
}

const StateMachineDiagram: React.FC<StateMachineDiagramProps> = ({ currentPhase, stepLabel, detectionHalted }) => (
    <div className="ew-state-machine">
        {detectionHalted && <div className="ew-detection-overlay">DETECTION — HALTED</div>}
        <div className="ew-sm-nodes">
            {PHASES.map((phase, i) => {
                const cfg = PHASE_CONFIG[phase];
                const active = phase === currentPhase;
                return (
                    <React.Fragment key={phase}>
                        {i > 0 && <span className="ew-sm-arrow">→</span>}
                        <div className={`ew-sm-node ${cfg.cls}${active ? ' active' : ''}`}>
                            <span className="ew-sm-label">{cfg.label}</span>
                            {active && stepLabel && (
                                <span className="ew-sm-step">{stepLabel}</span>
                            )}
                        </div>
                    </React.Fragment>
                );
            })}
        </div>
        <svg className="ew-sm-return-arrow" viewBox="0 0 320 28" preserveAspectRatio="none">
            <path d="M290 4 L310 4 L310 24 L10 24 L10 4 L30 4" fill="none" stroke="currentColor" strokeWidth="1.2" markerEnd="url(#ew-arrowhead)" />
            <defs>
                <marker id="ew-arrowhead" markerWidth="6" markerHeight="4" refX="5" refY="2" orient="auto">
                    <polygon points="0 0, 6 2, 0 4" fill="currentColor" />
                </marker>
            </defs>
        </svg>
    </div>
);

// ── Transition Timeline ──────────────────────────────────────────────────────

interface TimelineProps {
    log: TransitionEntry[];
}

const TransitionTimeline: React.FC<TimelineProps> = ({ log }) => {
    if (log.length === 0) {
        return <div className="ew-timeline-empty">暂无状态流转记录</div>;
    }
    const sorted = [...log].reverse();
    return (
        <div className="ew-timeline">
            {sorted.map((entry, i) => (
                <div key={i} className="ew-timeline-entry">
                    <span className="ew-tl-time">{formatTime(entry.ts)}</span>
                    <span className={`ew-tl-phase ${entry.from}`}>{entry.from}</span>
                    <span className="ew-tl-arrow">→</span>
                    <span className={`ew-tl-phase ${entry.to}`}>{entry.to}</span>
                    <span className="ew-tl-trigger">{triggerLabel(entry.trigger)}</span>
                    {entry.task_id && <span className="ew-tl-task">{entry.task_id}</span>}
                    {entry.step && <span className="ew-tl-step">{entry.step}</span>}
                </div>
            ))}
        </div>
    );
};

// ── Entity Card ──────────────────────────────────────────────────────────────

interface EntityCardProps {
    ws: EntityWorkerState;
    expanded: boolean;
    onSelect: () => void;
}

const EntityCard: React.FC<EntityCardProps> = ({ ws, expanded, onSelect }) => {
    const stepLabel = ws.phase === 'executing' && ws.exec_steps.length > 1
        ? `${ws.exec_steps[ws.step_index] || ''} ${ws.step_index + 1}/${ws.exec_steps.length}`
        : '';

    return (
        <div className={`ew-entity-card${expanded ? ' expanded' : ''}`}>
            <div className="ew-entity-card-header" onClick={onSelect}>
                <span className="ew-card-chevron">{expanded ? '▼' : '▶'}</span>
                <span className="ew-card-entity-id">{ws.entity_id}</span>
                <span className={`ew-phase-badge ${ws.phase}`}>
                    {PHASE_CONFIG[ws.phase]?.label || ws.phase}
                </span>
                {ws.detection_halted && <span className="ew-detection-halted">HALTED</span>}
                {ws.phase === 'human_fallback' && ws.fallback_elapsed_sec != null && (
                    <span className="ew-fb-timer">{Math.round(ws.fallback_elapsed_sec)}s</span>
                )}
            </div>
            {expanded && (
                <div className="ew-entity-card-body">
                    <StateMachineDiagram
                        currentPhase={ws.phase}
                        stepLabel={stepLabel}
                        detectionHalted={ws.detection_halted}
                    />
                    <TransitionTimeline log={ws.transition_log} />
                </div>
            )}
        </div>
    );
};

// ── Main Panel ───────────────────────────────────────────────────────────────

export interface EntityWorkerStatePanelProps {
    entityWorkers: Record<string, EntityWorkerState>;
    highlightedEntityId: string | null;
    onEntitySelect: (entityId: string) => void;
}

export const EntityWorkerStatePanel: React.FC<EntityWorkerStatePanelProps> = ({
    entityWorkers,
    highlightedEntityId,
    onEntitySelect,
}) => {
    const [collapsed, setCollapsed] = React.useState(false);
    const entityIds = Object.keys(entityWorkers);

    if (entityIds.length === 0) return null;

    return (
        <div className="ew-panel">
            <div className="ew-panel-header" onClick={() => setCollapsed(c => !c)}>
                <span className="ew-panel-chevron">{collapsed ? '▶' : '▼'}</span>
                <span>实体执行状态</span>
                <span className="ew-panel-count">{entityIds.length} entities</span>
            </div>
            {!collapsed && (
                <div className="ew-panel-body">
                    {entityIds.map(eid => (
                        <EntityCard
                            key={eid}
                            ws={entityWorkers[eid]}
                            expanded={highlightedEntityId === eid}
                            onSelect={() => onEntitySelect(eid)}
                        />
                    ))}
                </div>
            )}
        </div>
    );
};
