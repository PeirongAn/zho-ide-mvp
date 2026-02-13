/**
 * Deviation Detector - 偏差检测算法
 *
 * 分析 FeedbackReport 流，检测执行偏差并触发告警
 */

import { injectable } from '@theia/core/shared/inversify';
import { Emitter, Event } from '@theia/core/lib/common';

// ===== 类型定义 =====

export type FeedbackStatus = 'ON_TRACK' | 'MINOR_DEVIATION' | 'MAJOR_DEVIATION' | 'ANOMALY';

export interface FeedbackReport {
    planId: string;
    stepSeq: number;
    entityId: string;
    deviation: number;
    timeDeviation: number;
    status: FeedbackStatus;
    timestamp: number;
}

export type DeviationLevel = 'NONE' | 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';

export interface DeviationAlert {
    planId: string;
    entityId: string;
    level: DeviationLevel;
    positionDeviation: number;
    timeDeviation: number;
    consecutiveAlerts: number;
    shouldReplan: boolean;
    message: string;
    timestamp: number;
}

/**
 * 偏差检测配置
 */
export interface DeviationDetectorConfig {
    /** 位置偏差阈值 (米) */
    positionThresholds: {
        low: number;
        medium: number;
        high: number;
        critical: number;
    };
    /** 时间偏差阈值 (ms) */
    timeThresholds: {
        low: number;
        medium: number;
        high: number;
        critical: number;
    };
    /** 连续告警次数触发重规划 */
    consecutiveAlertsForReplan: number;
    /** 检测窗口大小 (保留多少条反馈用于分析) */
    windowSize: number;
}

const DEFAULT_CONFIG: DeviationDetectorConfig = {
    positionThresholds: {
        low: 1,       // 1m
        medium: 3,    // 3m
        high: 5,      // 5m
        critical: 10, // 10m
    },
    timeThresholds: {
        low: 3000,        // 3s
        medium: 10000,    // 10s
        high: 20000,      // 20s
        critical: 60000,  // 60s
    },
    consecutiveAlertsForReplan: 3,
    windowSize: 50,
};

@injectable()
export class DeviationDetector {

    protected config: DeviationDetectorConfig = { ...DEFAULT_CONFIG };

    /** 反馈窗口 (按实体分组) */
    protected feedbackWindows: Map<string, FeedbackReport[]> = new Map();
    /** 连续高级告警计数 */
    protected consecutiveHighAlerts: Map<string, number> = new Map();

    // 事件
    protected readonly onDeviationAlertEmitter = new Emitter<DeviationAlert>();
    readonly onDeviationAlert: Event<DeviationAlert> = this.onDeviationAlertEmitter.event;

    /**
     * 分析一条反馈报告
     */
    analyze(feedback: FeedbackReport): DeviationAlert | null {
        const key = `${feedback.planId}:${feedback.entityId}`;

        // 更新窗口
        let window = this.feedbackWindows.get(key);
        if (!window) {
            window = [];
            this.feedbackWindows.set(key, window);
        }
        window.push(feedback);
        if (window.length > this.config.windowSize) {
            window.shift();
        }

        // 判断偏差等级
        const posLevel = this.classifyPosition(feedback.deviation);
        const timeLevel = this.classifyTime(Math.abs(feedback.timeDeviation));
        const overallLevel = this.maxLevel(posLevel, timeLevel);

        // 如果无偏差，重置计数
        if (overallLevel === 'NONE' || overallLevel === 'LOW') {
            this.consecutiveHighAlerts.set(key, 0);
            return null;
        }

        // 更新连续告警计数
        const prevCount = this.consecutiveHighAlerts.get(key) || 0;
        const newCount = prevCount + 1;
        this.consecutiveHighAlerts.set(key, newCount);

        // 构建告警
        const shouldReplan = overallLevel === 'CRITICAL' ||
            (overallLevel === 'HIGH' && newCount >= this.config.consecutiveAlertsForReplan);

        const alert: DeviationAlert = {
            planId: feedback.planId,
            entityId: feedback.entityId,
            level: overallLevel,
            positionDeviation: feedback.deviation,
            timeDeviation: feedback.timeDeviation,
            consecutiveAlerts: newCount,
            shouldReplan,
            message: this.buildMessage(overallLevel, feedback, newCount, shouldReplan),
            timestamp: Date.now(),
        };

        this.onDeviationAlertEmitter.fire(alert);
        return alert;
    }

