/**
 * bt-node-types.tsx — 自定义 ReactFlow 节点组件
 *
 * 根据 BTNode.type 渲染不同样式:
 *   Composite (sequence/selector/parallel) — 圆角矩形
 *   Decorator (condition/repeat/timeout/inverter) — 菱形轮廓
 *   Leaf (action/wait/humanGate) — 实心矩形
 *
 * 执行状态视觉反馈:
 *   idle    — 灰色边框，静态
 *   running — 蓝色脉冲呼吸动画 + 进度条（action 节点）
 *   success — 绿色背景渐变 + 勾号
 *   failure — 红色闪烁 + 叉号
 */

import * as React from 'react';
import { Handle, Position, type NodeProps, type NodeTypes } from '@xyflow/react';
import {
    NODE_TYPE_META,
    STATUS_META,
    EXECUTOR_TYPE_META,
    getNodeCategory,
    type BTNodeType,
    type BTNodeStatus,
    type ExecutorType,
} from './bt-schema';

interface BTNodeData {
    id: string;
    type: BTNodeType;
    name: string;
    description?: string;
    status: BTNodeStatus;
    executorType?: ExecutorType;
    executorId?: string;
    action?: string;
    gateDescription?: string;
    condition?: any;
    abortMode?: string;
    children?: string[];
    failureReason?: string;
    startedAt?: number;
    estimatedDurationSec?: number;
    [key: string]: any;
}

const STATUS_ICON: Record<BTNodeStatus, string> = {
    idle: '',
    running: '',
    success: '\u2714',
    failure: '\u2718',
    waiting_params: '\u270F',
};

const SKILL_ICON: Record<string, string> = {
    navigate: '\u2794',
    move: '\u2794',
    scan: '\uD83D\uDCE1',
    detect: '\uD83C\uDFAF',
    patrol: '\uD83D\uDD04',
    follow_by_path: '\u27A1',
    follow_path: '\u27A1',
    disarm: '\uD83D\uDCA3',
    wait: '\u23F8',
};

function ProgressBar({ startedAt, estimatedDurationSec }: { startedAt: number; estimatedDurationSec: number }): React.ReactElement | null {
    const [progress, setProgress] = React.useState(0);

    React.useEffect(() => {
        const interval = setInterval(() => {
            const elapsed = (Date.now() - startedAt) / 1000;
            setProgress(Math.min(1, elapsed / Math.max(1, estimatedDurationSec)));
        }, 500);
        return () => clearInterval(interval);
    }, [startedAt, estimatedDurationSec]);

    const pct = Math.round(progress * 100);
    const barColor = progress >= 1 ? '#ffa726' : '#42a5f5';

    return (
        <div style={{ marginTop: 4 } as any}>
            <div style={{
                height: 3, borderRadius: 2, background: '#333',
                overflow: 'hidden', position: 'relative',
            } as any}>
                <div style={{
                    height: '100%', width: `${pct}%`,
                    background: barColor,
                    borderRadius: 2,
                    transition: 'width 0.5s linear',
                } as any} />
            </div>
            <div style={{ fontSize: '9px', color: '#aaa', textAlign: 'right', marginTop: 1 } as any}>
                {pct}%{progress >= 1 ? ' (超时)' : ''}
            </div>
        </div>
    );
}

function HumanGateCountdown({ timeoutSec, startedAt }: { timeoutSec: number; startedAt?: number }): React.ReactElement | null {
    const [remaining, setRemaining] = React.useState(timeoutSec);

    React.useEffect(() => {
        const start = startedAt || Date.now();
        const interval = setInterval(() => {
            const elapsed = (Date.now() - start) / 1000;
            setRemaining(Math.max(0, timeoutSec - elapsed));
        }, 500);
        return () => clearInterval(interval);
    }, [timeoutSec, startedAt]);

    if (remaining <= 0) return <span style={{ fontSize: 9, color: '#ef5350' } as any}> 已超时</span>;
    return (
        <span style={{ fontSize: 9, color: remaining < 10 ? '#ef5350' : '#aaa', marginLeft: 4 } as any}>
            {Math.ceil(remaining)}s
        </span>
    );
}

