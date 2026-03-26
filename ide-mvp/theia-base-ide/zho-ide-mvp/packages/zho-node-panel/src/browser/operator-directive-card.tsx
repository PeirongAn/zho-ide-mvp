/**
 * operator-directive-card.tsx — Standalone directive card for operator interaction.
 *
 * Renders human directives (approval, path planning, observation, override, etc.)
 * independently of the BT view. Can be mounted on any UI surface: minimap overlay,
 * BT detail panel, XR HUD, tablet, etc.
 *
 * Supports a `compact` mode for space-constrained surfaces like the minimap.
 */

import * as React from 'react';

// ── Shared types (also re-exported for consumers) ───────────────────────────

export interface DecisionOption {
    option_id: string;
    label: string;
    description?: string;
    risk_level?: string;
    id?: string;
    consequence?: string;
    requires_input?: boolean;
    is_default?: boolean;
}

export interface HumanDirective {
    directive_id: string;
    directive_type: string;
    entity_id: string;
    urgency?: string;
    priority?: string;
    task_description?: string;
    message?: string;
    situation_briefing?: Record<string, any>;
    recommended_action?: string;
    decision_options?: DecisionOption[];
    constraints_reminder?: string[];
    constraints?: string[];
    expected_response?: Record<string, any>;
    timeout_sec?: number;
    issued_at?: number;
}

export type HumanResponsePayload = {
    directive_id: string;
    decision: string;
    additional_input?: string;
    waypoints?: { x: number; y: number; z: number }[];
    response_data?: Record<string, any>;
};

export interface ZoneInfo {
    id: string;
    display_name: string;
}

export interface OperatorDirectiveCardProps {
    directive: HumanDirective;
    compact?: boolean;
    patrolPointCount?: number;
    queueLength?: number;
    availableEntities?: string[];
    availableZones?: ZoneInfo[];
    onResponse: (resp: HumanResponsePayload) => void;
    onSubmitPatrolPoints?: () => void;
    onDismiss?: () => void;
}

// ── BT plan review types (show plan summary + approve/edit) ─────────────────

const BT_REVIEW_TYPES = new Set([
    'bt_plan_review', 'bt_approval', 'plan_review',
]);

export function isBTReviewDirective(directiveType: string): boolean {
    return BT_REVIEW_TYPES.has(directiveType);
}

// ── Spatial directive types (need map interaction / patrol points) ───────────

const SPATIAL_DIRECTIVE_TYPES = new Set([
    'path_planning', 'plan_path', 'plan_patrol', 'plan_route',
    'follow_by_path', 'navigation', 'navigate',
    'observation', 'observe', 'reconnaissance', 'survey',
]);

export function isSpatialDirective(directiveType: string): boolean {
    return SPATIAL_DIRECTIVE_TYPES.has(directiveType);
}

// ── Operator-friendly task labels ───────────────────────────────────────────

const DIRECTIVE_LABELS: Record<string, string> = {
    path_planning: '路径规划',
    plan_path: '路径规划',
    plan_patrol: '巡逻规划',
    plan_route: '路线规划',
    follow_by_path: '路径跟随',
    navigation: '导航',
    navigate: '导航',
    approval: '任务审批',
    approve: '任务审批',
    bt_plan_review: '方案审批',
    bt_approval: '方案审批',
    plan_review: '方案审批',
    observation: '观察报告',
    observe: '观察报告',
    reconnaissance: '侦察任务',
    survey: '区域勘测',
    override: '手动控制',
    remote_operate: '远程操控',
    report: '信息接收',
    goal_confirmation: '目标确认',
    'task.assist': '任务协助',
    task_assist: '任务协助',
};

const DIRECTIVE_ICONS: Record<string, string> = {
    path_planning: '\uD83D\uDDFA',
    plan_path: '\uD83D\uDDFA',
    plan_patrol: '\uD83D\uDDFA',
    plan_route: '\uD83D\uDDFA',
    follow_by_path: '\uD83D\uDDFA',
    navigation: '\uD83D\uDDFA',
    navigate: '\uD83D\uDDFA',
    approval: '\u2705',
    approve: '\u2705',
    bt_plan_review: '\uD83D\uDCCB',
    bt_approval: '\uD83D\uDCCB',
    plan_review: '\uD83D\uDCCB',
    observation: '\uD83D\uDD0D',
    observe: '\uD83D\uDD0D',
    reconnaissance: '\uD83D\uDD0D',
    survey: '\uD83D\uDD0D',
    override: '\uD83C\uDFAE',
    remote_operate: '\uD83C\uDFAE',
    report: '\uD83D\uDCCB',
    'task.assist': '\uD83D\uDCCD',
    task_assist: '\uD83D\uDCCD',
};

function directiveLabel(type: string): string {
    return DIRECTIVE_LABELS[type] || type.replace(/_/g, ' ');
}

function directiveIcon(type: string): string {
    return DIRECTIVE_ICONS[type] || '\u26A0';
}

