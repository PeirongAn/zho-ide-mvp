/**
 * ProgressRing - 环形进度指标
 * 用于展示覆盖率、完成度等百分比指标
 */

import * as React from 'react';
import { RadialBarChart, RadialBar, ResponsiveContainer } from 'recharts';
import { MetricComponentConfig, AlertLevel } from '../../common/protocol';

export interface ProgressRingProps {
    config: MetricComponentConfig;
    value: number;       // 0-100
    alertLevel?: AlertLevel;
}

export const ProgressRing: React.FC<ProgressRingProps> = ({ config, value, alertLevel = 'normal' }) => {
    const borderColor = alertLevel === 'critical' ? '#ef5350'
        : alertLevel === 'warning' ? '#ffb74d'
        : 'var(--theia-panel-border)';

    const fillColor = alertLevel === 'critical' ? '#ef5350'
        : alertLevel === 'warning' ? '#ffb74d'
        : '#5D6FD4';

    const data = [{ name: config.title, value, fill: fillColor }];

    return (
        <div className="perf-card" style={{ borderColor }}>
            <div className="perf-card-header">
                <span className="perf-card-title">{config.title}</span>
            </div>
            <div className="perf-card-body" style={{ position: 'relative' }}>
                <ResponsiveContainer width="100%" height="100%">
                    <RadialBarChart
                        cx="50%" cy="50%"
                        innerRadius="60%" outerRadius="90%"
                        barSize={12}
                        data={data}
                        startAngle={90}
                        endAngle={-270}
                    >
                        <RadialBar
                            background={{ fill: 'var(--theia-input-background)' }}
                            dataKey="value"
                            cornerRadius={6}
                        />
                    </RadialBarChart>
                </ResponsiveContainer>
                <div className="perf-ring-center">
                    <span className="perf-ring-value">{value.toFixed(0)}</span>
                    <span className="perf-ring-unit">{config.unit || '%'}</span>
                </div>
            </div>
        </div>
    );
};
