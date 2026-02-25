import { injectable, inject, optional, postConstruct } from '@theia/core/shared/inversify';
import { Emitter, Event } from '@theia/core';
import { BackendApplicationContribution } from '@theia/core/lib/node';
import { ZenohClient } from '../zenoh/client';
import { NodeRegistry, NodeInfo } from '../registry/node-registry';
import { ZhoWebSocketServer, WsMessage } from '../websocket/server';
import { ContextIndexer } from '../context/context-indexer';
import { PathPlanningService, CozeClientToken, CozeWorkflowClientLike } from './path-planning-service';
import { WorkflowRegistry } from './workflow-registry';
import { WorkflowRouter } from './workflow-router';
import { AutomationTracker } from './automation-tracker';
import { EntityCategory } from './workflow-types';

/**
 * 空间打点事件（从 UE5 WebSocket 消息解析）
 */
export interface SpatialPointMessage {
    source: string;
    x: number;
    y: number;
    z: number;
    targetEntity?: string;
    targetEntityType?: string;
    hitActor?: string;
    hitNormalX?: number;
    hitNormalY?: number;
    hitNormalZ?: number;
}

/**
 * Zho Core 后端服务
 * 负责管理 Zenoh 连接、节点注册和 WebSocket 服务
 */
@injectable()
export class ZhoCoreBackendService implements BackendApplicationContribution {
    private zenohClient: ZenohClient;
    private nodeRegistry: NodeRegistry;
    private wsServer: ZhoWebSocketServer;
    private contextIndexer: ContextIndexer;
    private pathPlanningService: PathPlanningService;
    private workflowRegistry: WorkflowRegistry;
    private workflowRouter: WorkflowRouter;
    private automationTracker: AutomationTracker;
    private isInitialized = false;
    private navMeshCache: any = null;
    private actorRegistry = new Map<string, number>();  // entityId → actorId
    private actorIdToEntity = new Map<number, string>(); // actorId → entityId
    private pendingInterrupts = new Map<string, {
        resolve: (decision: { decision: string; reason?: string }) => void;
        workflowId: string;
        executeId: string;
    }>();

    @inject(CozeClientToken) @optional()
    private readonly cozeClient?: CozeWorkflowClientLike;

    // 空间打点事件 — 供 PlanModeOrchestrator 等外部模块订阅
    private readonly onSpatialPointEmitter = new Emitter<SpatialPointMessage>();
    readonly onSpatialPoint: Event<SpatialPointMessage> = this.onSpatialPointEmitter.event;

    constructor() {
        this.zenohClient = new ZenohClient();
        this.nodeRegistry = new NodeRegistry();
        this.wsServer = new ZhoWebSocketServer();
        this.contextIndexer = new ContextIndexer();
        this.pathPlanningService = new PathPlanningService(this.zenohClient);
        this.workflowRegistry = new WorkflowRegistry();
        this.workflowRouter = new WorkflowRouter(this.workflowRegistry);
        this.automationTracker = new AutomationTracker(this.workflowRegistry);
        this.setupAutomationEvents();
    }

    /**
     * 应用启动时调用
     */
    async onStart(): Promise<void> {
        await this.doInitialize();
    }

    @postConstruct()
    protected init(): void {
        console.log('[ZhoCore] Service constructed, waiting for onStart...');
    }

    protected async doInitialize(): Promise<void> {
        console.log('[ZhoCore] Initializing backend service...');

        try {
            // 0. 注入 Coze 客户端（如果可用）
            if (this.cozeClient) {
                this.pathPlanningService.setCozeClient(this.cozeClient);
                console.log('[ZhoCore] CozeWorkflowClient injected into PathPlanningService');
            } else {
                console.log('[ZhoCore] No CozeWorkflowClient available, path planning will use fallback');
            }

            // 1. 启动节点注册中心
            this.nodeRegistry.start();

            // 2. 启动 WebSocket 服务
            this.wsServer.start(8081);

            // 3. 连接到 Zenoh（如果可用）
            // 注意：如果 zenohd 未启动，这里会失败，但不影响其他功能
            // 使用后台连接，不阻塞后端启动
            this.connectZenohInBackground();

            // 4. 设置事件监听
            this.setupEventHandlers();

            this.isInitialized = true;
            console.log('[ZhoCore] Backend service initialized successfully');
        } catch (error) {
            console.error('[ZhoCore] Failed to initialize backend service:', error);
            throw error;
        }
    }

    /**
     * 在后台连接 Zenoh，不阻塞后端启动
     * zenoh.Session.open() 在无法连接时可能永远不会 resolve/reject，
     * 所以必须加超时并在后台运行
     */
    private connectZenohInBackground(): void {
        const ZENOH_CONNECT_TIMEOUT_MS = 5000;

        const connectWithTimeout = async (): Promise<void> => {
            const timeoutPromise = new Promise<never>((_, reject) =>
                setTimeout(() => reject(new Error('Zenoh connection timed out')), ZENOH_CONNECT_TIMEOUT_MS)
            );
            try {
                await Promise.race([
                    this.zenohClient.connect('ws://localhost:10000'),
                    timeoutPromise
                ]);
                await this.setupZenohSubscriptions();
                console.log('[ZhoCore] Zenoh connected and subscriptions ready');
            } catch (error) {
                console.warn('[ZhoCore] Zenoh connection failed (zenohd may not be running):', error);
                console.warn('[ZhoCore] IDE will continue without Zenoh. Start zenohd and restart IDE to enable Zenoh features.');
            }
        };

        // 不 await，让它在后台运行
        connectWithTimeout().catch(err => {
            console.warn('[ZhoCore] Unexpected error during Zenoh background connect:', err);
        });
    }