export function needsZonePicker(directive: HumanDirective): boolean {
    const type = directive.directive_type;
    if (type !== 'task.assist' && type !== 'task_assist') return false;
    const taskParams = directive.situation_briefing?.task_params || {};
    return !taskParams.zone_id;
}

function operatorDescription(directive: HumanDirective): string {
    if (BT_REVIEW_TYPES.has(directive.directive_type)) {
        const briefing = directive.situation_briefing || {};
        const name = briefing.tree_name || '';
        const count = briefing.node_count || 0;
        return name
            ? `${name} (${count} 节点) — 请审阅方案后批准执行`
            : `行为树方案已生成 (${count} 节点) — 请审阅后批准执行`;
    }
    if (directive.directive_type === 'task.assist' || directive.directive_type === 'task_assist') {
        const briefing = directive.situation_briefing || {};
        const intent = briefing.task_intent || '';
        const entity = briefing.entity || directive.entity_id;
        const failingStep = briefing.failing_step || '';
        const stepProgress = briefing.step_progress || '';
        const reason = briefing.reason || '';
        const hasZone = !!briefing.task_params?.zone_id;
        const stepInfo = failingStep && failingStep !== intent
            ? ` (${stepProgress} ${failingStep} 失败)`
            : '';
        if (!hasZone && !failingStep) {
            return `${entity} 的 [${intent}] 任务未指定区域，请操作员指定执行区域`;
        }
        return `${entity} 的 [${intent}${stepInfo}] 任务执行失败 — ${reason || '需要人工协助'}`;
    }
    if (directive.task_description || directive.message) {
        return directive.task_description || directive.message || '';
    }
    const entity = directive.entity_id;
    const type = directive.directive_type;

    if (SPATIAL_DIRECTIVE_TYPES.has(type)) {
        return `为 ${entity} 规划行进路径`;
    }
    switch (type) {
        case 'approval':
        case 'approve': return `审批 ${entity} 的执行请求`;
        case 'override':
        case 'remote_operate': return `切换 ${entity} 为手动控制`;
        case 'report': return `接收 ${entity} 的状态报告`;
        default: return `${entity} 需要人工响应`;
    }
}

// ── Urgency helpers ─────────────────────────────────────────────────────────

const URGENCY_COLORS: Record<string, string> = {
    critical: '#ef5350', CRITICAL: '#ef5350',
    urgent: '#ff9800', HIGH: '#ff9800',
    normal: '#42a5f5', NORMAL: '#42a5f5',
    low: '#9e9e9e', LOW: '#9e9e9e',
};

// ── Countdown ───────────────────────────────────────────────────────────────

function Countdown({ timeoutSec, issuedAt, onExpire }: {
    timeoutSec: number; issuedAt: number; onExpire: () => void;
}): React.ReactElement {
    const calc = () => {
        const elapsed = (Date.now() - issuedAt) / 1000;
        return Math.max(0, Math.ceil(timeoutSec - elapsed));
    };
    const [remaining, setRemaining] = React.useState(calc);

    React.useEffect(() => {
        const iv = setInterval(() => {
            const r = calc();
            setRemaining(r);
            if (r <= 0) { clearInterval(iv); onExpire(); }
        }, 500);
        return () => clearInterval(iv);
    }, [timeoutSec, issuedAt]);

    const mins = Math.floor(remaining / 60);
    const secs = remaining % 60;
    const urgent = remaining <= 30;
    return (
        <span style={{ fontSize: 11, fontWeight: 700, color: urgent ? '#ef5350' : '#ffcc80' } as any}>
            {'\u23F1'} {mins > 0 ? `${mins}:${String(secs).padStart(2, '0')}` : `${secs}s`}
        </span>
    );
}

// ── Path Planning Sub-card ──────────────────────────────────────────────────

function PathPlanningSection({ directive, compact, patrolPointCount, onResponse, onSubmitPatrolPoints }: {
    directive: HumanDirective;
    compact?: boolean;
    patrolPointCount?: number;
    onResponse: (resp: HumanResponsePayload) => void;
    onSubmitPatrolPoints?: () => void;
}): React.ReactElement {
    const hasPoints = (patrolPointCount ?? 0) > 0;
    const fs = compact ? 10 : 12;

    return (
        <>
            <div style={{
                background: hasPoints ? '#1a2e33' : '#1a3320',
                border: `1px solid ${hasPoints ? '#00838f' : '#2e7d32'}`,
                borderRadius: 4, padding: compact ? '4px 6px' : '8px 10px', marginBottom: compact ? 4 : 8,
            } as any}>
                <div style={{ color: hasPoints ? '#4dd0e1' : '#a5d6a7', fontWeight: 600, fontSize: fs, marginBottom: 2 } as any}>
                    {hasPoints ? `\u2726 已选择 ${patrolPointCount} 个路径点` : '\u2726 点击地图选择路径点'}
                </div>
                {!compact && (
                    <div style={{ color: '#ccc', fontSize: 11 } as any}>
                        {hasPoints ? '点击地图添加更多点，或提交路径。' : '在地图上依次点击路径点。'}
                    </div>
                )}
            </div>
            <div style={{ display: 'flex', gap: 4, justifyContent: 'flex-end' } as any}>
                <button
                    onClick={() => onResponse({ directive_id: directive.directive_id, decision: 'reject' })}
                    style={{
                        padding: compact ? '2px 8px' : '4px 12px', fontSize: fs, borderRadius: 4, cursor: 'pointer',
                        background: '#2a2d3e', border: '1px solid #555', color: '#ccc',
                    } as any}
                >取消</button>
                {onSubmitPatrolPoints && (
                    <button
                        onClick={onSubmitPatrolPoints}
                        disabled={!hasPoints}
                        style={{
                            padding: compact ? '2px 10px' : '4px 16px', fontSize: fs, borderRadius: 4,
                            cursor: hasPoints ? 'pointer' : 'not-allowed',
                            background: hasPoints ? '#1565c0' : '#333', border: '1px solid #1976d2',
                            color: hasPoints ? '#fff' : '#888', fontWeight: 600,
                            opacity: hasPoints ? 1 : 0.5,
                        } as any}
                    >提交路径{hasPoints ? ` (${patrolPointCount})` : ''}</button>
                )}
            </div>
        </>
    );
}

