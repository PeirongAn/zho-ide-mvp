/**
 * DashboardLayout - 动态仪表盘布局容器
 *
 * 根据 DashboardConfig 渲染对应的网格布局和组件
 * 支持设计文档中的 5 种布局模式：grid-2x2, grid-2x3, grid-3x3, single-focus, summary
 */

import * as React from 'react';
import {
    DashboardConfig,
    MetricComponentConfig,
    AlertLevel,
} from '../../common/protocol';
import { LineChartCard } from './LineChartCard';
import { BarChartCard } from './BarChartCard';
import { ProgressRing } from './ProgressRing';
import { StepTracker } from './StepTracker';
import { StatCard } from './StatCard';
import { PieChartCard } from './PieChartCard';
import { HeatMap } from './HeatMap';
import { Countdown } from './Countdown';
import { GaugeChart } from './GaugeChart';

/** 每个组件的运行时数据 */
export interface ComponentData {
    metricId: string;
    // 通用数据字段 — 各组件按需取用
    value?: number;
    value2?: number;
    series?: Array<{ label: string; value: number; value2?: number }>;
    pieData?: Array<{ name: string; value: number }>;
    heatmapData?: number[][];
    currentStep?: number;
    totalSteps?: number;
    stepLabels?: string[];
    remainingSeconds?: number;
    subtitle?: string;
    trend?: 'up' | 'down' | 'stable';
    alertLevel?: AlertLevel;
}

export interface DashboardLayoutProps {
    config: DashboardConfig;
    dataMap: Map<string, ComponentData>;
}

/** 布局模式对应的 CSS grid class */
const LAYOUT_CLASS: Record<string, string> = {
    'grid-2x2': 'perf-grid perf-grid-2x2',
    'grid-2x3': 'perf-grid perf-grid-2x3',
    'grid-3x3': 'perf-grid perf-grid-3x3',
    'single-focus': 'perf-grid perf-grid-single',
    'summary': 'perf-grid perf-grid-summary',
};

/**
 * 根据组件配置和数据，渲染对应的图表组件
 */
function renderComponent(comp: MetricComponentConfig, data: ComponentData | undefined): React.ReactNode {
    const alertLevel = data?.alertLevel || 'normal';
    const defaultSeries = data?.series || [];
    const defaultValue = data?.value ?? 0;

    switch (comp.type) {
        case 'LineChart':
            return <LineChartCard config={comp} data={defaultSeries} alertLevel={alertLevel} />;

        case 'BarChart':
            return <BarChartCard config={comp} data={defaultSeries} alertLevel={alertLevel} />;

        case 'ProgressRing':
            return <ProgressRing config={comp} value={defaultValue} alertLevel={alertLevel} />;

        case 'StepTracker':
            return (
                <StepTracker
                    config={comp}
                    currentStep={data?.currentStep ?? 0}
                    totalSteps={data?.totalSteps ?? 5}
                    stepLabels={data?.stepLabels}
                    alertLevel={alertLevel}
                />
            );

        case 'StatCard':
            return (
                <StatCard
                    config={comp}
                    value={defaultValue}
                    subtitle={data?.subtitle}
                    trend={data?.trend}
                    alertLevel={alertLevel}
                />
            );

        case 'PieChart':
            return (
                <PieChartCard
                    config={comp}
                    data={data?.pieData || [{ name: '成功', value: 80 }, { name: '失败', value: 20 }]}
                    alertLevel={alertLevel}
                />
            );

        case 'HeatMap':
            return (
                <HeatMap
                    config={comp}
                    data={data?.heatmapData || [[0]]}
                    alertLevel={alertLevel}
                />
            );

        case 'Countdown':
            return (
                <Countdown
                    config={comp}
                    remainingSeconds={data?.remainingSeconds ?? 0}
                    alertLevel={alertLevel}
                />
            );

        case 'GaugeChart':
            return (
                <GaugeChart
                    config={comp}
                    value={defaultValue}
                    min={comp.params?.min ?? 0}
                    max={comp.params?.max ?? 100}
                    alertLevel={alertLevel}
                />
            );

        default:
            return (
                <div className="perf-card">
                    <div className="perf-card-header">
                        <span className="perf-card-title">{comp.title}</span>
                    </div>
                    <div className="perf-card-body perf-stat-body">
                        <div style={{ color: '#888', fontSize: 12 }}>
                            未知组件类型: {comp.type}
                        </div>
                    </div>
                </div>
            );
    }
}

export const DashboardLayout: React.FC<DashboardLayoutProps> = ({ config, dataMap }) => {
    const layoutClass = LAYOUT_CLASS[config.layout] || LAYOUT_CLASS['grid-2x2'];

    return (
        <div className="perf-dashboard">
            {/* 任务标题 */}
            {config.taskName && (
                <div className="perf-dashboard-header">
                    <span className="perf-dashboard-task">{config.taskName}</span>
                    {config.taskId && (
                        <span className="perf-dashboard-id">{config.taskId}</span>
                    )}
                </div>
            )}
            {/* 网格布局 */}
            <div className={layoutClass}>
                {config.components.map(comp => (
                    <div key={comp.id} className="perf-grid-item">
                        {renderComponent(comp, dataMap.get(comp.id))}
                    </div>
                ))}
            </div>
        </div>
    );
};
