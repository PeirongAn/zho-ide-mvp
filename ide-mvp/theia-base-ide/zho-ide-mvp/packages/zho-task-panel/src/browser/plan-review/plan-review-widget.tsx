/**
 * Plan Review Widget - 计划审批 UI
 */

import * as React from 'react';

// ===== 类型定义 =====

interface AtomicAction {
    seq: number;
    type: string;
    targetEntity: string;
    params: Record<string, any>;
    expectedDuration: number;
}

interface ConstraintCheck {
    name: string;
    passed: boolean;
    message: string;
    severity: 'INFO' | 'WARNING' | 'CRITICAL';
}

interface ProposedPlanView {
    id: string;
    missionGoalId: string;
    confidence: number;
    steps: AtomicAction[];
    constraints: ConstraintCheck[];
    estimatedDuration: number;
    estimatedEnergyCost: number;
    state: string;
    createdAt: number;
}

interface PlanReviewWidgetProps {
    plan: ProposedPlanView | null;
    onApprove: (planId: string) => void;
    onModify: (planId: string, params: Record<string, any>) => void;
    onReject: (planId: string, reason: string) => void;
}

// ===== 辅助函数 =====

function formatDuration(ms: number): string {
    if (ms < 1000) return `${ms}ms`;
    if (ms < 60000) return `${(ms / 1000).toFixed(1)}s`;
    return `${(ms / 60000).toFixed(1)}min`;
}

function getSeverityColor(severity: string): string {
    switch (severity) {
        case 'CRITICAL': return '#ef5350';
        case 'WARNING': return '#ff9800';
        case 'INFO': return '#4caf50';
        default: return '#888';
    }
}

function getActionIcon(type: string): string {
    switch (type) {
        case 'MOVE': return '\u2192';      // →
        case 'SCAN': return '\u25CE';      // ◎
        case 'WAIT': return '\u23F8';      // ⏸
        case 'TAKEOFF': return '\u2191';   // ↑
        case 'LAND': return '\u2193';      // ↓
        case 'PICK': return '\u2702';      // ✂
        case 'DROP': return '\u2B07';      // ⬇
        default: return '\u25CF';           // ●
    }
}

// ===== 子组件 =====

function ConfidenceBadge({ confidence }: { confidence: number }): React.ReactElement {
    const percent = (confidence * 100).toFixed(0);
    const color = confidence >= 0.8 ? '#4caf50' : confidence >= 0.5 ? '#ff9800' : '#ef5350';

    return (
        <span style={{
            display: 'inline-block',
            padding: '2px 8px',
            borderRadius: '12px',
            backgroundColor: color,
            color: 'white',
            fontSize: '12px',
            fontWeight: 'bold',
        }}>
            {percent}%
        </span>
    );
}

function ConstraintBadges({ constraints }: { constraints: ConstraintCheck[] }): React.ReactElement {
    const criticals = constraints.filter(c => !c.passed && c.severity === 'CRITICAL');
    const warnings = constraints.filter(c => c.severity === 'WARNING');
    const passed = constraints.filter(c => c.passed && c.severity === 'INFO');

    return (
        <div className="constraint-badges" style={{ margin: '8px 0' }}>
            {criticals.map((c, i) => (
                <div key={`c-${i}`} style={{ color: getSeverityColor(c.severity), fontSize: '12px', padding: '2px 0' }}>
                    {'✗'} {c.message}
                </div>
            ))}
            {warnings.map((c, i) => (
                <div key={`w-${i}`} style={{ color: getSeverityColor(c.severity), fontSize: '12px', padding: '2px 0' }}>
                    {'⚠'} {c.message}
                </div>
            ))}
            {passed.length > 0 && (
                <div style={{ color: getSeverityColor('INFO'), fontSize: '12px', padding: '2px 0' }}>
                    {'✓'} {passed.length} checks passed
                </div>
            )}
        </div>
    );
}