// ── Generic Decision Sub-card ───────────────────────────────────────────────

function DecisionSection({ directive, compact, onResponse }: {
    directive: HumanDirective;
    compact?: boolean;
    onResponse: (resp: HumanResponsePayload) => void;
}): React.ReactElement {
    const [selectedOption, setSelectedOption] = React.useState<string>('');
    const [additionalInput, setAdditionalInput] = React.useState('');
    const [expired, setExpired] = React.useState(false);

    const rawOptions = directive.decision_options ?? [];
    const options: DecisionOption[] = rawOptions.length
        ? rawOptions
        : [
            { option_id: 'approve', label: '\u2713 批准', is_default: true },
            { option_id: 'reject', label: '\u2716 拒绝' },
        ];

    const getOptionId = (opt: DecisionOption) => opt.option_id || opt.id || '';
    const currentOption = options.find(o => getOptionId(o) === selectedOption);
    const fs = compact ? 10 : 12;

    const handleSubmit = () => {
        if (!selectedOption) return;
        onResponse({
            directive_id: directive.directive_id,
            decision: selectedOption,
            additional_input: additionalInput || undefined,
        });
    };

    const handleExpire = () => {
        setExpired(true);
        onResponse({ directive_id: directive.directive_id, decision: 'timeout' });
    };

    if (expired) {
        return <div style={{ color: '#ef5350', fontStyle: 'italic', fontSize: 11 } as any}>{'\u23F0'} 已超时</div>;
    }

    return (
        <>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginBottom: compact ? 4 : 6 } as any}>
                {options.map(opt => {
                    const optId = getOptionId(opt);
                    return (
                        <button
                            key={optId}
                            onClick={() => setSelectedOption(optId)}
                            style={{
                                padding: compact ? '2px 8px' : '4px 10px', fontSize: fs, borderRadius: 4, cursor: 'pointer',
                                border: selectedOption === optId ? '2px solid #42a5f5' : '1px solid #555',
                                background: selectedOption === optId ? '#1a3a5a' : '#2a2d3e',
                                color: '#e0e0e0',
                            } as any}
                            title={opt.description || opt.consequence}
                        >{opt.label}</button>
                    );
                })}
            </div>

            {!compact && (currentOption?.requires_input || selectedOption === 'approve_with_conditions') && (
                <input
                    value={additionalInput}
                    onChange={e => setAdditionalInput(e.target.value)}
                    placeholder="附加条件或备注..."
                    style={{
                        width: '100%', padding: '4px 6px', background: '#2a2a3a',
                        border: '1px solid #555', borderRadius: 3, color: '#e0e0e0',
                        fontSize: 11, boxSizing: 'border-box', marginBottom: 4,
                    } as any}
                />
            )}

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' } as any}>
                {directive.timeout_sec && directive.issued_at ? (
                    <Countdown timeoutSec={directive.timeout_sec} issuedAt={directive.issued_at} onExpire={handleExpire} />
                ) : <span />}
                <button
                    onClick={handleSubmit}
                    disabled={!selectedOption}
                    style={{
                        padding: compact ? '2px 10px' : '5px 14px', fontSize: fs, borderRadius: 4,
                        cursor: selectedOption ? 'pointer' : 'not-allowed',
                        background: selectedOption ? '#1565c0' : '#333', border: 'none', color: '#e0e0e0',
                    } as any}
                >确认</button>
            </div>
        </>
    );
}

// ── BT Plan Review Section ──────────────────────────────────────────────────

export interface BTAssignment {
    entity_id: string;
    task: string;
    action: string;
    executor_type: 'human' | 'machine';
    node_id?: string;
    params?: Record<string, any>;
}