    /**
     * 设置 Zenoh 订阅
     */
    private async setupZenohSubscriptions(): Promise<void> {
        // 订阅心跳消息 (JSON 格式)
        // 如果节点未注册，心跳会自动触发注册
        await this.zenohClient.subscribe('zho/heartbeat/**', async (data) => {
            try {
                const message = this.parseZenohMessage(data);
                if (message && message.nodeId) {
                    // 检查节点是否已注册
                    const existingNode = this.nodeRegistry.getNode(message.nodeId);
                    if (!existingNode) {
                        // 节点未注册，根据心跳自动注册
                        console.log(`[ZhoCore] Auto-registering node from heartbeat: ${message.nodeId}`);
                        this.nodeRegistry.register({
                            nodeId: message.nodeId,
                            nodeType: message.nodeType || 'unknown',
                            capabilities: message.capabilities || []
                        });
                    } else {
                        // 更新心跳
                        this.nodeRegistry.updateHeartbeat(message.nodeId);
                    }
                }
            } catch (error) {
                console.error('[ZhoCore] Failed to process heartbeat:', error);
            }
        });

        // 订阅节点注册消息 (支持两种主题格式)
        // 格式1: zho/register/{nodeId}
        await this.zenohClient.subscribe('zho/register/**', async (data) => {
            this.handleNodeRegistration(data);
        });
        
        // 格式2: zho/node/{nodeId}/register (UAV 模拟器使用的格式)
        await this.zenohClient.subscribe('zho/node/**/register', async (data) => {
            this.handleNodeRegistration(data);
        });

        // 订阅日志消息 (JSON 格式)
        await this.zenohClient.subscribe('zho/log/**', async (data) => {
            try {
                const logMsg = this.parseZenohMessage(data);
                if (logMsg) {
                    // 广播日志到所有 WebSocket 客户端
                    this.wsServer.broadcast({
                        type: 'log',
                        data: logMsg
                    });
                }
            } catch (error) {
                console.error('[ZhoCore] Failed to process log message:', error);
            }
        });

        // 订阅 Nav Mesh 数据（来自 UE5 一次性发布）
        await this.zenohClient.subscribe('zho/scene/navmesh', async (data) => {
            try {
                const json = new TextDecoder().decode(data);
                this.navMeshCache = JSON.parse(json);
                console.log('[ZhoCore] Received NavMesh data, broadcasting to clients');

                // 从 NavMesh obstacles 中注册"物"类节点并广播实体更新
                if (this.navMeshCache.obstacles && Array.isArray(this.navMeshCache.obstacles)) {
                    for (const obs of this.navMeshCache.obstacles) {
                        if (obs.id && obs.position) {
                            this.nodeRegistry.register({
                                nodeId: obs.id,
                                nodeType: obs.type || 'object',
                                capabilities: [],
                            });
                            this.wsServer.broadcast({
                                type: 'entity_update',
                                data: {
                                    entityId: obs.id,
                                    entityType: obs.type || 'object',
                                    pose: { x: obs.position.x, y: obs.position.y, z: obs.position.z, yaw: 0 },
                                    state: 'IDLE',
                                }
                            });
                        }
                    }
                    console.log(`[ZhoCore] Registered ${this.navMeshCache.obstacles.length} obstacle entities from NavMesh`);
                }

                this.wsServer.broadcast({
                    type: 'navmesh',
                    data: this.navMeshCache
                });
            } catch (error) {
                console.error('[ZhoCore] Failed to parse NavMesh data:', error);
            }
        });

        // ZEP: 订阅实体注册 (新协议)
        await this.zenohClient.subscribe('zho/entity/registry', async (data) => {
            try {
                const json = new TextDecoder().decode(data);
                const msg = JSON.parse(json);
                const entityId = msg.entityId;
                const action = msg.action || 'register';
                const category = msg.category;
                const displayName = msg.displayName || entityId;

                if (action === 'register' && entityId) {
                    this.nodeRegistry.register({
                        nodeId: entityId,
                        nodeType: category || 'unknown',
                        capabilities: msg.capabilities || [],
                    });
                    this.wsServer.broadcast({
                        type: 'entity_register',
                        data: { entityId, category, displayName, capabilities: msg.capabilities }
                    });
                    console.log(`[ZhoCore] ZEP entity registered: ${entityId} [${category}]`);
                } else if (action === 'unregister' && entityId) {
                    this.wsServer.broadcast({
                        type: 'entity_unregister',
                        data: { entityId }
                    });
                    console.log(`[ZhoCore] ZEP entity unregistered: ${entityId}`);
                }
            } catch (error) {
                console.warn('[ZhoCore] Failed to parse ZEP entity registry:', error);
            }
        });

        // ZEP: 订阅实体事件 (新协议)
        await this.zenohClient.subscribe('zho/entity/*/event', async (data) => {
            try {
                const json = new TextDecoder().decode(data);
                const msg = JSON.parse(json);
                this.wsServer.broadcast({
                    type: 'entity_event',
                    data: msg
                });
                console.log(`[ZhoCore] ZEP entity event: ${msg.entityId} -> ${msg.eventType}`);
            } catch (error) {
                console.warn('[ZhoCore] Failed to parse ZEP entity event:', error);
            }
        });

        // Legacy: 订阅 Actor 注册同步消息（向后兼容）
        await this.zenohClient.subscribe('actor/registry/sync', async (data) => {
            try {
                const json = new TextDecoder().decode(data);
                const msg = JSON.parse(json);
                const actorId = msg.actor_id;
                const name = msg.name || '';
                const action = msg.action || 'register';

                if (action === 'register' && actorId > 0 && name) {
                    this.actorRegistry.set(name, actorId);
                    this.actorIdToEntity.set(actorId, name);
                    console.log(`[ZhoCore] Actor registry synced: ${name} -> ID ${actorId}`);
                } else if (action === 'unregister' && actorId > 0) {
                    const existingName = this.actorIdToEntity.get(actorId);
                    if (existingName) {
                        this.actorRegistry.delete(existingName);
                        this.actorIdToEntity.delete(actorId);
                    }
                }
            } catch (error) {
                console.warn('[ZhoCore] Failed to parse actor registry sync:', error);
            }
        });

        // 将 actor registry resolver 绑定到 PathPlanningService
        this.pathPlanningService.setActorIdResolver((entityId: string) => {
            return this.actorRegistry.get(entityId);
        });

        // 启动 ContextIndexer（手动注入 ZenohClient）
        (this.contextIndexer as any).zenohClient = this.zenohClient;
        await this.contextIndexer.start();

        // 监听实体上下文更新，广播到 WebSocket（包含 category 字段）
        this.contextIndexer.onContextUpdate(event => {
            this.wsServer.broadcast({
                type: 'entity_update',
                data: {
                    ...event.snapshot,
                    category: event.snapshot.entityType,
                }
            });
        });

        console.log('[ZhoCore] Zenoh subscriptions set up');
    }

