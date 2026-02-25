/**
 * Countdown - ETA 倒计时
 * 用于展示预计剩余时间
 */

import * as React from 'react';
import { MetricComponentConfig, AlertLevel } from '../../common/protocol';

export interface CountdownProps {
    config: MetricComponentConfig;
    /** 剩余秒数 */
    remainingSeconds: number;
    alertLevel?: AlertLevel;
}

function formatCountdown(seconds: number): { mm: string; ss: string } {
    const mins = Math.floor(seconds / 60);
    const secs = Math.floor(seconds % 60);
    return {
        mm: String(mins).padStart(2, '0'),
        ss: String(secs).padStart(2, '0'),
    };
}

export const Countdown: React.FC<CountdownProps> = ({
    config, remainingSeconds, alertLevel = 'normal'
}) => {
    const borderColor = alertLevel === 'critical' ? '#ef5350'
        : alertLevel === 'warning' ? '#ffb74d'
        : 'var(--theia-panel-border)';

    const { mm, ss } = formatCountdown(Math.max(0, remainingSeconds));

    const isUrgent = remainingSeconds < 30;

    return (
        <div className="perf-card" style={{ borderColor }}>
            <div className="perf-card-header">
                <span className="perf-card-title">{config.title}</span>
            </div>
            <div className="perf-card-body perf-countdown-body">
                <div className={`perf-countdown-display ${isUrgent ? 'urgent' : ''}`}>
                    <span className="perf-countdown-digits">{mm}</span>
                    <span className="perf-countdown-sep">:</span>
                    <span className="perf-countdown-digits">{ss}</span>
                </div>
                <div className="perf-countdown-label">
                    {remainingSeconds > 0 ? 'ETA 预计剩余' : '已完成'}
                </div>
            </div>
        </div>
    );
};