function BTPlanReviewSection({ directive, compact, availableEntities, onResponse }: {
    directive: HumanDirective;
    compact?: boolean;
    availableEntities?: string[];
    onResponse: (resp: HumanResponsePayload) => void;
}): React.ReactElement {
    const briefing = directive.situation_briefing || {};
    const assignments: BTAssignment[] = briefing.assignments || [];
    const treeId: string = briefing.tree_id || '';
    const [edits, setEdits] = React.useState<Record<string, string>>({});
    const [expandedEdit, setExpandedEdit] = React.useState<string | null>(null);
    const fs = compact ? 10 : 12;

    const EXECUTOR_COLORS = { human: '#ff9800', machine: '#42a5f5' };
    const EXECUTOR_ICONS = { human: '\uD83D\uDC64', machine: '\uD83E\uDD16' };

    const handleApprove = () => {
        const editList = Object.entries(edits).map(([nodeId, newEntity]) => ({
            edit_type: 'reassign' as const, node_id: nodeId, new_entity: newEntity,
        }));
        onResponse({
            directive_id: directive.directive_id,
            decision: 'approve',
            response_data: {
                tree_id: treeId,
                edits: editList.length > 0 ? editList : undefined,
            },
        });
    };

    const handleReplan = () => {
        onResponse({ directive_id: directive.directive_id, decision: 'replan' });
    };

    const handleReject = () => {
        onResponse({ directive_id: directive.directive_id, decision: 'reject' });
    };

    const hasEdits = Object.keys(edits).length > 0;

    return (
        <>
            {/* Assignment list */}
            <div style={{
                background: '#1a1e2e', borderRadius: 4, padding: compact ? '4px 6px' : '6px 8px',
                marginBottom: compact ? 4 : 8, maxHeight: compact ? 120 : 200, overflowY: 'auto',
            } as any}>
                {assignments.length === 0 ? (
                    <div style={{ color: '#888', fontSize: fs, fontStyle: 'italic' } as any}>
                        无实体分配信息
                    </div>
                ) : assignments.map((a, i) => (
                    <div key={a.node_id || i} style={{
                        display: 'flex', alignItems: 'center', gap: 4,
                        padding: '3px 0', borderBottom: i < assignments.length - 1 ? '1px solid #2a2d3e' : 'none',
                    } as any}>
                        <span style={{ fontSize: fs } as any}>
                            {EXECUTOR_ICONS[a.executor_type] || '\u2022'}
                        </span>
                        <span style={{
                            color: EXECUTOR_COLORS[a.executor_type] || '#ccc',
                            fontWeight: 600, fontSize: fs, minWidth: compact ? 50 : 70,
                        } as any}>
                            {edits[a.node_id || ''] || a.entity_id}
                        </span>
                        <span style={{ color: '#b0b0b0', fontSize: fs, flex: 1 } as any}>
                            {a.task}
                        </span>
                        <span style={{
                            fontSize: compact ? 9 : 10, color: '#666',
                            background: '#252830', borderRadius: 3, padding: '1px 4px',
                        } as any}>
                            {a.action}
                        </span>
                        {/* Reassign button */}
                        {availableEntities && availableEntities.length > 0 && a.node_id && (
                            expandedEdit === a.node_id ? (
                                <select
                                    autoFocus
                                    value={edits[a.node_id] || a.entity_id}
                                    onChange={e => {
                                        const val = e.target.value;
                                        setEdits(prev => val === a.entity_id
                                            ? ((() => { const n = { ...prev }; delete n[a.node_id!]; return n; })())
                                            : { ...prev, [a.node_id!]: val }
                                        );
                                        setExpandedEdit(null);
                                    }}
                                    onBlur={() => setExpandedEdit(null)}
                                    style={{
                                        fontSize: compact ? 9 : 10, background: '#2a2d3e', color: '#e0e0e0',
                                        border: '1px solid #555', borderRadius: 3, padding: '1px 2px',
                                        maxWidth: 80,
                                    } as any}
                                >
                                    {availableEntities.map(eid => (
                                        <option key={eid} value={eid}>{eid}</option>
                                    ))}
                                </select>
                            ) : (
                                <button
                                    onClick={() => setExpandedEdit(a.node_id!)}
                                    style={{
                                        fontSize: compact ? 8 : 9, background: 'none', border: '1px solid #444',
                                        borderRadius: 3, color: '#888', cursor: 'pointer', padding: '1px 4px',
                                    } as any}
                                    title="重新分配实体"
                                >{'\u21C4'}</button>
                            )
                        )}
                    </div>
                ))}
            </div>

            {/* Edit indicator */}
            {hasEdits && (
                <div style={{
                    fontSize: compact ? 9 : 10, color: '#ffcc80', marginBottom: 4,
                    fontStyle: 'italic',
                } as any}>
                    {'\u270E'} 已修改 {Object.keys(edits).length} 项分配
                </div>
            )}

            {/* Action buttons */}
            <div style={{ display: 'flex', gap: 4, justifyContent: 'flex-end', flexWrap: 'wrap' } as any}>
                <button
                    onClick={handleReject}
                    style={{
                        padding: compact ? '2px 8px' : '4px 12px', fontSize: fs, borderRadius: 4, cursor: 'pointer',
                        background: '#2a2d3e', border: '1px solid #555', color: '#ccc',
                    } as any}
                >拒绝</button>
                <button
                    onClick={handleReplan}
                    style={{
                        padding: compact ? '2px 8px' : '4px 12px', fontSize: fs, borderRadius: 4, cursor: 'pointer',
                        background: '#2a2d3e', border: '1px solid #7e57c2', color: '#b39ddb',
                    } as any}
                >重新规划</button>
                <button
                    onClick={handleApprove}
                    style={{
                        padding: compact ? '2px 10px' : '4px 16px', fontSize: fs, borderRadius: 4,
                        cursor: 'pointer', fontWeight: 600,
                        background: '#1565c0', border: '1px solid #1976d2', color: '#fff',
                    } as any}
                >{hasEdits ? '提交修改并执行' : '批准执行'}</button>
            </div>
        </>
    );
}