    /**
     * 处理节点注册
     */
    private handleNodeRegistration(data: Uint8Array): void {
        try {
            const request = this.parseZenohMessage(data);
            if (!request || !request.nodeId) {
                console.warn('[ZhoCore] Invalid registration message:', data);
                return;
            }
            
            this.nodeRegistry.register({
                nodeId: request.nodeId,
                nodeType: request.nodeType || 'unknown',
                capabilities: request.capabilities || []
            });

            console.log(`[ZhoCore] Node ${request.nodeId} registered via Zenoh`);
        } catch (error) {
            console.error('[ZhoCore] Failed to process registration:', error);
        }
    }

    /**
     * 解析 Zenoh 消息 (支持 JSON 和 Protobuf)
     */
    private parseZenohMessage(data: Uint8Array): any {
        try {
            // 首先尝试 JSON 解析
            const text = new TextDecoder().decode(data);
            return JSON.parse(text);
        } catch {
            // JSON 解析失败，尝试 Protobuf
            try {
                // 这里可以添加 Protobuf 解析逻辑
                console.warn('[ZhoCore] Non-JSON message received, Protobuf parsing not implemented');
                return null;
            } catch (error) {
                console.error('[ZhoCore] Failed to parse message:', error);
                return null;
            }
        }
    }

    /**
     * 设置事件处理器
     */
    private setupEventHandlers(): void {
        // 节点注册事件
        this.nodeRegistry.onNodeRegistered(event => {
            console.log(`[ZhoCore] Node registered event: ${event.node.nodeId}`);
            // 广播到所有 WebSocket 客户端
            this.wsServer.broadcast({
                type: 'node_registered',
                data: event.node
            });
        });

        // 节点离线事件
        this.nodeRegistry.onNodeOffline(event => {
            console.log(`[ZhoCore] Node offline event: ${event.node.nodeId}`);
            this.wsServer.broadcast({
                type: 'node_offline',
                data: event.node
            });
        });

        // 节点上线事件
        this.nodeRegistry.onNodeOnline(event => {
            console.log(`[ZhoCore] Node online event: ${event.node.nodeId}`);
            this.wsServer.broadcast({
                type: 'node_online',
                data: event.node
            });
        });

        // WebSocket 消息处理
        this.wsServer.onMessage(({ client, message }) => {
            this.handleWebSocketMessage(client.id, message);
        });

        // WebSocket 客户端连接
        this.wsServer.onClientConnected(client => {
            console.log(`[ZhoCore] WS client connected: ${client.id}`);
            // 发送当前节点列表
            this.wsServer.sendToClient(client.id, {
                type: 'node_list',
                data: this.nodeRegistry.getAllNodes()
            });
            // 发送当前实体快照
            const entities = this.contextIndexer.getAllContexts();
            if (entities.length > 0) {
                this.wsServer.sendToClient(client.id, {
                    type: 'entity_list',
                    data: entities
                });
            }
            // 发送缓存的 Nav Mesh
            if (this.navMeshCache) {
                this.wsServer.sendToClient(client.id, {
                    type: 'navmesh',
                    data: this.navMeshCache
                });
            }
        });
    }

