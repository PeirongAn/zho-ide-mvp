/**
 * LineChartCard - 折线趋势图
 * 用于展示电量、速度、偏差等时间序列数据
 * 基于同事 performance-ui-base-ide 的 Recharts 组件改造
 */

import * as React from 'react';
import {
    Line, XAxis, YAxis, CartesianGrid, Tooltip,
    Legend, ResponsiveContainer, ComposedChart
} from 'recharts';
import { MetricComponentConfig, AlertLevel } from '../../common/protocol';

export interface LineChartCardProps {
    config: MetricComponentConfig;
    data: Array<{ label: string; value: number; value2?: number }>;
    alertLevel?: AlertLevel;
}

const COLORS = ['#5D6FD4', '#00B05D', '#FF6B35', '#E040FB'];

export const LineChartCard: React.FC<LineChartCardProps> = ({ config, data, alertLevel = 'normal' }) => {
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
                    <ComposedChart data={data}>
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
                        <Line
                            type="monotone"
                            dataKey="value"
                            stroke={COLORS[0]}
                            strokeWidth={2}
                            dot={{ r: 3, fill: COLORS[0] }}
                            activeDot={{ r: 5 }}
                            name={config.params?.legend1 || '值1'}
                        />
                        {data.some(d => d.value2 !== undefined) && (
                            <Line
                                type="monotone"
                                dataKey="value2"
                                stroke={COLORS[1]}
                                strokeWidth={2}
                                dot={{ r: 3, fill: COLORS[1] }}
                                activeDot={{ r: 5 }}
                                name={config.params?.legend2 || '值2'}
                            />
                        )}
                    </ComposedChart>
                </ResponsiveContainer>
            </div>
        </div>
    );
};