// ── Nav Assist helpers ──────────────────────────────────────────────────────

const NAV_INTENTS = new Set(['navigation', 'navigate', 'move', 'move_to']);

export function needsNavAssist(directive: HumanDirective): boolean {
    const type = directive.directive_type;
    if (type !== 'task.assist' && type !== 'task_assist') return false;
    const briefing = directive.situation_briefing || {};
    const failingStep = (briefing.failing_step || '').toLowerCase();
    return NAV_INTENTS.has(failingStep);
}

// ── Nav Assist Section ─────────────────────────────────────────────────────

function NavAssistSection({ directive, compact, patrolPointCount, onResponse, onSubmitPatrolPoints }: {
    directive: HumanDirective;
    compact?: boolean;
    patrolPointCount?: number;
    onResponse: (resp: HumanResponsePayload) => void;
    onSubmitPatrolPoints?: () => void;
}): React.ReactElement {
    const fs = compact ? 10 : 12;
    const briefing = directive.situation_briefing || {};
    const entity = briefing.entity || directive.entity_id;
    const zoneId = briefing.task_params?.zone_id || '';
    const hasPoints = (patrolPointCount ?? 0) > 0;

    const handleSkip = () => {
        onResponse({ directive_id: directive.directive_id, decision: 'skip' });
    };

    const handleRetry = () => {
        onResponse({
            directive_id: directive.directive_id,
            decision: 'retry_with_params',
            response_data: { task_id: briefing.task_id || '' },
        });
    };

    return (
        <>
            <div style={{
                background: '#2a1a1a', border: '1px solid #c62828',
                borderRadius: 4, padding: compact ? '4px 6px' : '8px 10px', marginBottom: compact ? 4 : 8,
            } as any}>
                <div style={{ color: '#ef9a9a', fontWeight: 600, fontSize: fs, marginBottom: compact ? 3 : 5 } as any}>
                    {'\u26A0'} {entity} 导航受阻{zoneId ? ` (目标: ${zoneId})` : ''}
                </div>
                {!compact && (
                    <div style={{ color: '#ccc', fontSize: 11, lineHeight: 1.5 } as any}>
                        路径被障碍物阻挡。您可以在地图上点选路径点为机器规划绕行路线，或选择跳过/重试。
                    </div>
                )}
            </div>

            {/* Path planning area */}
            <div style={{
                background: hasPoints ? '#1a2e33' : '#1a3320',
                border: `1px solid ${hasPoints ? '#00838f' : '#2e7d32'}`,
                borderRadius: 4, padding: compact ? '4px 6px' : '8px 10px', marginBottom: compact ? 4 : 8,
            } as any}>
                <div style={{ color: hasPoints ? '#4dd0e1' : '#a5d6a7', fontWeight: 600, fontSize: fs, marginBottom: 2 } as any}>
                    {hasPoints ? `\uD83D\uDDFA\uFE0F 已选择 ${patrolPointCount} 个路径点` : '\uD83D\uDDFA\uFE0F 在地图上点选绕行路径点'}
                </div>
                {!compact && (
                    <div style={{ color: '#ccc', fontSize: 11 } as any}>
                        {hasPoints ? '继续点击地图添加更多点，或提交路径。' : '在地图上依次点击，为机器规划绕过障碍的路线。'}
                    </div>
                )}
            </div>

            <div style={{ display: 'flex', gap: 4, justifyContent: 'flex-end', flexWrap: 'wrap' } as any}>
                <button onClick={handleSkip} style={{
                    padding: compact ? '2px 8px' : '4px 12px', fontSize: fs, borderRadius: 4,
                    cursor: 'pointer', background: '#2a2d3e', border: '1px solid #555', color: '#ccc',
                } as any}>跳过任务</button>
                <button onClick={handleRetry} style={{
                    padding: compact ? '2px 8px' : '4px 12px', fontSize: fs, borderRadius: 4,
                    cursor: 'pointer', background: '#2a2d3e', border: '1px solid #ff9800', color: '#ffcc80',
                } as any}>{'\uD83D\uDD04'} 原路重试</button>
                {onSubmitPatrolPoints && (
                    <button
                        onClick={onSubmitPatrolPoints}
                        disabled={!hasPoints}
                        style={{
                            padding: compact ? '2px 10px' : '4px 16px', fontSize: fs, borderRadius: 4,
                            cursor: hasPoints ? 'pointer' : 'not-allowed', fontWeight: 600,
                            background: hasPoints ? '#1565c0' : '#333',
                            border: `1px solid ${hasPoints ? '#1976d2' : '#444'}`,
                            color: hasPoints ? '#fff' : '#888',
                            opacity: hasPoints ? 1 : 0.6,
                        } as any}
                    >{'\uD83D\uDDFA\uFE0F'} 提交绕行路径{hasPoints ? ` (${patrolPointCount})` : ''}</button>
                )}
            </div>
        </>
    );
}