    /**
     * 处理 WebSocket 消息
     */
    private async handleWebSocketMessage(clientId: string, message: WsMessage): Promise<void> {
        switch (message.type) {
            case 'get_nodes':
                // 获取节点列表
                this.wsServer.sendToClient(clientId, {
                    type: 'node_list',
                    data: this.nodeRegistry.getAllNodes()
                });
                break;

            case 'ping':
                // 心跳检测
                this.wsServer.sendToClient(clientId, {
                    type: 'pong',
                    data: { timestamp: Date.now() }
                });
                break;

            case 'register':
                // UE5 客户端注册
                this.handleUE5Registration(clientId, message.data);
                break;

            case 'spatial_point':
                // 空间打点事件（来自 UE5 指环/手柄）
                this.handleSpatialPoint(clientId, message.data);
                break;

            case 'get_entities':
                // 返回所有实体快照
                this.wsServer.sendToClient(clientId, {
                    type: 'entity_list',
                    data: this.contextIndexer.getAllContexts()
                });
                break;

            case 'get_navmesh':
                // 返回缓存的 Nav Mesh 数据
                if (this.navMeshCache) {
                    this.wsServer.sendToClient(clientId, {
                        type: 'navmesh',
                        data: this.navMeshCache
                    });
                }
                break;

            case 'focus_entity':
                if (message.data?.entityId && this.zenohClient.isConnected()) {
                    this.zenohClient.publish(
                        'zho/camera/focus',
                        JSON.stringify({ entityId: message.data.entityId, timestamp: Date.now() })
                    ).catch(err => {
                        console.warn('[ZhoCore] Failed to publish camera focus:', err);
                    });
                    console.log(`[ZhoCore] Focus entity: ${message.data.entityId}`);
                }
                break;

            case 'plan_path':
                this.handlePathPlanRequest(clientId, message.data);
                break;

            case 'execute_path':
                this.handleExecutePath(clientId, message.data);
                break;

            case 'execute_teleport':
                this.handleExecuteTeleport(clientId, message.data);
                break;

            case 'get_workflows':
                this.handleGetWorkflows(clientId, message.data);
                break;

            case 'run_workflow':
                this.handleRunWorkflow(clientId, message.data);
                break;

            case 'workflow_decision':
                this.handleWorkflowDecision(clientId, message.data);
                break;

            default:
                console.log(`[ZhoCore] Unhandled message type: ${message.type}`);
        }
    }

    /**
     * 处理 UE5 客户端注册
     */
    private handleUE5Registration(clientId: string, data: any): void {
        if (!data?.nodeId) return;

        // 将 WebSocket 客户端元数据关联到注册信息
        const client = this.wsServer.getClient(clientId);
        if (client) {
            client.metadata = { ...client.metadata, nodeId: data.nodeId, nodeType: data.nodeType };
        }

        // 注册到节点中心
        this.nodeRegistry.register({
            nodeId: data.nodeId,
            nodeType: data.nodeType || 'ue5',
            capabilities: data.capabilities || ['scene', 'render', 'spatial_input']
        });

        console.log(`[ZhoCore] UE5 client registered: ${data.nodeId} (ws: ${clientId})`);

        // 回复确认
        this.wsServer.sendToClient(clientId, {
            type: 'register_ack',
            data: { nodeId: data.nodeId, status: 'ok' }
        });
    }

    /**
     * 处理空间打点事件
     *
     * 从 UE5 WebSocket 消息中提取打点坐标，
     * 发射 onSpatialPoint 事件供 PlanModeOrchestrator 消费。
     */
    private handleSpatialPoint(clientId: string, data: any): void {
        if (!data || (data.x === undefined && data.X === undefined)) {
            console.warn(`[ZhoCore] Invalid spatial_point from ${clientId}:`, data);
            return;
        }

        // 兼容 UE5 SendJson 的 TMap<FString, FString>（值为字符串）
        const pointMsg: SpatialPointMessage = {
            source: String(data.source || 'ring'),
            x: parseFloat(data.x ?? data.X ?? '0'),
            y: parseFloat(data.y ?? data.Y ?? '0'),
            z: parseFloat(data.z ?? data.Z ?? '0'),
            targetEntity: data.targetEntity || data.target_entity || undefined,
            targetEntityType: data.targetEntityType || data.target_entity_type || undefined,
            hitActor: data.hitActor || data.hit_actor || undefined,
            hitNormalX: data.hitNormalX !== undefined ? parseFloat(data.hitNormalX) : undefined,
            hitNormalY: data.hitNormalY !== undefined ? parseFloat(data.hitNormalY) : undefined,
            hitNormalZ: data.hitNormalZ !== undefined ? parseFloat(data.hitNormalZ) : undefined,
        };

        console.log(`[ZhoCore] Spatial point from ${clientId}: (${pointMsg.x}, ${pointMsg.y}, ${pointMsg.z}) [source: ${pointMsg.source}]`);

        // 发射事件
        this.onSpatialPointEmitter.fire(pointMsg);

        // 同时通过 Zenoh 广播（供其他订阅者使用）
        if (this.zenohClient.isConnected()) {
            this.zenohClient.publish('zho/input/spatial/point', JSON.stringify({
                ...pointMsg,
                timestamp: Date.now(),
                wsClientId: clientId,
            })).catch(err => {
                console.warn('[ZhoCore] Failed to publish spatial point to Zenoh:', err);
            });
        }

        // 回复确认
        this.wsServer.sendToClient(clientId, {
            type: 'spatial_point_ack',
            data: { received: true, timestamp: Date.now() }
        });
    }

