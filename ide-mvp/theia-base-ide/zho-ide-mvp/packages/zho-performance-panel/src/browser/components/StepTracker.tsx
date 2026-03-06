/**
 * StepTracker - 步骤进度指示器
 * 用于展示计划执行步骤的完成进度
 */

import * as React from 'react';
import { MetricComponentConfig, AlertLevel } from '../../common/protocol';

export interface StepTrackerProps {
    config: MetricComponentConfig;
    currentStep: number;
    totalSteps: number;
    stepLabels?: string[];
    alertLevel?: AlertLevel;
}

export const StepTracker: React.FC<StepTrackerProps> = ({
    config, currentStep, totalSteps, stepLabels, alertLevel = 'normal'
}) => {
    const borderColor = alertLevel === 'critical' ? '#ef5350'
        : alertLevel === 'warning' ? '#ffb74d'
        : 'var(--theia-panel-border)';

    const progress = totalSteps > 0 ? (currentStep / totalSteps) * 100 : 0;

    return (
        <div className="perf-card" style={{ borderColor }}>
            <div className="perf-card-header">
                <span className="perf-card-title">{config.title}</span>
                <span className="perf-card-unit">Step {currentStep}/{totalSteps}</span>
            </div>
            <div className="perf-card-body perf-steps-body">
                {/* 进度条 */}
                <div className="perf-step-progress-bar">
                    <div
                        className="perf-step-progress-fill"
                        style={{ width: `${progress}%` }}
                    />
                </div>
                {/* 步骤点 */}
                <div className="perf-step-dots">
                    {Array.from({ length: totalSteps }, (_, i) => {
                        const stepNum = i + 1;
                        const status = stepNum < currentStep ? 'done'
                            : stepNum === currentStep ? (currentStep >= totalSteps ? 'done' : 'active')
                            : 'pending';
                        return (
                            <div key={i} className={`perf-step-dot ${status}`} title={stepLabels?.[i] || `Step ${stepNum}`}>
                                <div className="perf-step-circle">
                                    {status === 'done' ? '\u2713' : stepNum}
                                </div>
                                {stepLabels?.[i] && (
                                    <div className="perf-step-label">{stepLabels[i]}</div>
                                )}
                            </div>
                        );
                    })}
                </div>
            </div>
        </div>
    );
};
