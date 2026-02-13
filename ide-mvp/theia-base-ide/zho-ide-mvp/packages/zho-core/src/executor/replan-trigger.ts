/**
 * Replan Trigger - 重规划触发器
 *
 * 当偏差检测器判断需要重规划时，触发 Coze Workflow 重规划流程
 */

import { injectable, inject, optional } from '@theia/core/shared/inversify';
import { Emitter, Event } from '@theia/core/lib/common';
import { ZenohClient } from '../zenoh/client';
import { DeviationAlert, FeedbackReport } from './deviation-detector';

// ===== 类型定义 =====

export interface ReplanRequest {
    planId: string;
    reason: string;
    failedStepSeq: number;
    triggerAlert: DeviationAlert;
    timestamp: number;
}

export interface ReplanEvent {
    type: 'replan_requested' | 'replan_started' | 'replan_completed' | 'replan_failed';
    planId: string;
    request?: ReplanRequest;
    message?: string;
}

@injectable()
export class ReplanTrigger {

    /** 重规划冷却时间 (ms) - 避免频繁触发 */
    protected cooldownMs: number = 10000;
    /** 上次触发时间 */
    protected lastTriggerTime: Map<string, number> = new Map();
    /** 重规划历史 */
    protected replanHistory: ReplanRequest[] = [];

    // 事件
    protected readonly onReplanEventEmitter = new Emitter<ReplanEvent>();
    readonly onReplanEvent: Event<ReplanEvent> = this.onReplanEventEmitter.event;

    @inject(ZenohClient) @optional()
    protected zenohClient?: ZenohClient;

    /**
     * 处理偏差告警，决定是否触发重规划
     */
    async handleAlert(alert: DeviationAlert): Promise<boolean> {
        if (!alert.shouldReplan) {
            return false;
        }

        // 冷却检查
        const lastTime = this.lastTriggerTime.get(alert.planId) || 0;
        if (Date.now() - lastTime < this.cooldownMs) {
            console.log(`[ReplanTrigger] Cooldown active for plan ${alert.planId}, skipping`);
            return false;
        }

        return this.triggerReplan(alert);
    }

    /**
     * 触发重规划
     */
    async triggerReplan(alert: DeviationAlert): Promise<boolean> {
        const request: ReplanRequest = {
            planId: alert.planId,
            reason: alert.message,
            failedStepSeq: 0, // 由偏差检测器提供
            triggerAlert: alert,
            timestamp: Date.now(),
        };

        console.log(`[ReplanTrigger] Triggering replan for plan ${alert.planId}: ${alert.message}`);

        this.lastTriggerTime.set(alert.planId, Date.now());
        this.replanHistory.push(request);

        // 限制历史大小
        if (this.replanHistory.length > 100) {
            this.replanHistory = this.replanHistory.slice(-50);
        }

        this.onReplanEventEmitter.fire({
            type: 'replan_requested',
            planId: alert.planId,
            request,
            message: `Replan requested due to: ${alert.message}`,
        });

        // 通过 Zenoh 发布重规划请求
        if (this.zenohClient?.isConnected()) {
            try {
                const topic = `zho/plan/${alert.planId}/replan`;
                await this.zenohClient.publish(topic, JSON.stringify(request));
                console.log(`[ReplanTrigger] Replan request published to ${topic}`);
                return true;
            } catch (error) {
                console.error('[ReplanTrigger] Failed to publish replan request:', error);
                this.onReplanEventEmitter.fire({
                    type: 'replan_failed',
                    planId: alert.planId,
                    message: `Failed to publish replan: ${error}`,
                });
                return false;
            }
        }

        // 无 Zenoh 连接时本地通知
        console.log('[ReplanTrigger] No Zenoh connection, replan request is local only');
        return true;
    }

    /**
     * 手动触发重规划（由操作员发起）
     */
    async manualReplan(planId: string, reason: string): Promise<boolean> {
        const alert: DeviationAlert = {
            planId,
            entityId: 'operator',
            level: 'HIGH',
            positionDeviation: 0,
            timeDeviation: 0,
            consecutiveAlerts: 0,
            shouldReplan: true,
            message: `Manual replan: ${reason}`,
            timestamp: Date.now(),
        };

        return this.triggerReplan(alert);
    }

    /**
     * 获取重规划历史
     */
    getReplanHistory(planId?: string): ReplanRequest[] {
        if (planId) {
            return this.replanHistory.filter(r => r.planId === planId);
        }
        return [...this.replanHistory];
    }

    /**
     * 获取重规划统计
     */
    getStats(): {
        totalReplans: number;
        replansByPlan: Record<string, number>;
    } {
        const byPlan: Record<string, number> = {};
        for (const req of this.replanHistory) {
            byPlan[req.planId] = (byPlan[req.planId] || 0) + 1;
        }
        return {
            totalReplans: this.replanHistory.length,
            replansByPlan: byPlan,
        };
    }

    /**
     * 设置冷却时间
     */
    setCooldown(ms: number): void {
        this.cooldownMs = ms;
    }

    dispose(): void {
        this.onReplanEventEmitter.dispose();
    }
}