    /**
     * 处理路径规划请求
     * 优先使用 streamWorkflow (SSE) 实现流式节点进度 + Decision Gate 审批；
     * 若 Coze 不可用或无 streamWorkflow 方法，降级到同步 planPath。
     */
    private async handlePathPlanRequest(clientId: string, data: any): Promise<void> {
        if (!data?.entityId || !data?.startPos || !data?.endPos) {
            console.warn(`[ZhoCore] Invalid plan_path request from ${clientId}`);
            this.wsServer.sendToClient(clientId, {
                type: 'path_plan_result',
                data: { status: 'failed', waypoints: [], message: 'Invalid request' }
            });
            return;
        }

        console.log(`[ZhoCore] Path plan request: ${data.entityId} → (${data.endPos.x?.toFixed(0)}, ${data.endPos.y?.toFixed(0)})`);

        const canStream = this.cozeClient
            && typeof this.cozeClient.streamWorkflow === 'function'
            && typeof this.cozeClient.resumeWorkflow === 'function'
            && await this.cozeClient.isAvailable();

        if (canStream) {
            await this.handlePathPlanStream(clientId, data);
        } else {
            await this.handlePathPlanSync(clientId, data);
        }
    }

    /**
     * 流式路径规划：通过 Coze streamWorkflow SSE，实时广播节点事件到前端
     */
    private async handlePathPlanStream(clientId: string, data: any): Promise<void> {
        const executionId = `pp-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
        const config = this.cozeClient!.getConfig?.() || {} as any;
        const workflowId = config.pathPlanningWorkflowId || '7610608537433014272';

        const entityId = data.entityId;
        const displayName = entityId;

        const params: Record<string, string> = {
            start: JSON.stringify(data.startPos),
            end: JSON.stringify(data.endPos),
            entity_type: data.entityType || 'robot',
            nav_mesh_bounds: JSON.stringify(this.navMeshCache?.bounds || {}),
            obstacles: JSON.stringify([]),
        };

        try {
            let isFirstNode = true;
            const result = await this.cozeClient!.streamWorkflow!(
                workflowId,
                params,
                (event) => {
                    if (event.event === 'node_start') {
                        this.wsServer.broadcast({
                            type: 'workflow_node',
                            data: {
                                executionId,
                                nodeId: event.data.node_id || 'unknown',
                                nodeName: event.data.node_name || event.data.node_id || 'Node',
                                status: 'started',
                                ...(isFirstNode ? { workflowName: '路径规划', entityDisplayName: displayName } : {}),
                            }
                        });
                        isFirstNode = false;
                    } else if (event.event === 'node_output') {
                        this.wsServer.broadcast({
                            type: 'workflow_node',
                            data: {
                                executionId,
                                nodeId: event.data.node_id || 'unknown',
                                nodeName: event.data.node_name || event.data.node_id || 'Node',
                                status: 'completed',
                                output: event.data.output,
                            }
                        });
                    }
                }
            );

            if (result.interrupted && result.interruptData) {
                this.wsServer.broadcast({
                    type: 'workflow_interrupt',
                    data: {
                        executionId,
                        workflowName: '路径规划',
                        entityId,
                        entityDisplayName: displayName,
                        interruptData: result.interruptData,
                    }
                });

                const decision = await new Promise<{ decision: string; reason?: string }>((resolve) => {
                    this.pendingInterrupts.set(executionId, {
                        resolve,
                        workflowId,
                        executeId: result.executeId,
                    });
                });
                this.pendingInterrupts.delete(executionId);

                if (decision.decision === 'APPROVE') {
                    const resumeResult = await this.cozeClient!.resumeWorkflow!(
                        workflowId,
                        result.executeId,
                        'APPROVE',
                        'ide-user',
                        decision.reason,
                    );
                    console.log(`[ZhoCore] Workflow resumed: executeId=${resumeResult.executeId}`);
                } else {
                    this.wsServer.broadcast({
                        type: 'workflow_complete',
                        data: { executionId, status: 'failed', output: { message: 'Rejected by user' } }
                    });
                    this.wsServer.sendToClient(clientId, {
                        type: 'path_plan_result',
                        data: { status: 'failed', waypoints: [], message: 'Rejected by user', entityId }
                    });
                    return;
                }
            }

            const waypoints = this.extractWaypointsFromCozeOutput(result);
            if (!waypoints || waypoints.length < 2) {
                console.warn('[ZhoCore] Coze 未返回有效路径点，降级到本地计算。Coze output:', JSON.stringify(result).slice(0, 500));
                this.wsServer.broadcast({
                    type: 'workflow_node',
                    data: { executionId, nodeId: 'coze_fallback', nodeName: 'Coze 无路径 → 本地计算', status: 'started' }
                });
                await this.handlePathPlanSync(clientId, data);
                return;
            }

            if (!result.interrupted) {
                this.wsServer.broadcast({
                    type: 'workflow_node',
                    data: { executionId, nodeId: 'approval', nodeName: '人工审批', status: 'started' }
                });

                const startPt = waypoints[0];
                const endPt = waypoints[waypoints.length - 1];
                this.wsServer.broadcast({
                    type: 'workflow_interrupt',
                    data: {
                        executionId,
                        workflowName: '路径规划 (Coze)',
                        entityId,
                        entityDisplayName: displayName,
                        interruptData: {
                            实体: displayName,
                            起点: `(${this.fmtNum(startPt.x)}, ${this.fmtNum(startPt.y)}, ${this.fmtNum(startPt.z)})`,
                            终点: `(${this.fmtNum(endPt.x)}, ${this.fmtNum(endPt.y)}, ${this.fmtNum(endPt.z)})`,
                            路径点数: waypoints.length,
                            waypoints,
                        },
                    }
                });

                const localDecision = await new Promise<{ decision: string; reason?: string }>((resolve) => {
                    this.pendingInterrupts.set(executionId, { resolve, workflowId, executeId: executionId });
                });
                this.pendingInterrupts.delete(executionId);

                if (localDecision.decision !== 'APPROVE') {
                    this.wsServer.broadcast({
                        type: 'workflow_node',
                        data: { executionId, nodeId: 'approval', nodeName: '人工审批', status: 'failed' }
                    });
                    this.wsServer.broadcast({
                        type: 'workflow_complete',
                        data: { executionId, status: 'failed', output: { message: `用户拒绝: ${localDecision.reason || ''}` } }
                    });
                    this.wsServer.sendToClient(clientId, {
                        type: 'path_plan_result',
                        data: { status: 'rejected', waypoints: [], entityId, message: localDecision.reason || '用户拒绝' }
                    });
                    return;
                }

                this.wsServer.broadcast({
                    type: 'workflow_node',
                    data: { executionId, nodeId: 'approval', nodeName: '人工审批', status: 'completed' }
                });
            }

            this.wsServer.broadcast({
                type: 'workflow_complete',
                data: { executionId, status: 'completed', output: { waypointCount: waypoints.length } }
            });
            this.wsServer.sendToClient(clientId, {
                type: 'path_plan_result',
                data: { status: 'success', waypoints, entityId }
            });
        } catch (error) {
            console.error('[ZhoCore] Stream workflow failed, falling back to local planning:', error);
            await this.handlePathPlanSync(clientId, data);
        }
    }

    private extractWaypointsFromCozeOutput(result: any): any[] | null {
        try {
            if (result.interruptData?.waypoints) return result.interruptData.waypoints;
            if (result.output?.waypoints) return result.output.waypoints;
            if (typeof result.output === 'string') {
                const parsed = JSON.parse(result.output);
                if (parsed.result && typeof parsed.result === 'string') {
                    const inner = JSON.parse(parsed.result);
                    return inner.waypoints || null;
                }
                return parsed.waypoints || null;
            }
        } catch { /* ignore */ }
        return null;
    }

    /**
     * 同步路径规划 — 计算 waypoints 后进入审批环节，用户确认后才发送结果
     */
    private async handlePathPlanSync(clientId: string, data: any): Promise<void> {
        const executionId = `pp-sync-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
        const entityId = data.entityId;

        this.wsServer.broadcast({
            type: 'workflow_node',
            data: {
                executionId,
                nodeId: 'input_parse',
                nodeName: '输入解析',
                status: 'started',
                workflowName: '路径规划',
                entityDisplayName: entityId,
            }
        });

        try {
            this.wsServer.broadcast({
                type: 'workflow_node',
                data: { executionId, nodeId: 'input_parse', nodeName: '输入解析', status: 'completed' }
            });

            this.wsServer.broadcast({
                type: 'workflow_node',
                data: { executionId, nodeId: 'path_calc', nodeName: '路径计算', status: 'started' }
            });

            const result = await this.pathPlanningService.planPath({
                entityId: data.entityId,
                startPos: data.startPos,
                endPos: data.endPos,
                entityType: data.entityType,
                navMeshBounds: this.navMeshCache?.bounds,
            });

            if (result.status === 'failed') {
                this.wsServer.broadcast({
                    type: 'workflow_node',
                    data: { executionId, nodeId: 'path_calc', nodeName: '路径计算', status: 'failed' }
                });
                this.wsServer.broadcast({
                    type: 'workflow_complete',
                    data: { executionId, status: 'failed', output: { message: result.message } }
                });
                this.wsServer.sendToClient(clientId, { type: 'path_plan_result', data: result });
                return;
            }

            this.wsServer.broadcast({
                type: 'workflow_node',
                data: { executionId, nodeId: 'path_calc', nodeName: '路径计算', status: 'completed' }
            });

            this.wsServer.broadcast({
                type: 'workflow_node',
                data: { executionId, nodeId: 'approval', nodeName: '人工审批', status: 'started' }
            });

            const waypoints = result.waypoints || [];
            const startPt = waypoints[0] || data.startPos;
            const endPt = waypoints[waypoints.length - 1] || data.endPos;

            this.wsServer.broadcast({
                type: 'workflow_interrupt',
                data: {
                    executionId,
                    workflowName: '路径规划',
                    entityId,
                    entityDisplayName: entityId,
                    interruptData: {
                        实体: entityId,
                        起点: `(${this.fmtNum(startPt.x)}, ${this.fmtNum(startPt.y)}, ${this.fmtNum(startPt.z)})`,
                        终点: `(${this.fmtNum(endPt.x)}, ${this.fmtNum(endPt.y)}, ${this.fmtNum(endPt.z)})`,
                        路径点数: waypoints.length,
                        waypoints,
                    },
                }
            });

            const decision = await new Promise<{ decision: string; reason?: string }>((resolve) => {
                this.pendingInterrupts.set(executionId, {
                    resolve,
                    workflowId: 'local-path-plan',
                    executeId: executionId,
                });
            });
            this.pendingInterrupts.delete(executionId);

            console.log(`[ZhoCore] Path plan decision: ${decision.decision} for ${executionId}`);

            if (decision.decision === 'APPROVE') {
                this.wsServer.broadcast({
                    type: 'workflow_node',
                    data: { executionId, nodeId: 'approval', nodeName: '人工审批', status: 'completed' }
                });
                this.wsServer.broadcast({
                    type: 'workflow_complete',
                    data: { executionId, status: 'completed', output: { waypointCount: waypoints.length } }
                });
                this.wsServer.sendToClient(clientId, {
                    type: 'path_plan_result',
                    data: result
                });
            } else {
                this.wsServer.broadcast({
                    type: 'workflow_node',
                    data: { executionId, nodeId: 'approval', nodeName: '人工审批', status: 'failed' }
                });
                this.wsServer.broadcast({
                    type: 'workflow_complete',
                    data: { executionId, status: 'failed', output: { message: `用户拒绝: ${decision.reason || '无理由'}` } }
                });
                this.wsServer.sendToClient(clientId, {
                    type: 'path_plan_result',
                    data: { status: 'rejected', waypoints: [], entityId, message: decision.reason || '用户拒绝' }
                });
            }
        } catch (error) {
            console.error('[ZhoCore] Path planning failed:', error);
            this.wsServer.broadcast({
                type: 'workflow_complete',
                data: { executionId, status: 'failed', output: { error: String(error) } }
            });
            this.wsServer.sendToClient(clientId, {
                type: 'path_plan_result',
                data: { status: 'failed', waypoints: [], message: String(error) }
            });
        }
    }

