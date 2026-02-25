/**
 * PieChartCard - 饼图分布
 * 用于展示任务成功率、状态分布等
 */

import * as React from 'react';
import { PieChart, Pie, Cell, ResponsiveContainer, Tooltip, Legend } from 'recharts';
import { MetricComponentConfig, AlertLevel } from '../../common/protocol';

export interface PieChartCardProps {
    config: MetricComponentConfig;
    data: Array<{ name: string; value: number }>;
    alertLevel?: AlertLevel;
}

const COLORS = ['#5D6FD4', '#00B05D', '#FF6B35', '#E040FB', '#FFD54F', '#4DB6AC'];

export const PieChartCard: React.FC<PieChartCardProps> = ({ config, data, alertLevel = 'normal' }) => {
    const borderColor = alertLevel === 'critical' ? '#ef5350'
        : alertLevel === 'warning' ? '#ffb74d'
        : 'var(--theia-panel-border)';

    return (
        <div className="perf-card" style={{ borderColor }}>
            <div className="perf-card-header">
                <span className="perf-card-title">{config.title}</span>
            </div>
            <div className="perf-card-body">
                <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                        <Pie
                            data={data}
                            cx="50%" cy="50%"
                            innerRadius="40%"
                            outerRadius="70%"
                            paddingAngle={2}
                            dataKey="value"
                        >
                            {data.map((_entry, index) => (
                                <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
                            ))}
                        </Pie>
                        <Tooltip
                            contentStyle={{
                                backgroundColor: 'var(--theia-editorWidget-background)',
                                border: '1px solid var(--theia-panel-border)',
                                borderRadius: 4,
                                fontSize: 11,
                            }}
                        />
                        <Legend wrapperStyle={{ fontSize: 11 }} />
                    </PieChart>
                </ResponsiveContainer>
            </div>
        </div>
    );
};