    /**
     * 批量分析
     */
    analyzeBatch(feedbacks: FeedbackReport[]): DeviationAlert[] {
        const alerts: DeviationAlert[] = [];
        for (const fb of feedbacks) {
            const alert = this.analyze(fb);
            if (alert) {
                alerts.push(alert);
            }
        }
        return alerts;
    }

    /**
     * 重置检测状态
     */
    reset(planId?: string): void {
        if (planId) {
            // 清除特定计划的数据
            for (const key of this.feedbackWindows.keys()) {
                if (key.startsWith(planId)) {
                    this.feedbackWindows.delete(key);
                    this.consecutiveHighAlerts.delete(key);
                }
            }
        } else {
            this.feedbackWindows.clear();
            this.consecutiveHighAlerts.clear();
        }
    }

    /**
     * 获取实体的偏差趋势
     */
    getTrend(planId: string, entityId: string): {
        samples: number;
        avgDeviation: number;
        maxDeviation: number;
        increasing: boolean;
    } {
        const key = `${planId}:${entityId}`;
        const window = this.feedbackWindows.get(key) || [];

        if (window.length === 0) {
            return { samples: 0, avgDeviation: 0, maxDeviation: 0, increasing: false };
        }

        const deviations = window.map(f => f.deviation);
        const avg = deviations.reduce((a, b) => a + b, 0) / deviations.length;
        const max = Math.max(...deviations);

        // 判断趋势（后半段均值 vs 前半段均值）
        const mid = Math.floor(deviations.length / 2);
        const firstHalf = deviations.slice(0, mid);
        const secondHalf = deviations.slice(mid);
        const firstAvg = firstHalf.reduce((a, b) => a + b, 0) / (firstHalf.length || 1);
        const secondAvg = secondHalf.reduce((a, b) => a + b, 0) / (secondHalf.length || 1);

        return {
            samples: window.length,
            avgDeviation: avg,
            maxDeviation: max,
            increasing: secondAvg > firstAvg * 1.2,
        };
    }

    // ===== 私有方法 =====

    protected classifyPosition(deviation: number): DeviationLevel {
        const t = this.config.positionThresholds;
        if (deviation >= t.critical) return 'CRITICAL';
        if (deviation >= t.high) return 'HIGH';
        if (deviation >= t.medium) return 'MEDIUM';
        if (deviation >= t.low) return 'LOW';
        return 'NONE';
    }

    protected classifyTime(absTimeDev: number): DeviationLevel {
        const t = this.config.timeThresholds;
        if (absTimeDev >= t.critical) return 'CRITICAL';
        if (absTimeDev >= t.high) return 'HIGH';
        if (absTimeDev >= t.medium) return 'MEDIUM';
        if (absTimeDev >= t.low) return 'LOW';
        return 'NONE';
    }

    protected maxLevel(a: DeviationLevel, b: DeviationLevel): DeviationLevel {
        const order: DeviationLevel[] = ['NONE', 'LOW', 'MEDIUM', 'HIGH', 'CRITICAL'];
        return order[Math.max(order.indexOf(a), order.indexOf(b))];
    }

    protected buildMessage(
        level: DeviationLevel,
        feedback: FeedbackReport,
        consecutive: number,
        shouldReplan: boolean
    ): string {
        const parts = [
            `[${level}] ${feedback.entityId}:`,
            `position deviation ${feedback.deviation.toFixed(1)}m,`,
            `time deviation ${(feedback.timeDeviation / 1000).toFixed(1)}s`,
        ];

        if (consecutive > 1) {
            parts.push(`(${consecutive} consecutive alerts)`);
        }

        if (shouldReplan) {
            parts.push('-> REPLAN TRIGGERED');
        }

        return parts.join(' ');
    }

    setConfig(config: Partial<DeviationDetectorConfig>): void {
        this.config = { ...this.config, ...config };
    }

    dispose(): void {
        this.onDeviationAlertEmitter.dispose();
    }
}