function PlanTimeline({ steps }: { steps: AtomicAction[] }): React.ReactElement {
    return (
        <div className="plan-timeline" style={{ margin: '8px 0' }}>
            {steps.map((step, index) => (
                <div key={index} style={{
                    display: 'flex',
                    alignItems: 'center',
                    padding: '4px 0',
                    borderLeft: '2px solid var(--theia-foreground, #ccc)',
                    paddingLeft: '12px',
                    marginLeft: '8px',
                }}>
                    <span style={{ marginRight: '8px', fontSize: '14px' }}>
                        {getActionIcon(step.type)}
                    </span>
                    <span style={{ flex: 1, fontSize: '12px' }}>
                        <strong>{step.type}</strong> {step.targetEntity}
                        {Object.keys(step.params).length > 0 && (
                            <span style={{ color: 'var(--theia-descriptionForeground, #888)', marginLeft: '4px' }}>
                                ({Object.entries(step.params).map(([k, v]) => `${k}=${v}`).join(', ')})
                            </span>
                        )}
                    </span>
                    <span style={{ fontSize: '11px', color: 'var(--theia-descriptionForeground, #888)' }}>
                        {formatDuration(step.expectedDuration)}
                    </span>
                </div>
            ))}
        </div>
    );
}

// ===== 主组件 =====

export function PlanReviewPanel(props: PlanReviewWidgetProps): React.ReactElement {
    const { plan, onApprove, onModify, onReject } = props;
    const [rejectReason, setRejectReason] = React.useState('');

    if (!plan) {
        return (
            <div style={{ padding: '16px', textAlign: 'center', color: 'var(--theia-descriptionForeground, #888)' }}>
                No plan pending for review
            </div>
        );
    }

    const hasCritical = plan.constraints.some(c => !c.passed && c.severity === 'CRITICAL');

    return (
        <div className="plan-review" style={{ padding: '12px', fontSize: '13px' }}>
            {/* Header */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
                <h4 style={{ margin: 0 }}>Plan Review</h4>
                <ConfidenceBadge confidence={plan.confidence} />
            </div>

            {/* Plan Info */}
            <div style={{ marginBottom: '8px', fontSize: '12px', color: 'var(--theia-descriptionForeground, #888)' }}>
                ID: {plan.id} | Steps: {plan.steps.length} |
                Duration: {formatDuration(plan.estimatedDuration)} |
                Energy: {(plan.estimatedEnergyCost * 100).toFixed(0)}%
            </div>

            {/* Constraints */}
            <div style={{ marginBottom: '8px' }}>
                <strong>Constraint Checks</strong>
                <ConstraintBadges constraints={plan.constraints} />
            </div>

            {/* Timeline */}
            <div style={{ marginBottom: '12px' }}>
                <strong>Action Steps</strong>
                <PlanTimeline steps={plan.steps} />
            </div>

            {/* Action Buttons */}
            <div style={{ display: 'flex', gap: '8px', marginTop: '12px' }}>
                <button
                    onClick={() => onApprove(plan.id)}
                    disabled={hasCritical}
                    style={{
                        flex: 1,
                        padding: '8px',
                        backgroundColor: hasCritical ? '#555' : '#4caf50',
                        color: 'white',
                        border: 'none',
                        borderRadius: '4px',
                        cursor: hasCritical ? 'not-allowed' : 'pointer',
                    }}
                >
                    Approve
                </button>

                <button
                    onClick={() => onModify(plan.id, {})}
                    style={{
                        flex: 1,
                        padding: '8px',
                        backgroundColor: '#ff9800',
                        color: 'white',
                        border: 'none',
                        borderRadius: '4px',
                        cursor: 'pointer',
                    }}
                >
                    Modify
                </button>

                <button
                    onClick={() => onReject(plan.id, rejectReason || 'Rejected by operator')}
                    style={{
                        flex: 1,
                        padding: '8px',
                        backgroundColor: '#ef5350',
                        color: 'white',
                        border: 'none',
                        borderRadius: '4px',
                        cursor: 'pointer',
                    }}
                >
                    Reject
                </button>
            </div>

            {/* Reject Reason Input */}
            <input
                type="text"
                placeholder="Rejection reason (optional)..."
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                style={{
                    width: '100%',
                    marginTop: '8px',
                    padding: '6px',
                    boxSizing: 'border-box',
                    border: '1px solid var(--theia-input-border, #444)',
                    backgroundColor: 'var(--theia-input-background, #1e1e1e)',
                    color: 'var(--theia-input-foreground, #ccc)',
                    borderRadius: '4px',
                    fontSize: '12px',
                }}
            />
        </div>
    );
}
