/**
 * Path Planning Service
 *
 * 接收路径规划请求 → 降级为直线路径 → 发布 waypoints 到 Zenoh
 */

import { ZenohClient } from '../zenoh/client';

export interface PathPlanRequest {
    entityId: string;
    startPos: { x: number; y: number; z: number };
    endPos: { x: number; y: number; z: number };
    entityType?: string;
    navMeshBounds?: { minX: number; minY: number; maxX: number; maxY: number };
}

export interface PathPlanResult {
    waypoints: { x: number; y: number; z: number }[];
    status: 'success' | 'failed' | 'coze_unavailable';
    entityId?: string;
    totalDistance?: number;
    estimatedTimeSeconds?: number;
    message?: string;
}

export class PathPlanningService {
    private pathSeqCounter = 0;

    constructor(
        private zenohClient: ZenohClient,
        private entityActorIdResolver?: (entityId: string) => number | undefined
    ) {}

    setActorIdResolver(resolver: (entityId: string) => number | undefined): void {
        this.entityActorIdResolver = resolver;
    }

    async planPath(request: PathPlanRequest): Promise<PathPlanResult> {
        const result = this.planFallback(request);
        // waypoints 保存在 result 中返回给前端，由用户点击"转化"后再执行
        return { ...result, entityId: request.entityId };
    }

    /**
     * 执行路径：将 waypoints 发布到 Zenoh，驱动 UE 中的 Actor 移动
     * 由前端"转化"按钮触发
     */
    async executePath(
        entityId: string,
        waypoints: { x: number; y: number; z: number }[],
        options?: { mode?: number; speed?: number; replace?: boolean; tolerance?: number }
    ): Promise<void> {
        await this.publishPathToZenoh(entityId, waypoints, options);
    }

    /**
     * 本地降级：直线路径（起点 → 终点）
     */
    private planFallback(request: PathPlanRequest): PathPlanResult {
        const { startPos, endPos } = request;
        const dx = endPos.x - startPos.x;
        const dy = endPos.y - startPos.y;
        const dist = Math.sqrt(dx * dx + dy * dy);

        console.log(`[PathPlanning] Fallback: direct path ${dist.toFixed(0)} cm`);

        return {
            waypoints: [
                { ...startPos },
                { ...endPos },
            ],
            status: 'coze_unavailable',
            totalDistance: dist,
            estimatedTimeSeconds: dist / 200,
            message: 'Coze unavailable, using direct path',
        };
    }

    /**
     * 构造 PathCommand JSON 并发布到 Zenoh
     * 格式与 ZenohPathFollowerComponent 兼容
     */
    private async publishPathToZenoh(
        entityId: string,
        waypoints: { x: number; y: number; z: number }[],
        options?: { mode?: number; speed?: number; replace?: boolean; tolerance?: number }
    ): Promise<void> {
        if (!this.zenohClient.isConnected()) {
            console.warn('[PathPlanning] Zenoh not connected, cannot publish path');
            return;
        }

        const actorId = this.entityActorIdResolver?.(entityId);
        if (actorId === undefined) {
            console.warn(`[PathPlanning] No actorId for ${entityId}, will rely on ZEP topic`);
        }

        const seq = ++this.pathSeqCounter;
        const pathCommand = {
            actor_id: actorId ?? 0,
            entity_id: entityId,
            seq,
            mode: options?.mode ?? 0,
            speed: options?.speed ?? 200.0,
            replace: options?.replace ?? true,
            tolerance: options?.tolerance ?? 50.0,
            waypoints: waypoints.map(wp => ({ x: wp.x, y: wp.y, z: wp.z })),
        };

        const zepTopic = `zho/entity/${entityId}/control/path`;
        try {
            await this.zenohClient.publish(zepTopic, JSON.stringify(pathCommand));
            console.log(`[PathPlanning] Published ${waypoints.length} waypoints to ${zepTopic} (seq=${seq})`);
        } catch (err) {
            console.error('[PathPlanning] Failed to publish path:', err);
        }
    }
}