    private fmtNum(v: any): string {
        const n = Number(v);
        return isNaN(n) ? String(v) : n.toFixed(0);
    }

    /**
     * 处理路径执行请求（"转化"按钮触发）
     * 将 waypoints 发布到 Zenoh，驱动 UE 中的 Actor 移动
     */
    private async handleExecutePath(clientId: string, data: any): Promise<void> {
        if (!data?.entityId || !data?.waypoints || !Array.isArray(data.waypoints)) {
            console.warn(`[ZhoCore] Invalid execute_path request from ${clientId}`);
            this.wsServer.sendToClient(clientId, {
                type: 'execute_path_result',
                data: { status: 'failed', message: 'Invalid request: entityId and waypoints required' }
            });
            return;
        }

        console.log(`[ZhoCore] Execute path: ${data.entityId}, ${data.waypoints.length} waypoints`);

        try {
            await this.pathPlanningService.executePath(
                data.entityId,
                data.waypoints,
                {
                    mode: data.mode ?? 0,
                    speed: data.speed ?? 200.0,
                    replace: data.replace ?? true,
                    tolerance: data.tolerance ?? 50.0,
                }
            );

            this.wsServer.sendToClient(clientId, {
                type: 'execute_path_result',
                data: { status: 'success', entityId: data.entityId, waypointCount: data.waypoints.length }
            });
        } catch (error) {
            console.error('[ZhoCore] Execute path failed:', error);
            this.wsServer.sendToClient(clientId, {
                type: 'execute_path_result',
                data: { status: 'failed', message: String(error) }
            });
        }
    }

