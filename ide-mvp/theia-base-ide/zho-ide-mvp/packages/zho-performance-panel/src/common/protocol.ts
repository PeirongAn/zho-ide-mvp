/**
 * 绩效评估面板通用协议定义
 *
 * 对应设计文档 Module 5: 绩效评估面板
 */

export const PERFORMANCE_PANEL_ID = 'zho-performance-panel';
export const PERFORMANCE_PANEL_LABEL = '绩效评估';

// ===== 指标组件类型 =====

/** 仪表盘支持的 9 种可视化组件类型 */
export type MetricComponentType =
    | 'ProgressRing'    // 环形进度 — 覆盖率/完成度
    | 'LineChart'       // 折线趋势 — 电量/速度/偏差
    | 'BarChart'        // 柱状对比 — 多设备/批次
    | 'StepTracker'     // 步骤进度 — 计划执行步骤
    | 'StatCard'        // 单值指标 — 偏差次数/碰撞
    | 'HeatMap'         // 区域覆盖 — 搜索覆盖热力图
    | 'Countdown'       // ETA 倒计时
    | 'GaugeChart'      // 仪表盘 — 负载率/电量
    | 'PieChart';       // 饼图分布 — 任务成功率

/** 仪表盘布局模式 */
export type DashboardLayout =
    | 'grid-2x2'
    | 'grid-2x3'
    | 'grid-3x3'
    | 'single-focus'
    | 'summary';

/** 单个指标组件的配置 */
export interface MetricComponentConfig {
    id: string;
    type: MetricComponentType;
    title: string;
    /** Zenoh topic 用于实时数据订阅 */
    zenohTopic?: string;
    /** 单位 */
    unit?: string;
    /** 阈值 — 用于颜色报警 */
    thresholds?: {
        warning: number;
        critical: number;
    };
    /** 附加参数 */
    params?: Record<string, any>;
}

/** 仪表盘整体配置 */
export interface DashboardConfig {
    layout: DashboardLayout;
    components: MetricComponentConfig[];
    taskId?: string;
    taskName?: string;
    autoRefreshMs?: number;
}

/** 指标数据点 */
export interface MetricDataPoint {
    timestamp: number;
    value: number;
    label?: string;
}

/** 带时间序列的指标数据 */
export interface TimeSeriesData {
    metricId: string;
    points: MetricDataPoint[];
}

/** 组件级别的报警状态 */
export type AlertLevel = 'normal' | 'warning' | 'critical';

// ===== 反馈提交 =====

export interface FeedbackSubmission {
    taskContextId: string;
    entityId: string;
    score: number;
    tags: string[];
    comment?: string;
}

// ===== 命令定义 =====

export const PerformancePanelCommands = {
    TOGGLE: {
        id: 'zho.performancePanel.toggle',
        label: '切换绩效面板'
    },
    REFRESH: {
        id: 'zho.performancePanel.refresh',
        label: '刷新仪表盘'
    }
};
