/**
 * PlanExpectationView — "上帝视角"方案预期与执行追踪组件
 *
 * 展示方案概览、执行者预期、任务时间线，支持实时对比预期 vs 实际。
 */

import * as React from 'react';
import type {
    PlanExpectation,
    EntityExpectation,
    TaskExpectation,
    PlanPhase,
} from 'zho-core/lib/common/plan-expectation';

export interface PlanExpectationViewProps {
    expectation: PlanExpectation;
}

const PHASE_LABELS: Record<PlanPhase, string> = {
    generated: '方案已生成',
    approved: '已批准',
    executing: '执行中',
    completed: '已完成',
};

function riskLabel(score: number): { text: string; cls: string } {
    if (score <= 0.2) return { text: '低', cls: 'pe-risk-low' };
    if (score <= 0.5) return { text: '中', cls: 'pe-risk-mid' };
    return { text: '高', cls: 'pe-risk-high' };
}

function formatDuration(sec: number): string {
    if (sec < 60) return `${Math.round(sec)}s`;
    const m = Math.floor(sec / 60);
    const s = Math.round(sec % 60);
    return s > 0 ? `${m}m${s}s` : `${m}m`;
}

function formatDistance(m: number): string {
    if (m < 1000) return `${Math.round(m)}m`;
    return `${(m / 1000).toFixed(1)}km`;
}

function taskStatusLabel(status: string): { text: string; cls: string } {
    switch (status) {
        case 'completed': return { text: '完成', cls: 'pe-task-completed' };
        case 'running': return { text: '执行中', cls: 'pe-task-running' };
        case 'failed': return { text: '失败', cls: 'pe-task-failed' };
        default: return { text: '待执行', cls: 'pe-task-pending' };
    }
}

const PlanOverview: React.FC<{ exp: PlanExpectation }> = ({ exp }) => {
    const risk = riskLabel(exp.overallRiskScore);
    return (
        <div className="pe-overview">
            <div className="pe-overview-title">方案预期</div>
            <div className="pe-overview-phase">
                <span className={`pe-phase-badge pe-phase-${exp.phase}`}>
                    {PHASE_LABELS[exp.phase]}
                </span>
            </div>
            <div className="pe-overview-stats">
                <div className="pe-stat-item">
                    <span className="pe-stat-label">预估总时长</span>
                    <span className="pe-stat-value">{formatDuration(exp.totalEstimatedDurationSec)}</span>
                </div>
                <div className="pe-stat-item">
                    <span className="pe-stat-label">风险等级</span>
                    <span className={`pe-stat-value ${risk.cls}`}>{risk.text}</span>
                </div>
                <div className="pe-stat-item">
                    <span className="pe-stat-label">任务数</span>
                    <span className="pe-stat-value">{exp.machineTaskCount}机 / {exp.humanTaskCount}人</span>
                </div>
            </div>
        </div>
    );
};

const EntityCard: React.FC<{ entity: EntityExpectation }> = ({ entity }) => {
    const risk = riskLabel(entity.riskScore);
    const usedCaps = entity.capabilityMatch.filter(c => c.used);
    return (
        <div className="pe-entity-card">
            <div className="pe-entity-header">
                <span className="pe-entity-name">{entity.entityName}</span>
                <span className={`pe-entity-risk ${risk.cls}`}>风险: {risk.text}</span>
            </div>
            <div className="pe-entity-metrics">
                <div className="pe-metric">
                    <span className="pe-metric-label">任务</span>
                    <span className="pe-metric-value">{entity.assignedTaskCount}个</span>
                </div>
                <div className="pe-metric">
                    <span className="pe-metric-label">距离</span>
                    <span className="pe-metric-value">{formatDistance(entity.totalDistanceM)}</span>
                </div>
                <div className="pe-metric">
                    <span className="pe-metric-label">预计耗时</span>
                    <span className="pe-metric-value">{formatDuration(entity.estimatedTotalDurationSec)}</span>
                </div>
                <div className="pe-metric">
                    <span className="pe-metric-label">电量消耗</span>
                    <span className={`pe-metric-value ${entity.batteryConsumptionPct > 80 ? 'pe-warn' : ''}`}>
                        ~{entity.batteryConsumptionPct}%
                    </span>
                </div>
                <div className="pe-metric">
                    <span className="pe-metric-label">当前电量</span>
                    <span className="pe-metric-value">{entity.currentBattery}%</span>
                </div>
            </div>
            {usedCaps.length > 0 && (
                <div className="pe-entity-caps">
                    {usedCaps.map(cap => (
                        <span key={cap.id} className="pe-cap-tag">
                            {cap.name}
                            <span
                                className="pe-cap-reliability"
                                style={{ color: cap.reliability >= 0.8 ? '#00B05D' : cap.reliability >= 0.5 ? '#ffb74d' : '#ef5350' }}
                            >
                                {(cap.reliability * 100).toFixed(0)}%
                            </span>
                        </span>
                    ))}
                </div>
            )}
        </div>
    );
};

const TaskTimeline: React.FC<{ tasks: TaskExpectation[]; totalDuration: number }> = ({ tasks, totalDuration }) => {
    const machineTasks = tasks.filter(t => t.executorType === 'machine');
    if (machineTasks.length === 0) return null;

    return (
        <div className="pe-timeline">
            <div className="pe-timeline-title">任务时间线</div>
            {machineTasks.map(task => {
                const pct = totalDuration > 0 ? (task.calculatedEstimatedSec / totalDuration) * 100 : 50;
                const { text, cls } = taskStatusLabel(task.status);
                const hasActual = task.actualDurationSec !== undefined && task.actualDurationSec > 0;
                const actualPct = hasActual && totalDuration > 0
                    ? (task.actualDurationSec! / totalDuration) * 100
                    : 0;

                return (
                    <div key={task.taskId} className="pe-timeline-row">
                        <div className="pe-timeline-label">
                            <span className="pe-timeline-name" title={task.taskName}>{task.taskName}</span>
                            <span className={`pe-timeline-status ${cls}`}>{text}</span>
                        </div>
                        <div className="pe-timeline-bar-container">
                            <div
                                className="pe-timeline-bar pe-bar-expected"
                                style={{ width: `${Math.min(100, pct)}%` }}
                                title={`预期: ${formatDuration(task.calculatedEstimatedSec)}`}
                            />
                            {hasActual && (
                                <div
                                    className={`pe-timeline-bar pe-bar-actual ${actualPct > pct * 1.5 ? 'pe-bar-over' : ''}`}
                                    style={{ width: `${Math.min(100, actualPct)}%` }}
                                    title={`实际: ${formatDuration(task.actualDurationSec!)}`}
                                />
                            )}
                        </div>
                        <div className="pe-timeline-duration">
                            {hasActual
                                ? `${formatDuration(task.actualDurationSec!)} / ${formatDuration(task.calculatedEstimatedSec)}`
                                : formatDuration(task.calculatedEstimatedSec)
                            }
                        </div>
                    </div>
                );
            })}
        </div>
    );
};

export const PlanExpectationView: React.FC<PlanExpectationViewProps> = ({ expectation }) => {
    return (
        <div className="pe-container">
            <PlanOverview exp={expectation} />
            {expectation.entityExpectations.length > 0 && (
                <div className="pe-entities-section">
                    <div className="pe-section-title">执行者预期</div>
                    {expectation.entityExpectations.map(entity => (
                        <EntityCard key={entity.entityId} entity={entity} />
                    ))}
                </div>
            )}
            <TaskTimeline
                tasks={expectation.taskExpectations}
                totalDuration={expectation.totalEstimatedDurationSec}
            />
        </div>
    );
};
