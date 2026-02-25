/**
 * Path Planning Service
 *
 * 接收路径规划请求 → 调用 Coze 工作流 → 降级为直线路径 → 发布 waypoints 到 Zenoh
 */

import * as fs from 'fs';
import * as path from 'path';
import { ZenohClient } from '../zenoh/client';

export const CozeClientToken = Symbol('CozeClientToken');

export interface CozeSSEEvent {
    event: string;
    data: Record<string, any>;
}

export interface CozeWorkflowClientLike {
    isAvailable(): Promise<boolean>;
    runWorkflow(workflowId: string, parameters: Record<string, any>): Promise<any>;
    streamWorkflow?(
        workflowId: string,
        parameters: Record<string, any>,
        onEvent: (event: CozeSSEEvent) => void
    ): Promise<{ executeId: string; interrupted: boolean; interruptData?: any }>;
    resumeWorkflow?(
        workflowId: string,
        executeId: string,
        decision: 'APPROVE' | 'MODIFY' | 'REJECT',
        operator: string,
        reason?: string,
        modifiedParams?: Record<string, any>,
        onEvent?: (event: CozeSSEEvent) => void
    ): Promise<{ executeId: string; interrupted: boolean }>;
    getConfig?(): { pathPlanningWorkflowId: string; [key: string]: any };
}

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
    private cozeClient: CozeWorkflowClientLike | null = null;
    private pathPlanningWorkflowId = '7610608537433014272';
    private pathSeqCounter = 0;

    constructor(
        private zenohClient: ZenohClient,
        private entityActorIdResolver?: (entityId: string) => number | undefined
    ) {
        this.loadWorkflowIdFromConfig();
    }

    private loadWorkflowIdFromConfig(): void {
        const candidates = [
            path.resolve(process.cwd(), 'configs', 'coze-config.json'),
            path.resolve(__dirname, '..', '..', '..', '..', '..', 'configs', 'coze-config.json'),
            path.resolve(__dirname, '..', '..', '..', '..', 'configs', 'coze-config.json'),
        ];
        for (const configPath of candidates) {
            try {
                if (fs.existsSync(configPath)) {
                    const json = JSON.parse(fs.readFileSync(configPath, 'utf-8'));
                    if (json.pathPlanningWorkflowId) {
                        this.pathPlanningWorkflowId = json.pathPlanningWorkflowId;
                        console.log(`[PathPlanning] Loaded workflowId=${this.pathPlanningWorkflowId} from ${configPath}`);
                        return;
                    }
                }
            } catch { /* ignore */ }
        }
    }

    setCozeClient(client: CozeWorkflowClientLike): void {
        this.cozeClient = client;
    }

    setWorkflowId(id: string): void {
        this.pathPlanningWorkflowId = id;
    }

    setActorIdResolver(resolver: (entityId: string) => number | undefined): void {
        this.entityActorIdResolver = resolver;
    }

    async planPath(request: PathPlanRequest): Promise<PathPlanResult> {
        let result: PathPlanResult;

        try {
            if (this.cozeClient && await this.cozeClient.isAvailable()) {
                result = await this.planViaCoze(request);
            } else {
                result = this.planFallback(request);
            }
        } catch (error) {
            console.error('[PathPlanning] Coze call failed, using fallback:', error);
            result = this.planFallback(request);
            result.message = `Coze failed: ${error}, using direct path`;
        }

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

    private async planViaCoze(request: PathPlanRequest): Promise<PathPlanResult> {
        const params: Record<string, string> = {
            start: JSON.stringify(request.startPos),
            end: JSON.stringify(request.endPos),
            entity_type: request.entityType || 'robot',
            nav_mesh_bounds: JSON.stringify(request.navMeshBounds || {}),
            obstacles: JSON.stringify([]),
        };

        console.log(`[PathPlanning] Calling Coze workflow ${this.pathPlanningWorkflowId} with params:`, JSON.stringify(params));
        const response = await this.cozeClient!.runWorkflow(this.pathPlanningWorkflowId, params);
        console.log(`[PathPlanning] Coze raw response:`, JSON.stringify(response));

        if (response?.data != null) {
            try {
                let parsed = typeof response.data === 'string'
                    ? JSON.parse(response.data)
                    : response.data;

                console.log(`[PathPlanning] Parsed data:`, JSON.stringify(parsed));

                // Coze Code Node 输出的是 {result: "...json..."} 格式
                if (parsed.result && typeof parsed.result === 'string') {
                    parsed = JSON.parse(parsed.result);
                    console.log(`[PathPlanning] Unwrapped result:`, JSON.stringify(parsed));
                }

                if (parsed.waypoints && Array.isArray(parsed.waypoints)) {
                    return {
                        waypoints: parsed.waypoints,
                        status: 'success',
                        totalDistance: parsed.total_distance,
                        estimatedTimeSeconds: parsed.estimated_time_seconds,
                    };
                }
            } catch (parseErr) {
                console.error('[PathPlanning] Failed to parse Coze output:', parseErr);
            }
        }

        return {
            waypoints: [],
            status: 'failed',
            message: 'Coze workflow returned invalid output',
        };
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