// ── Scan Params helpers ─────────────────────────────────────────────────────

const SCAN_INTENTS = new Set(['scan', 'scanning', 'area_scan', 'detect', 'reconnaissance']);

export function needsScanParams(directive: HumanDirective): boolean {
    const type = directive.directive_type;
    if (type !== 'task.assist' && type !== 'task_assist') return false;
    const briefing = directive.situation_briefing || {};
    const failingStep = (briefing.failing_step || '').toLowerCase();
    if (failingStep) {
        return SCAN_INTENTS.has(failingStep);
    }
    const intent = (briefing.task_intent || '').toLowerCase();
    const caps: string[] = briefing.required_capabilities || [];
    return SCAN_INTENTS.has(intent) || caps.some(c => SCAN_INTENTS.has(c.toLowerCase()));
}

// ── Scan Params Section ─────────────────────────────────────────────────────

type ScanMode = 'horizontal' | 'serpentine';

function ScanParamsSection({ directive, zones, compact, onResponse }: {
    directive: HumanDirective;
    zones: ZoneInfo[];
    compact?: boolean;
    onResponse: (resp: HumanResponsePayload) => void;
}): React.ReactElement {
    const [mode, setMode] = React.useState<ScanMode>('horizontal');
    const [fov, setFov] = React.useState<string>('180');
    const [pitchFov, setPitchFov] = React.useState<string>('60');
    const [durationSec, setDurationSec] = React.useState<string>('5');
    const [selectedZone, setSelectedZone] = React.useState<string>('');
    const fs = compact ? 10 : 12;

    const briefing = directive.situation_briefing || {};
    const entity = briefing.entity || directive.entity_id;
    const taskId = briefing.task_id || '';
    const existingZone = briefing.task_params?.zone_id || '';

    React.useEffect(() => {
        if (existingZone) setSelectedZone(existingZone);
    }, [existingZone]);

    const handleRetry = () => {
        const scanParams: Record<string, string> = {
            mode,
            fov: fov || '180',
            pitch_fov: pitchFov || '60',
            duration_sec: durationSec || '5',
        };
        const rd: Record<string, any> = {
            task_id: taskId,
            scan_params: scanParams,
        };
        const zoneToSend = selectedZone || existingZone;
        if (zoneToSend) {
            rd.zone_id = zoneToSend;
        }
        onResponse({
            directive_id: directive.directive_id,
            decision: 'retry_with_params',
            response_data: rd,
        });
    };

    const handleSkip = () => {
        onResponse({ directive_id: directive.directive_id, decision: 'skip' });
    };

    const inputStyle = {
        width: '100%', padding: compact ? '3px 6px' : '5px 8px',
        background: '#2a2d3e', color: '#e0e0e0',
        border: '1px solid #555', borderRadius: 3,
        fontSize: fs, boxSizing: 'border-box',
    } as any;

    const labelStyle = {
        color: '#b0b0b0', fontSize: compact ? 9 : 11,
        marginBottom: 2, display: 'block',
    } as any;

    const hasZones = zones.length > 0;

    return (
        <>
            <div style={{
                background: '#1a2a33', border: '1px solid #00838f',
                borderRadius: 4, padding: compact ? '4px 6px' : '8px 10px', marginBottom: compact ? 4 : 8,
            } as any}>
                <div style={{ color: '#4dd0e1', fontWeight: 600, fontSize: fs, marginBottom: compact ? 4 : 6 } as any}>
                    {'\uD83D\uDCE1'} {entity} — 扫描参数配置
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: compact ? 4 : 6 } as any}>
                    {/* zone_id — optional */}
                    <div style={{ gridColumn: '1 / -1' } as any}>
                        <label style={labelStyle}>
                            执行区域 (zone)
                            <span style={{ color: '#666', marginLeft: 4 } as any}>可选</span>
                        </label>
                        {hasZones ? (
                            <select value={selectedZone} onChange={e => setSelectedZone(e.target.value)} style={inputStyle}>
                                <option value="">不指定区域 (使用当前位置)</option>
                                {zones.map(z => (
                                    <option key={z.id} value={z.id}>{z.display_name || z.id}</option>
                                ))}
                            </select>
                        ) : existingZone ? (
                            <div style={{ color: '#a5d6a7', fontSize: fs, padding: '4px 0' } as any}>
                                {existingZone}
                            </div>
                        ) : (
                            <div style={{ color: '#888', fontSize: compact ? 9 : 11, fontStyle: 'italic' } as any}>
                                地图尚未加载区域列表
                            </div>
                        )}
                    </div>
                    {/* mode */}
                    <div>
                        <label style={labelStyle}>扫描模式 (mode)</label>
                        <select value={mode} onChange={e => setMode(e.target.value as ScanMode)} style={inputStyle}>
                            <option value="horizontal">horizontal (左右扫)</option>
                            <option value="serpentine">serpentine (蛇形扫)</option>
                        </select>
                    </div>
                    {/* fov */}
                    <div>
                        <label style={labelStyle}>水平角度 (fov)</label>
                        <input type="number" value={fov} onChange={e => setFov(e.target.value)}
                            placeholder="180" min={1} max={360} step={1} style={inputStyle} />
                    </div>
                    {/* pitch_fov — only for serpentine */}
                    {mode === 'serpentine' && (
                        <div>
                            <label style={labelStyle}>俯仰角度 (pitch_fov)</label>
                            <input type="number" value={pitchFov} onChange={e => setPitchFov(e.target.value)}
                                placeholder="60" min={1} max={180} step={1} style={inputStyle} />
                        </div>
                    )}
                    {/* duration_sec */}
                    <div>
                        <label style={labelStyle}>持续时长 (duration_sec)</label>
                        <input type="number" value={durationSec} onChange={e => setDurationSec(e.target.value)}
                            placeholder="5" min={1} max={300} step={1} style={inputStyle} />
                    </div>
                </div>
            </div>

            <div style={{ display: 'flex', gap: 4, justifyContent: 'flex-end' } as any}>
                <button onClick={handleSkip} style={{
                    padding: compact ? '2px 8px' : '4px 12px', fontSize: fs, borderRadius: 4,
                    cursor: 'pointer', background: '#2a2d3e', border: '1px solid #555', color: '#ccc',
                } as any}>跳过任务</button>
                <button onClick={handleRetry} style={{
                    padding: compact ? '2px 10px' : '4px 16px', fontSize: fs, borderRadius: 4,
                    cursor: 'pointer', fontWeight: 600,
                    background: '#1565c0', border: '1px solid #1976d2', color: '#fff',
                } as any}>{'\uD83D\uDD04'} 提供参数并重试</button>
            </div>
        </>
    );
}