    /**
     * 处理回溯同步到UE（发送 teleport 命令）
     */
    private async handleExecuteTeleport(clientId: string, data: any): Promise<void> {
        if (!data?.entities || !Array.isArray(data.entities)) {
            console.warn(`[ZhoCore] Invalid execute_teleport request from ${clientId}`);
            return;
        }

        if (!this.zenohClient.isConnected()) {
            this.wsServer.sendToClient(clientId, {
                type: 'execute_teleport_result',
                data: { status: 'failed', message: 'Zenoh not connected' }
            });
            return;
        }

        let count = 0;
        for (const entity of data.entities) {
            if (!entity.entityId || !entity.pose) continue;
            try {
                const topic = `zho/entity/${entity.entityId}/control/teleport`;
                await this.zenohClient.publish(topic, JSON.stringify({
                    entityId: entity.entityId,
                    pose: entity.pose,
                    timestamp: Date.now(),
                }));
                count++;
            } catch (err) {
                console.warn(`[ZhoCore] Failed to teleport ${entity.entityId}:`, err);
            }
        }

        this.wsServer.sendToClient(clientId, {
            type: 'execute_teleport_result',
            data: { status: 'success', count }
        });
        console.log(`[ZhoCore] Teleported ${count} entities`);
    }

    /**
     * Handle workflow decision from frontend (approve/reject for a pending interrupt)
     */
    private handleWorkflowDecision(_clientId: string, data: any): void {
        const { executionId, decision, reason } = data || {};
        if (!executionId || !decision) {
            console.warn('[ZhoCore] Invalid workflow_decision:', data);
            return;
        }

        const pending = this.pendingInterrupts.get(executionId);
        if (pending) {
            console.log(`[ZhoCore] Workflow decision: ${decision} for ${executionId}`);
            pending.resolve({ decision, reason });
        } else {
            console.warn(`[ZhoCore] No pending interrupt for executionId=${executionId}`);
        }
    }

