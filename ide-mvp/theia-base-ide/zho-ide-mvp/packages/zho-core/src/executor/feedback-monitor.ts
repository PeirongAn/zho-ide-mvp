/**
 * Feedback Monitor - 执行反馈监控
 *
 * 订阅设备反馈，将实际状态与计划预期进行比对
 */

import { injectable, inject, optional } from '@theia/core/shared/inversify';
import { Emitter, Event } from '@theia/core/lib/common';
import { ZenohClient } from '../zenoh/client';

// ===== 类型定义 =====

export interface GeoPoint {
    x: number;
    y: number;
    z: number;
}

export type FeedbackStatus = 'ON_TRACK' | 'MINOR_DEVIATION' | 'MAJOR_DEVIATION' | 'ANOMALY';

export interface FeedbackReport {
    planId: string;
    stepSeq: number;
    entityId: string;
    actualPose: GeoPoint;
    expectedPose: GeoPoint;
    deviation: number;
    timeDeviation: number;
    status: FeedbackStatus;
    timestamp: number;
}

@injectable()
export class FeedbackMonitor {

    /** 当前监控的计划 ID */
    protected activePlanId: string | null = null;
    /** 预期位姿表 (步骤序号 → 预期位姿) */
    protected expectedPoses: Map<number, GeoPoint> = new Map();
    /** 预期时间表 (步骤序号 → 预期完成时间) */
    protected expectedTimes: Map<number, number> = new Map();
    /** 收集的反馈 */
    protected feedbackHistory: FeedbackReport[] = [];

    // 事件
    protected readonly onFeedbackEmitter = new Emitter<FeedbackReport>();
    readonly onFeedback: Event<FeedbackReport> = this.onFeedbackEmitter.event;

    @inject(ZenohClient) @optional()
    protected zenohClient?: ZenohClient;

    /**
     * 开始监控计划执行
     */
    async startMonitoring(
        planId: string,
        expectations: Array<{
            stepSeq: number;
            expectedPose?: GeoPoint;
            expectedCompletionTime?: number;
        }>
    ): Promise<void> {
        this.activePlanId = planId;
        this.feedbackHistory = [];
        this.expectedPoses.clear();
        this.expectedTimes.clear();

        // 设置预期值
        for (const exp of expectations) {
            if (exp.expectedPose) {
                this.expectedPoses.set(exp.stepSeq, exp.expectedPose);
            }
            if (exp.expectedCompletionTime) {
                this.expectedTimes.set(exp.stepSeq, exp.expectedCompletionTime);
            }
        }

        // 订阅设备反馈
        if (this.zenohClient?.isConnected()) {
            await this.zenohClient.subscribe(
                `zho/plan/${planId}/feedback`,
                (data) => this.handleFeedback(data)
            );

            // 也订阅通用设备反馈
            await this.zenohClient.subscribe(
                'zho/device/*/feedback',
                (data, keyexpr) => this.handleDeviceFeedback(data, keyexpr)
            );
        }

        console.log(`[FeedbackMonitor] Monitoring plan ${planId} with ${expectations.length} checkpoints`);
    }

    /**
     * 停止监控
     */
    stopMonitoring(): void {
        this.activePlanId = null;
        this.expectedPoses.clear();
        this.expectedTimes.clear();
        console.log('[FeedbackMonitor] Monitoring stopped');
    }

    /**
     * 手动提交反馈（用于测试或外部源）
     */
    submitFeedback(report: FeedbackReport): void {
        this.processFeedback(report);
    }

    /**
     * 获取反馈历史
     */
    getFeedbackHistory(): FeedbackReport[] {
        return [...this.feedbackHistory];
    }

    /**
     * 获取最新一条反馈
     */
    getLatestFeedback(): FeedbackReport | undefined {
        return this.feedbackHistory[this.feedbackHistory.length - 1];
    }

    // ===== 私有方法 =====

    /**
     * 处理来自 Zenoh 的计划反馈
     */
    protected handleFeedback(data: Uint8Array): void {
        try {
            const json = new TextDecoder().decode(data);
            const report = JSON.parse(json) as FeedbackReport;
            this.processFeedback(report);
        } catch (error) {
            console.warn('[FeedbackMonitor] Failed to parse feedback:', error);
        }
    }

    /**
     * 处理来自设备的通用反馈
     */
    protected handleDeviceFeedback(data: Uint8Array, keyexpr: string): void {
        if (!this.activePlanId) return;

        try {
            const json = new TextDecoder().decode(data);
            const deviceData = JSON.parse(json);

            // 提取设备 ID
            const parts = keyexpr.split('/');
            const entityId = parts.length >= 4 ? parts[2] : 'unknown';

            // 如果设备数据包含位姿，构建反馈报告
            if (deviceData.pose) {
                const report = this.buildFeedbackFromDevice(entityId, deviceData);
                if (report) {
                    this.processFeedback(report);
                }
            }
        } catch (error) {
            // 静默处理
        }
    }

    /**
     * 从设备数据构建反馈报告
     */
    protected buildFeedbackFromDevice(
        entityId: string,
        deviceData: any
    ): FeedbackReport | null {
        if (!this.activePlanId) return null;

        const actualPose: GeoPoint = {
            x: deviceData.pose?.x || 0,
            y: deviceData.pose?.y || 0,
            z: deviceData.pose?.z || 0,
        };

        // 找到最近的预期位姿
        let closestStep = -1;
        let minDistance = Infinity;
        for (const [stepSeq, expectedPose] of this.expectedPoses) {
            const dist = this.calculateDistance(actualPose, expectedPose);
            if (dist < minDistance) {
                minDistance = dist;
                closestStep = stepSeq;
            }
        }

        if (closestStep < 0) return null;

        const expectedPose = this.expectedPoses.get(closestStep)!;
        const deviation = this.calculateDistance(actualPose, expectedPose);

        // 计算时间偏差
        const expectedTime = this.expectedTimes.get(closestStep);
        const timeDeviation = expectedTime ? Date.now() - expectedTime : 0;

        return {
            planId: this.activePlanId,
            stepSeq: closestStep,
            entityId,
            actualPose,
            expectedPose,
            deviation,
            timeDeviation,
            status: this.classifyDeviation(deviation, timeDeviation),
            timestamp: Date.now(),
        };
    }

    /**
     * 处理反馈报告
     */
    protected processFeedback(report: FeedbackReport): void {
        this.feedbackHistory.push(report);

        // 限制历史大小
        if (this.feedbackHistory.length > 1000) {
            this.feedbackHistory = this.feedbackHistory.slice(-500);
        }

        this.onFeedbackEmitter.fire(report);
    }

    /**
     * 计算两点间距离
     */
    protected calculateDistance(a: GeoPoint, b: GeoPoint): number {
        return Math.sqrt(
            Math.pow(a.x - b.x, 2) +
            Math.pow(a.y - b.y, 2) +
            Math.pow(a.z - b.z, 2)
        );
    }

    /**
     * 分类偏差等级
     */
    protected classifyDeviation(distance: number, timeDev: number): FeedbackStatus {
        if (distance > 10 || Math.abs(timeDev) > 30000) return 'ANOMALY';
        if (distance > 5 || Math.abs(timeDev) > 15000) return 'MAJOR_DEVIATION';
        if (distance > 2 || Math.abs(timeDev) > 5000) return 'MINOR_DEVIATION';
        return 'ON_TRACK';
    }

    dispose(): void {
        this.stopMonitoring();
        this.onFeedbackEmitter.dispose();
    }
}