// ── Zone Picker Section ─────────────────────────────────────────────────────

function ZonePickerSection({ directive, zones, compact, onResponse }: {
    directive: HumanDirective;
    zones: ZoneInfo[];
    compact?: boolean;
    onResponse: (resp: HumanResponsePayload) => void;
}): React.ReactElement {
    const [selectedZone, setSelectedZone] = React.useState('');
    const fs = compact ? 10 : 12;
    const hasZones = zones.length > 0;

    const handleSubmit = () => {
        if (!selectedZone) return;
        onResponse({
            directive_id: directive.directive_id,
            decision: 'zone_specified',
            response_data: {
                zone_id: selectedZone,
                task_id: directive.situation_briefing?.task_id,
            },
        });
    };

    const handleSkip = () => {
        onResponse({ directive_id: directive.directive_id, decision: 'skip' });
    };

    return (
        <>
            <div style={{
                background: '#1a2a1e', border: '1px solid #2e5c2e',
                borderRadius: 4, padding: compact ? '4px 6px' : '8px 10px', marginBottom: compact ? 4 : 8,
            } as any}>
                <div style={{ color: '#ffcc80', fontWeight: 600, fontSize: fs, marginBottom: compact ? 3 : 5 } as any}>
                    {'\uD83D\uDCCD'} 未指定区域 — 请为该任务指定执行区域
                </div>
                {hasZones ? (
                    <select
                        value={selectedZone}
                        onChange={e => setSelectedZone(e.target.value)}
                        style={{
                            width: '100%', padding: compact ? '3px 6px' : '5px 8px',
                            background: '#2a2d3e', color: '#e0e0e0',
                            border: `1px solid ${selectedZone ? '#42a5f5' : '#555'}`,
                            borderRadius: 3, fontSize: fs, cursor: 'pointer',
                            boxSizing: 'border-box',
                        } as any}
                    >
                        <option value="" disabled>选择区域…</option>
                        {zones.map(z => (
                            <option key={z.id} value={z.id}>
                                {z.display_name || z.id}
                            </option>
                        ))}
                    </select>
                ) : (
                    <div style={{ color: '#888', fontSize: compact ? 9 : 11, fontStyle: 'italic' } as any}>
                        地图尚未加载区域列表
                    </div>
                )}
            </div>
            <div style={{ display: 'flex', gap: 4, justifyContent: 'flex-end' } as any}>
                <button
                    onClick={handleSkip}
                    style={{
                        padding: compact ? '2px 8px' : '4px 12px', fontSize: fs, borderRadius: 4,
                        cursor: 'pointer', background: '#2a2d3e', border: '1px solid #555', color: '#ccc',
                    } as any}
                >跳过任务</button>
                <button
                    onClick={handleSubmit}
                    disabled={!selectedZone}
                    style={{
                        padding: compact ? '2px 10px' : '4px 16px', fontSize: fs, borderRadius: 4,
                        cursor: selectedZone ? 'pointer' : 'not-allowed', fontWeight: 600,
                        background: selectedZone ? '#1b5e20' : '#333',
                        border: `1px solid ${selectedZone ? '#2e7d32' : '#444'}`,
                        color: selectedZone ? '#a5d6a7' : '#666',
                        opacity: selectedZone ? 1 : 0.6,
                    } as any}
                >{'\uD83D\uDCCD'} 指定区域</button>
            </div>
        </>
    );
}

