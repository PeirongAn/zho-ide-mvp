/**
 * Shadow Proposer - UE5 影子推演
 *
 * 通过 UE5 Connector 请求计划的 3D 仿真预演
 */

import { injectable, inject, optional } from '@theia/core/shared/inversify';
import { ZenohClient } from 'zho-core/lib/zenoh/client';
import {
    AtomicAction,
    ShadowSimResult,
    GeoPoint,
} from '../../common/plan-protocol';

/**
 * 影子推演配置
 */
export interface ShadowProposerConfig {
    /** 推演超时时间 (ms) */
    simulationTimeout: number;
    /** 是否启用推演 */
    enabled: boolean;
}

const DEFAULT_CONFIG: ShadowProposerConfig = {
    simulationTimeout: 10000,  // 10s
    enabled: true,
};

/**
 * 推演请求
 */
interface SimulationRequest {
    planId: string;
    actions: AtomicAction[];
    timestamp: number;
}

@injectable()
export class ShadowProposer {

    protected config: ShadowProposerConfig = { ...DEFAULT_CONFIG };

    @inject(ZenohClient) @optional()
    protected zenohClient?: ZenohClient;

    /**
     * 请求影子推演
     *
     * @param planId 计划 ID
     * @param actions 待推演的动作序列
     * @returns 推演结果
     */
    async propose(
        planId: string,
        actions: AtomicAction[]
    ): Promise<ShadowSimResult> {
        if (!this.config.enabled) {
            return this.createSkippedResult();
        }

        // 提取移动类动作用于路径仿真
        const moveActions = actions.filter(a =>
            a.type === 'MOVE' || a.type === 'TAKEOFF' || a.type === 'LAND'
        );

        if (moveActions.length === 0) {
            return this.createSkippedResult('No movement actions to simulate');
        }

        // 通过 Zenoh 发送推演请求到 UE5
        if (this.zenohClient?.isConnected()) {
            try {
                return await this.simulateViaZenoh(planId, moveActions);
            } catch (error) {
                console.warn('[ShadowProposer] Zenoh simulation failed:', error);
            }
        }

        // 兜底: 本地简易碰撞检测
        return this.localSimulation(actions);
    }

    /**
     * 通过 Zenoh 与 UE5 交互推演
     */
    protected async simulateViaZenoh(
        planId: string,
        actions: AtomicAction[]
    ): Promise<ShadowSimResult> {
        const request: SimulationRequest = {
            planId,
            actions,
            timestamp: Date.now(),
        };

        // 发送推演请求
        const topic = `zho/plan/${planId}/shadow`;
        await this.zenohClient!.publish(
            topic,
            JSON.stringify(request)
        );

        // 等待推演结果（带超时）
        return new Promise<ShadowSimResult>((resolve) => {
            const timeout = setTimeout(() => {
                resolve(this.createTimeoutResult());
            }, this.config.simulationTimeout);

            // 订阅结果回调
            const resultTopic = `${topic}/result`;
            this.zenohClient!.subscribe(resultTopic, (data) => {
                clearTimeout(timeout);
                try {
                    const json = new TextDecoder().decode(data);
                    const result = JSON.parse(json) as ShadowSimResult;
                    resolve(result);
                } catch {
                    resolve(this.createErrorResult('Failed to parse simulation result'));
                }
            }).catch(() => {
                clearTimeout(timeout);
                resolve(this.createErrorResult('Failed to subscribe to simulation result'));
            });
        });
    }

    /**
     * 本地简易仿真（不依赖 UE5）
     */
    protected localSimulation(actions: AtomicAction[]): ShadowSimResult {
        const warnings: string[] = [];
        const path: GeoPoint[] = [];
        let collisions = 0;

        // 提取路径点
        for (const action of actions) {
            if (action.type === 'MOVE') {
                const x = action.params.targetX;
                const y = action.params.targetY;
                const z = action.params.targetZ;
                if (x !== undefined && y !== undefined) {
                    path.push({ x, y, z: z ?? 0 });
                }

                // 简易高度检测
                if (z !== undefined && z > 120) {
                    warnings.push(`步骤 ${action.seq}: 高度 ${z}m 超过安全飞行高度`);
                }
                if (z !== undefined && z < 0) {
                    collisions++;
                    warnings.push(`步骤 ${action.seq}: 高度 ${z}m 低于地面`);
                }
            }
        }

        // 简易路径距离过长检测
        let totalDist = 0;
        for (let i = 1; i < path.length; i++) {
            const dx = path[i].x - path[i - 1].x;
            const dy = path[i].y - path[i - 1].y;
            const dz = path[i].z - path[i - 1].z;
            totalDist += Math.sqrt(dx * dx + dy * dy + dz * dz);
        }

        if (totalDist > 5000) {
            warnings.push(`路径总长 ${totalDist.toFixed(0)}m，建议优化路径`);
        }

        return {
            passed: collisions === 0,
            collisions,
            warnings,
            estimatedPath: path,
        };
    }

    /**
     * 跳过推演
     */
    protected createSkippedResult(message?: string): ShadowSimResult {
        return {
            passed: true,
            collisions: 0,
            warnings: message ? [message] : ['Shadow simulation skipped'],
        };
    }

    /**
     * 超时结果
     */
    protected createTimeoutResult(): ShadowSimResult {
        return {
            passed: true, // 超时不阻塞流程
            collisions: 0,
            warnings: ['Shadow simulation timed out, proceeding without simulation result'],
        };
    }

    /**
     * 错误结果
     */
    protected createErrorResult(message: string): ShadowSimResult {
        return {
            passed: true, // 错误不阻塞流程
            collisions: 0,
            warnings: [message],
        };
    }

    setConfig(config: Partial<ShadowProposerConfig>): void {
        this.config = { ...this.config, ...config };
    }
}
