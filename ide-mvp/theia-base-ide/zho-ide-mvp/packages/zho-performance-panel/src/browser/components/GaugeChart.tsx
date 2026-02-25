/**
 * GaugeChart - 仪表盘
 * 用于展示负载率、电量等有范围的指标
 */

import * as React from 'react';
import { RadialBarChart, RadialBar, ResponsiveContainer } from 'recharts';
import { MetricComponentConfig, AlertLevel } from '../../common/protocol';

export interface GaugeChartProps {
    config: MetricComponentConfig;
    value: number;       // 0-100
    min?: number;
    max?: number;
    alertLevel?: AlertLevel;
}

export const GaugeChart: React.FC<GaugeChartProps> = ({
    config, value, min = 0, max = 100, alertLevel = 'normal'
}) => {
    const borderColor = alertLevel === 'critical' ? '#ef5350'
        : alertLevel === 'warning' ? '#ffb74d'
        : 'var(--theia-panel-border)';

    const percentage = ((value - min) / (max - min)) * 100;
    const fillColor = percentage > 80 ? '#ef5350'
        : percentage > 60 ? '#ffb74d'
        : '#00B05D';

    const data = [{ name: config.title, value: percentage, fill: fillColor }];

    return (
        <div className="perf-card" style={{ borderColor }}>
            <div className="perf-card-header">
                <span className="perf-card-title">{config.title}</span>
            </div>
            <div className="perf-card-body" style={{ position: 'relative' }}>
                <ResponsiveContainer width="100%" height="100%">
                    <RadialBarChart
                        cx="50%" cy="70%"
                        innerRadius="55%" outerRadius="85%"
                        barSize={14}
                        data={data}
                        startAngle={180}
                        endAngle={0}
                    >
                        <RadialBar
                            background={{ fill: 'var(--theia-input-background)' }}
                            dataKey="value"
                            cornerRadius={6}
                        />
                    </RadialBarChart>
                </ResponsiveContainer>
                <div className="perf-gauge-center">
                    <span className="perf-gauge-value">{value.toFixed(1)}</span>
                    <span className="perf-gauge-unit">{config.unit || ''}</span>
                </div>
            </div>
        </div>
    );
};