// ── Main Component ──────────────────────────────────────────────────────────

export function OperatorDirectiveCard({
    directive, compact, patrolPointCount, queueLength, availableEntities, availableZones,
    onResponse, onSubmitPatrolPoints, onDismiss,
}: OperatorDirectiveCardProps): React.ReactElement {
    const urgency = directive.urgency || directive.priority || 'normal';
    const urgencyColor = URGENCY_COLORS[urgency] || '#9e9e9e';
    const icon = directiveIcon(directive.directive_type);
    const label = directiveLabel(directive.directive_type);
    const description = operatorDescription(directive);
    const fs = compact ? 10 : 12;

    return (
        <div style={{ fontSize: fs, color: '#e0e0e0' } as any}>
            {/* Header */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 4, marginBottom: compact ? 4 : 6 } as any}>
                <span style={{ fontSize: compact ? 13 : 16 } as any}>{icon}</span>
                <span style={{ fontWeight: 700, color: urgencyColor, fontSize: compact ? 11 : 13 } as any}>{label}</span>
                {(queueLength ?? 0) > 1 && (
                    <span style={{ fontSize: 9, color: '#ff9800', marginLeft: 2 } as any}>
                        +{(queueLength ?? 1) - 1}
                    </span>
                )}
                <span style={{ fontSize: 9, color: '#888', marginLeft: 'auto' } as any}>
                    {directive.entity_id}
                </span>
                {onDismiss && (
                    <button
                        onClick={onDismiss}
                        style={{
                            background: 'none', border: 'none', color: '#888', cursor: 'pointer',
                            fontSize: 14, padding: 0, lineHeight: 1, marginLeft: 2,
                        } as any}
                        title="最小化"
                    >{'\u2715'}</button>
                )}
            </div>

            {/* Description */}
            <div style={{
                background: '#1e2a3e', borderRadius: 4,
                padding: compact ? '3px 6px' : '6px 8px', marginBottom: compact ? 4 : 8,
                lineHeight: 1.5, fontSize: compact ? 10 : 12,
            } as any}>
                {description}
            </div>

            {/* Recommended action (non-compact only) */}
            {!compact && directive.recommended_action && (
                <div style={{ marginBottom: 6, fontSize: 11 } as any}>
                    <span style={{ color: '#888' } as any}>建议: </span>
                    <span style={{ color: '#a5d6a7', fontStyle: 'italic' } as any}>{directive.recommended_action}</span>
                </div>
            )}

            {/* Constraints (non-compact only) */}
            {!compact && (directive.constraints_reminder?.length || directive.constraints?.length) ? (
                <div style={{ marginBottom: 6 } as any}>
                    {(directive.constraints_reminder || directive.constraints || []).map((c, i) => (
                        <div key={i} style={{ color: '#ffcc80', fontSize: 11 } as any}>{'\u2022'} {c}</div>
                    ))}
                </div>
            ) : null}

            {/* Type-specific interaction */}
            {needsNavAssist(directive) ? (
                <NavAssistSection
                    directive={directive}
                    compact={compact}
                    patrolPointCount={patrolPointCount}
                    onResponse={onResponse}
                    onSubmitPatrolPoints={onSubmitPatrolPoints}
                />
            ) : needsScanParams(directive) ? (
                <ScanParamsSection
                    directive={directive}
                    zones={availableZones || []}
                    compact={compact}
                    onResponse={onResponse}
                />
            ) : needsZonePicker(directive) ? (
                <ZonePickerSection
                    directive={directive}
                    zones={availableZones || []}
                    compact={compact}
                    onResponse={onResponse}
                />
            ) : isBTReviewDirective(directive.directive_type) ? (
                <BTPlanReviewSection
                    directive={directive}
                    compact={compact}
                    availableEntities={availableEntities}
                    onResponse={onResponse}
                />
            ) : isSpatialDirective(directive.directive_type) ? (
                <PathPlanningSection
                    directive={directive}
                    compact={compact}
                    patrolPointCount={patrolPointCount}
                    onResponse={onResponse}
                    onSubmitPatrolPoints={onSubmitPatrolPoints}
                />
            ) : (
                <DecisionSection directive={directive} compact={compact} onResponse={onResponse} />
            )}
        </div>
    );
}
