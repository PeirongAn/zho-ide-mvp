/**
 * HeatMap - 区域覆盖热力图
 * 用于展示搜索覆盖等空间分布数据
 * 使用纯 CSS grid 实现（不依赖额外库）
 */

import * as React from 'react';
import { MetricComponentConfig, AlertLevel } from '../../common/protocol';

export interface HeatMapProps {
    config: MetricComponentConfig;
    /** 二维数据矩阵 rows x cols，值 0-1 表示覆盖度 */
    data: number[][];
    alertLevel?: AlertLevel;
}

function valueToColor(v: number): string {
    if (v >= 0.8) return '#00B05D';       // 高覆盖 — 绿
    if (v >= 0.5) return '#FFD54F';       // 中覆盖 — 黄
    if (v > 0) return '#FF6B35';          // 低覆盖 — 橙
    return 'var(--theia-input-background)'; // 未覆盖
}

export const HeatMap: React.FC<HeatMapProps> = ({ config, data, alertLevel = 'normal' }) => {
    const borderColor = alertLevel === 'critical' ? '#ef5350'
        : alertLevel === 'warning' ? '#ffb74d'
        : 'var(--theia-panel-border)';

    const rows = data.length || 0;
    const cols = data[0]?.length || 0;

    return (
        <div className="perf-card" style={{ borderColor }}>
            <div className="perf-card-header">
                <span className="perf-card-title">{config.title}</span>
            </div>
            <div className="perf-card-body perf-heatmap-body">
                <div
                    className="perf-heatmap-grid"
                    style={{
                        gridTemplateColumns: `repeat(${cols}, 1fr)`,
                        gridTemplateRows: `repeat(${rows}, 1fr)`,
                    }}
                >
                    {data.map((row, ri) =>
                        row.map((val, ci) => (
                            <div
                                key={`${ri}-${ci}`}
                                className="perf-heatmap-cell"
                                style={{ backgroundColor: valueToColor(val) }}
                                title={`(${ri},${ci}): ${(val * 100).toFixed(0)}%`}
                            />
                        ))
                    )}
                </div>
                {/* 图例 */}
                <div className="perf-heatmap-legend">
                    <span>0%</span>
                    <div className="perf-heatmap-legend-bar" />
                    <span>100%</span>
                </div>
            </div>
        </div>
    );
};