function BTNodeComponent({ data, selected }: NodeProps): React.ReactElement {
    const nodeData = data as unknown as BTNodeData;
    const typeMeta = NODE_TYPE_META[nodeData.type] || { label: nodeData.type, icon: 'codicon-question', category: 'leaf', color: '#9e9e9e' };
    const statusMeta = STATUS_META[nodeData.status] || STATUS_META.idle;
    const category = getNodeCategory(nodeData.type);
    const isRunning = nodeData.status === 'running';
    const isSuccess = nodeData.status === 'success';
    const isFailure = nodeData.status === 'failure';
    const isWaitingParams = nodeData.status === 'waiting_params';

    const borderColor = statusMeta.color;
    const baseBg = category === 'composite' ? '#2a2d3e' : category === 'decorator' ? '#2d2a3e' : '#1e2a3e';
    const bgColor = isSuccess ? '#1b3a1b' : isFailure ? '#3a1b1b' : baseBg;

    const containerStyle: any = {
        border: `2px solid ${borderColor}`,
        borderRadius: category === 'decorator' ? '2px' : '8px',
        background: bgColor,
        padding: '8px 12px',
        minWidth: 160,
        maxWidth: 220,
        color: '#e0e0e0',
        fontSize: '12px',
        fontFamily: 'var(--theia-ui-font-family, sans-serif)',
        boxShadow: isRunning || isWaitingParams
            ? `0 0 12px ${borderColor}, 0 0 4px ${borderColor}`
            : selected ? `0 0 8px ${borderColor}` : 'none',
        transform: category === 'decorator' ? 'rotate(0deg)' : undefined,
        position: 'relative',
        animation: isRunning ? 'bt-pulse 1.8s ease-in-out infinite'
            : isWaitingParams ? 'bt-pulse 2.5s ease-in-out infinite'
            : isFailure ? 'bt-shake 0.4s ease-in-out' : undefined,
        transition: 'background 0.4s ease, border-color 0.3s ease, box-shadow 0.3s ease',
    };

    const headerStyle: any = {
        display: 'flex',
        alignItems: 'center',
        gap: '6px',
        marginBottom: '4px',
    };

    const typeTagStyle: any = {
        background: typeMeta.color,
        color: '#fff',
        borderRadius: '3px',
        padding: '1px 5px',
        fontSize: '10px',
        fontWeight: 600,
    };

    const statusDotStyle: any = {
        width: 8,
        height: 8,
        borderRadius: '50%',
        background: statusMeta.color,
        flexShrink: 0,
        animation: isRunning ? 'bt-dot-blink 1s ease-in-out infinite' : undefined,
    };

    const statusIcon = STATUS_ICON[nodeData.status];

    const showProgress = isRunning && nodeData.type === 'action' && nodeData.startedAt && nodeData.estimatedDurationSec;

    return (
        <div style={containerStyle}>
            <Handle type="target" position={Position.Top} style={{ background: '#555' } as any} />

            <div style={headerStyle}>
                <span style={statusDotStyle} title={statusMeta.label} />
                <span style={typeTagStyle}>{typeMeta.label}</span>
                <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontWeight: 600 } as any}>
                    {nodeData.name}
                </span>
                {statusIcon && (
                    <span style={{
                        fontSize: '14px', fontWeight: 700, flexShrink: 0,
                        color: isSuccess ? '#66bb6a' : '#ef5350',
                    } as any}>{statusIcon}</span>
                )}
            </div>

            {nodeData.executorType && (
                <div style={{ fontSize: '10px', color: EXECUTOR_TYPE_META[nodeData.executorType]?.color || '#aaa', marginBottom: 2 } as any}>
                    {EXECUTOR_TYPE_META[nodeData.executorType]?.label} · {nodeData.executorId || ''}
                </div>
            )}

            {/* intent supersedes action for HMTA-generated BTs; show both if present */}
            {(nodeData.intent || nodeData.action) && (
                <div style={{ fontSize: '10px', color: '#90caf9', display: 'flex', alignItems: 'center', gap: 3 } as any}>
                    {SKILL_ICON[(nodeData.intent || nodeData.action || '').toLowerCase()] && (
                        <span>{SKILL_ICON[(nodeData.intent || nodeData.action || '').toLowerCase()]}</span>
                    )}
                    <span>{nodeData.intent || nodeData.action}</span>
                </div>
            )}

            {/* entity assignment from HMTA LangGraph output + allocation score */}
            {nodeData.entity && nodeData.entity !== nodeData.executorId && (
                <div style={{ fontSize: '10px', color: '#80cbc4', display: 'flex', alignItems: 'center', gap: 4 } as any}>
                    <span>{'\u2192'} {nodeData.entity}</span>
                    {nodeData.allocation_score !== undefined && (
                        <span style={{
                            fontSize: 9, padding: '0 4px', borderRadius: 3,
                            background: nodeData.allocation_score > 0.7 ? '#1b5e20' : nodeData.allocation_score > 0.4 ? '#e65100' : '#b71c1c',
                            color: '#fff',
                        } as any} title={nodeData.allocation_breakdown ? JSON.stringify(nodeData.allocation_breakdown) : undefined}>
                            {nodeData.allocation_score.toFixed(2)}
                        </span>
                    )}
                </div>
            )}

            {/* Intervention state markers */}
            {nodeData.intervention_state === 'paused' && (
                <div style={{ fontSize: '10px', color: '#ffb74d', display: 'flex', alignItems: 'center', gap: 3, marginTop: 2 } as any}>
                    <span className="codicon codicon-debug-pause" style={{ fontSize: 10 } as any} />
                    已暂停
                </div>
            )}
            {nodeData.intervention_state === 'takeover' && (
                <div style={{ fontSize: '10px', color: '#e040fb', display: 'flex', alignItems: 'center', gap: 3, marginTop: 2 } as any}>
                    <span className="codicon codicon-person" style={{ fontSize: 10 } as any} />
                    人工接管
                </div>
            )}

            {/* parallel policy (wait_all / wait_any) */}
            {nodeData.type === 'parallel' && nodeData.policy && (
                <div style={{ fontSize: '10px', color: '#80deea' } as any}>
                    {nodeData.policy === 'wait_all' ? 'ALL' : nodeData.policy === 'wait_any' ? 'ANY' : nodeData.policy}
                </div>
            )}

            {nodeData.type === 'condition' && (nodeData.condition || nodeData.key) && (
                <div style={{ fontSize: '10px', color: '#ffcc80' } as any}>
                    {/* HMTA ZenohCondition: key + expected fields */}
                    {nodeData.key
                        ? <span>{nodeData.key}{nodeData.expected !== undefined ? ` = ${JSON.stringify(nodeData.expected)}` : ''}</span>
                        : formatCondition(nodeData.condition)
                    }
                    {nodeData.abortMode && nodeData.abortMode !== 'none' && (
                        <span style={{ color: '#ef5350', marginLeft: 4 } as any}>{'\u26A1'}{nodeData.abortMode}</span>
                    )}
                </div>
            )}

            {nodeData.type === 'humanGate' && (
                <div style={{ fontSize: '10px', color: isRunning ? '#ffab40' : '#ff7043' } as any}>
                    {isRunning ? '\u{1F6A8} ' : '\u{1F9D1} '}{nodeData.gateDescription || '\u7B49\u5F85\u4EBA\u5DE5\u5BA1\u6279'}
                    {nodeData.options && Array.isArray(nodeData.options) && nodeData.options.length > 0 && (
                        <div style={{ marginTop: 3, display: 'flex', flexWrap: 'wrap', gap: 3 } as any}>
                            {nodeData.options.map((opt: string, i: number) => (
                                <span key={i} style={{
                                    fontSize: 9, padding: '1px 5px', borderRadius: 3,
                                    background: '#2a2a3e', border: '1px solid #555', color: '#bbb',
                                } as any}>{opt}</span>
                            ))}
                        </div>
                    )}
                    {isRunning && nodeData.timeout_sec && (
                        <HumanGateCountdown timeoutSec={nodeData.timeout_sec} startedAt={nodeData.startedAt} />
                    )}
                </div>
            )}

            {nodeData.type === 'precondition' && (
                <div style={{ fontSize: '10px', color: '#ce93d8' } as any}>
                    <span className="codicon codicon-shield" style={{ fontSize: 10, marginRight: 3 } as any} />
                    {nodeData.intent || nodeData.action || 'precondition'}
                    {nodeData.entity && <span style={{ color: '#80cbc4', marginLeft: 4 } as any}>{nodeData.entity}</span>}
                </div>
            )}

            {isWaitingParams && (
                <div style={{ fontSize: '10px', color: '#e65100', display: 'flex', alignItems: 'center', gap: 3, marginTop: 2 } as any}>
                    <span className="codicon codicon-edit" style={{ fontSize: 10 } as any} />
                    等待参数输入
                    {nodeData.feedback && (
                        <span style={{ fontSize: 9, color: '#ffb74d', marginLeft: 2 } as any}>
                            ({typeof nodeData.feedback === 'string' ? nodeData.feedback.substring(0, 30) : ''})
                        </span>
                    )}
                </div>
            )}

            {showProgress && (
                <ProgressBar startedAt={nodeData.startedAt!} estimatedDurationSec={nodeData.estimatedDurationSec!} />
            )}

            {nodeData.failureReason && isFailure && (
                <div style={{ fontSize: '9px', color: '#ef5350', marginTop: 2 } as any} title={nodeData.failureReason}>
                    {'\u2716'} {nodeData.failureReason.substring(0, 40)}
                </div>
            )}

            {(nodeData.children?.length ?? 0) > 0 && (
                <Handle type="source" position={Position.Bottom} style={{ background: '#555' } as any} />
            )}
        </div>
    );
}

function formatCondition(cond: any): string {
    if (!cond) return '';
    if (cond.expression) return cond.expression;
    const entity = cond.entityId || '?';
    const op = cond.operator || 'eq';
    const val = cond.value ?? '?';
    const opSymbol: Record<string, string> = { eq: '==', neq: '!=', gt: '>', lt: '<', in_range: '∈range' };
    return `${entity}.${cond.type === 'entity_position' ? 'pos' : 'state'} ${opSymbol[op] || op} ${val}`;
}

export const btNodeTypes: NodeTypes = {
    btNode: BTNodeComponent,
} as unknown as NodeTypes;