    /**
     * Setup automation tracker events → broadcast to WS clients
     */
    private setupAutomationEvents(): void {
        this.automationTracker.onEvent(event => {
            this.wsServer.broadcast({
                type: 'workflow_automation_event',
                data: event
            });
            console.log(`[ZhoCore] Automation event: ${event.type} - ${event.workflowName}`);
        });

        this.workflowRegistry.onChanged(workflows => {
            this.wsServer.broadcast({
                type: 'workflow_list',
                data: workflows
            });
        });
    }

    private handleGetWorkflows(clientId: string, data: any): void {
        const entityCategory = data?.entityCategory as EntityCategory | undefined;
        let workflows;
        if (entityCategory) {
            workflows = this.workflowRouter.route(entityCategory);
        } else {
            workflows = this.workflowRegistry.getAll();
        }
        this.wsServer.sendToClient(clientId, {
            type: 'workflow_list',
            data: workflows
        });
    }

    private async handleRunWorkflow(clientId: string, data: any): Promise<void> {
        const { workflowId, entityId, entityCategory, input } = data || {};
        if (!workflowId || !entityId) {
            this.wsServer.sendToClient(clientId, {
                type: 'workflow_status',
                data: { status: 'failed', message: 'workflowId and entityId required' }
            });
            return;
        }

        if (!this.workflowRouter.canTriggerWorkflow(entityCategory || 'machine')) {
            this.wsServer.sendToClient(clientId, {
                type: 'workflow_status',
                data: { status: 'rejected', message: 'Entity type cannot trigger workflows' }
            });
            return;
        }

        const execution = this.automationTracker.createExecution(
            workflowId, entityId, entityCategory || 'machine', input || {}
        );

        this.wsServer.broadcast({
            type: 'workflow_status',
            data: execution
        });

        await this.executeWorkflow(clientId, execution.executionId);
    }

    private async executeWorkflow(clientId: string, executionId: string): Promise<void> {
        const exec = this.automationTracker.getExecution(executionId);
        if (!exec) return;

        this.automationTracker.markExecuting(executionId);
        this.wsServer.broadcast({
            type: 'workflow_status',
            data: { ...exec, status: 'executing' }
        });

        const wf = this.workflowRegistry.getById(exec.workflowId);
        if (!wf) {
            this.automationTracker.markFailed(executionId, 'Workflow not found');
            return;
        }

        if (wf.category === 'navigation') {
            try {
                const input = exec.input as any;
                const result = await this.pathPlanningService.planPath({
                    entityId: exec.entityId,
                    startPos: input.startPos || input.start,
                    endPos: input.endPos || input.end,
                    entityType: input.entityType || 'robot',
                    navMeshBounds: this.navMeshCache?.bounds,
                });

                if (result.status === 'success' && result.waypoints.length >= 2) {
                    await this.pathPlanningService.executePath(exec.entityId, result.waypoints);
                    this.automationTracker.markCompleted(executionId, {
                        waypoints: result.waypoints,
                        totalDistance: result.totalDistance,
                    });
                } else {
                    this.automationTracker.markFailed(executionId, result.message || 'Path planning failed');
                }

                this.wsServer.broadcast({
                    type: 'workflow_status',
                    data: this.automationTracker.getExecution(executionId)
                });
            } catch (err) {
                this.automationTracker.markFailed(executionId, String(err));
                this.wsServer.broadcast({
                    type: 'workflow_status',
                    data: this.automationTracker.getExecution(executionId)
                });
            }
        } else {
            this.automationTracker.markCompleted(executionId, { message: 'Non-navigation workflows not yet implemented' });
            this.wsServer.broadcast({
                type: 'workflow_status',
                data: this.automationTracker.getExecution(executionId)
            });
        }
    }

    /**
     * 获取所有节点
     */
    async getNodes(): Promise<NodeInfo[]> {
        return this.nodeRegistry.getAllNodes();
    }

    /**
     * 获取单个节点
     */
    async getNode(nodeId: string): Promise<NodeInfo | undefined> {
        return this.nodeRegistry.getNode(nodeId);
    }

    /**
     * 获取在线节点数量
     */
    async getOnlineNodeCount(): Promise<number> {
        return this.nodeRegistry.getOnlineCount();
    }

    /**
     * 检查服务状态
     */
    getStatus() {
        return {
            initialized: this.isInitialized,
            zenohConnected: this.zenohClient.isConnected(),
            totalNodes: this.nodeRegistry.getTotalCount(),
            onlineNodes: this.nodeRegistry.getOnlineCount(),
            wsClients: this.wsServer.getClientCount()
        };
    }

    /**
     * 获取 WebSocket 服务器实例（用于外部模块注册消息处理）
     */
    getWebSocketServer(): ZhoWebSocketServer {
        return this.wsServer;
    }

    /**
     * 获取 Zenoh 客户端实例
     */
    getZenohClient(): ZenohClient {
        return this.zenohClient;
    }

    /**
     * 销毁服务
     */
    dispose(): void {
        console.log('[ZhoCore] Disposing backend service...');
        this.onSpatialPointEmitter.dispose();
        this.automationTracker.dispose();
        this.workflowRegistry.dispose();
        this.contextIndexer.dispose();
        this.wsServer.dispose();
        this.nodeRegistry.dispose();
        this.zenohClient.disconnect();
    }
}
