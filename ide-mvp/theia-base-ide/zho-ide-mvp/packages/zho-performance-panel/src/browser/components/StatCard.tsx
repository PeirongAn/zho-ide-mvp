/**
 * StatCard - 单值统计卡片
 * 用于展示偏差次数、碰撞次数等单一指标
 */

import * as React from 'react';
import { MetricComponentConfig, AlertLevel } from '../../common/protocol';

export interface StatCardProps {
    config: MetricComponentConfig;
    value: number | string;
    subtitle?: string;
    trend?: 'up' | 'down' | 'stable';
    alertLevel?: AlertLevel;
}

export const StatCard: React.FC<StatCardProps> = ({
    config, value, subtitle, trend, alertLevel = 'normal'
}) => {
    const borderColor = alertLevel === 'critical' ? '#ef5350'
        : alertLevel === 'warning' ? '#ffb74d'
        : 'var(--theia-panel-border)';

    const valueColor = alertLevel === 'critical' ? '#ef5350'
        : alertLevel === 'warning' ? '#ffb74d'
        : '#5D6FD4';

    const trendIcon = trend === 'up' ? '\u2191' : trend === 'down' ? '\u2193' : '\u2192';
    const trendColor = trend === 'up' ? '#ef5350' : trend === 'down' ? '#00B05D' : '#888';

    return (
        <div className="perf-card" style={{ borderColor }}>
            <div className="perf-card-header">
                <span className="perf-card-title">{config.title}</span>
            </div>
            <div className="perf-card-body perf-stat-body">
                <div className="perf-stat-value" style={{ color: valueColor }}>
                    {typeof value === 'number' ? value.toLocaleString() : value}
                    {config.unit && <span className="perf-stat-unit">{config.unit}</span>}
                </div>
                <div className="perf-stat-footer">
                    {trend && (
                        <span className="perf-stat-trend" style={{ color: trendColor }}>
                            {trendIcon}
                        </span>
                    )}
                    {subtitle && <span className="perf-stat-subtitle">{subtitle}</span>}
                </div>
            </div>
        </div>
    );
};
