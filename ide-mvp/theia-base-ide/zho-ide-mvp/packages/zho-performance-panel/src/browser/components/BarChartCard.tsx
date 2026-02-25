/**
 * BarChartCard - 柱状对比图
 * 用于多设备/批次对比
 * 基于同事 performance-ui-base-ide 的 Recharts 组件改造
 */

import * as React from 'react';
import {
    BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip,
    Legend, ResponsiveContainer
} from 'recharts';
import { MetricComponentConfig, AlertLevel } from '../../common/protocol';

export interface BarChartCardProps {
    config: MetricComponentConfig;
    data: Array<{ label: string; value: number; value2?: number }>;
    alertLevel?: AlertLevel;
}

const COLORS = ['#5D6FD4', '#1B1B1B'];

export const BarChartCard: React.FC<BarChartCardProps> = ({ config, data, alertLevel = 'normal' }) => {
    const borderColor = alertLevel === 'critical' ? '#ef5350'
        : alertLevel === 'warning' ? '#ffb74d'
        : 'var(--theia-panel-border)';

    return (
        <div className="perf-card" style={{ borderColor }}>
            <div className="perf-card-header">
                <span className="perf-card-title">{config.title}</span>
                {config.unit && <span className="perf-card-unit">单位: {config.unit}</span>}
            </div>
            <div className="perf-card-body">
                <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={data}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#888888" strokeOpacity={0.3} />
                        <XAxis
                            dataKey="label"
                            tick={{ fill: 'var(--theia-foreground)', fontSize: 10, opacity: 0.7 }}
                            tickLine={false}
                        />
                        <YAxis
                            tick={{ fill: 'var(--theia-foreground)', fontSize: 10, opacity: 0.7 }}
                            tickLine={false}
                        />
                        <Tooltip
                            contentStyle={{
                                backgroundColor: 'var(--theia-editorWidget-background)',
                                border: '1px solid var(--theia-panel-border)',
                                borderRadius: 4,
                                fontSize: 11,
                            }}
                        />
                        <Legend wrapperStyle={{ fontSize: 11 }} />
                        <Bar
                            dataKey="value"
                            fill={COLORS[0]}
                            radius={[2, 2, 0, 0]}
                            name={config.params?.legend1 || '值1'}
                        />
                        {data.some(d => d.value2 !== undefined) && (
                            <Bar
                                dataKey="value2"
                                fill={COLORS[1]}
                                opacity={0.6}
                                radius={[2, 2, 0, 0]}
                                name={config.params?.legend2 || '值2'}
                            />
                        )}
                    </BarChart>
                </ResponsiveContainer>
            </div>
        </div>
    );
};
