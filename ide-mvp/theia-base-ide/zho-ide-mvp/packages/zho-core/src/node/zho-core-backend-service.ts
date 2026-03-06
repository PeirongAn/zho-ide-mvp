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
import { TaskContextManager } from './task-context-manager';
import { TaskEntity } from '../common/task-context';
import { ApprovalDecisionEngine } from './approval-decision-engine';
import { DashboardConfigGenerator } from './dashboard-config-generator';
import { AgentCore } from './agent-core';
import { CozeLlmAdapter } from './coze-llm-adapter';
import { ToolRegistry } from './tool-registry';
import { DAGExecutor } from './dag-executor';
import { WorkflowGenerator } from './workflow-generator';
import { createAgentRequest, AgentEvent } from '../common/agent-protocol';
import { WorkflowCatalogService } from './workflow-catalog-service';
import type { ZenohWorkflowEntry } from '../common/workflow-zenoh-protocol';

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
    private taskContextManager: TaskContextManager;
    private approvalEngine: ApprovalDecisionEngine;
    private dashboardGen: DashboardConfigGenerator;
    private agentCore: AgentCore | null = null;
    private cozeLlmAdapter: CozeLlmAdapter | null = null;
    private agentToolRegistry: ToolRegistry;
    private workflowCatalogService: WorkflowCatalogService;
    private isInitialized = false;
    private navMeshCache: any = null;
    private actorRegistry = new Map<string, number>();  // entityId → actorId
    private actorIdToEntity = new Map<number, string>(); // actorId → entityId
    private activeTaskByExecution = new Map<string, string>(); // executionId → taskContextId
    private waypointTracker = new Map<string, { total: number; reached: number; taskContextId: string; waypoints: { x: number; y: number; z: number }[]; executionId?: string }>(); // entityId → tracker
    private entityIdAliases = new Map<string, string>(); // UAID → shortId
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
        this.taskContextManager = new TaskContextManager();
        this.approvalEngine = new ApprovalDecisionEngine(this.automationTracker);
        this.dashboardGen = new DashboardConfigGenerator();
        this.workflowCatalogService = new WorkflowCatalogService(this.zenohClient);
        this.agentToolRegistry = new ToolRegistry();
        this.agentToolRegistry.registerBuiltins();
        if (this.cozeClient) {
            this.approvalEngine.setCozeClient(this.cozeClient as any);
        }
        this.setupAutomationEvents();
        this.setupTaskContextEvents();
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
            // 0a. 注册任务模板
            this.taskContextManager.registerTemplate({
                id: 'path_planning',
                name: '路径规划',
                taskType: 'path_planning',
                cozeWorkflowId: undefined,
                requiredCapabilities: ['locomotion'],
                inputSchema: {
                    startPos: { type: 'position', label: '起点', required: true },
                    endPos: { type: 'position', label: '终点', required: true },
                },
                defaultAllocation: 'collaborative',
                approvalPolicy: { mode: 'auto', riskThreshold: 0.6 },
                defaultDashboardConfig: {
                    layout: 'grid-2x2',
                    components: [
                        { id: 'progress', type: 'ProgressRing', title: '任务完成度' },
                        { id: 'eta', type: 'Countdown', title: '预估剩余' },
                        { id: 'steps', type: 'StepTracker', title: '执行进度' },
                        { id: 'time-compare', type: 'BarChart', title: '用时对比' },
                    ],
                },
            });

            // 0b. 注入 Coze 客户端（如果可用）
            if (this.cozeClient) {
                this.pathPlanningService.setCozeClient(this.cozeClient);
                console.log('[ZhoCore] CozeWorkflowClient injected into PathPlanningService');
            } else {
                console.log('[ZhoCore] No CozeWorkflowClient available, path planning will use fallback');
            }

            // 0c. 初始化 AgentCore
            this.initAgentCore();

            // 1. 启动节点注册中心
            this.nodeRegistry.start();

            // 2. 启动 WebSocket 服务
            this.wsServer.start(8081);

            // 3. 连接到 Zenoh（如果可用）
            // 注意：如果 zenohd 未启动，这里会失败，但不影响其他功能
            // 使用后台连接，不阻塞后端启动
            this.connectZenohInBackground();

            // 4. 启动 WorkflowCatalogService 并桥接事件到 WS
            this.workflowCatalogService.start().catch(err => {
                console.warn('[ZhoCore] WorkflowCatalogService start failed:', err);
            });
            this.setupWorkflowCatalogBridge();

            // 5. 设置事件监听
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
                this.workflowCatalogService.onZenohConnected();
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

                if (this.navMeshCache.obstacles && Array.isArray(this.navMeshCache.obstacles)) {
                    for (const obs of this.navMeshCache.obstacles) {
                        if (obs.id && obs.position) {
                            const displayName = obs.name || this.resolveDisplayName(obs.id);
                            this.nodeRegistry.register({
                                nodeId: obs.id,
                                nodeType: obs.type || 'object',
                                capabilities: [],
                                displayName,
                            });
                            this.wsServer.broadcast({
                                type: 'entity_update',
                                data: {
                                    entityId: obs.id,
                                    entityType: obs.type || 'object',
                                    category: 'object',
                                    displayName,
                                    pose: { x: obs.position.x, y: obs.position.y, z: obs.position.z, yaw: 0 },
                                    state: 'IDLE',
                                    extent: obs.extent || obs.size || undefined,
                                    objectMeta: {
                                        objectType: obs.type || 'obstacle',
                                        extent: obs.extent || obs.size || undefined,
                                        vertices: obs.vertices,
                                        isStatic: obs.isStatic ?? true,
                                        traversable: obs.traversable ?? false,
                                        material: obs.material,
                                        ueClass: obs.ueClass || obs.class,
                                        properties: obs.properties,
                                    },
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
                        displayName,
                    });
                    this.wsServer.broadcast({
                        type: 'entity_register',
                        data: {
                            entityId,
                            category,
                            displayName,
                            capabilities: msg.capabilities,
                            structuredCapabilities: msg.structuredCapabilities,
                        }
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

                const resolvedId = this.resolveEntityId(msg.entityId);

                if (msg.eventType === 'path_complete') {
                    this.handlePathCompleteEvent(resolvedId);
                } else if (msg.eventType === 'waypoint_reached') {
                    this.handleWaypointReached(resolvedId);
                }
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

        this.contextIndexer.onContextUpdate(event => {
            const resolvedId = this.resolveEntityId(event.entityId);
            const displayName = event.snapshot.displayName || this.resolveDisplayName(resolvedId);

            if (!this.nodeRegistry.getNode(resolvedId)) {
                this.nodeRegistry.register({
                    nodeId: resolvedId,
                    nodeType: event.snapshot.entityType || 'unknown',
                    capabilities: event.snapshot.capabilities || [],
                    displayName,
                });
            }

            this.wsServer.broadcast({
                type: 'entity_update',
                data: {
                    ...event.snapshot,
                    entityId: resolvedId,
                    category: event.snapshot.entityType,
                    displayName,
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
            // 发送工作流目录
            if (this.workflowCatalogService.size > 0) {
                this.wsServer.sendToClient(client.id, {
                    type: 'workflow_catalog',
                    data: {
                        workflows: this.workflowCatalogService.getAll(),
                        zenohConnected: this.workflowCatalogService.isZenohConnected,
                    },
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
                this.handlePathPlanViaAgent(clientId, message.data);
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

            case 'agent_request':
                this.handleAgentRequest(clientId, message.data);
                break;

            case 'register_agent_workflow':
                this.handleRegisterAgentWorkflow(clientId, message.data);
                break;

            case 'publish_workflow_coze':
                this.handlePublishWorkflowToCoze(clientId, message.data);
                break;

            case 'publish_metadata':
                this.handlePublishMetadata(clientId, message.data);
                break;

            case 'get_workflow_catalog':
                this.wsServer.sendToClient(clientId, {
                    type: 'workflow_catalog',
                    data: {
                        workflows: this.workflowCatalogService.getAll(),
                        zenohConnected: this.workflowCatalogService.isZenohConnected,
                    },
                });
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
     * 桥接 WorkflowCatalogService 事件到 WebSocket，
     * 使前端 right-workflow 和 task-panel 实时感知目录变更和 Agent 执行状态。
     */
    private setupWorkflowCatalogBridge(): void {
        this.workflowCatalogService.onCatalogChanged(workflows => {
            this.wsServer.broadcast({
                type: 'workflow_catalog',
                data: { workflows, zenohConnected: this.workflowCatalogService.isZenohConnected },
            });
        });

        this.workflowCatalogService.onWorkflowSelected(msg => {
            this.wsServer.broadcast({
                type: 'agent_workflow_selected',
                data: msg,
            });
        });

        this.workflowCatalogService.onExecutionEvent(msg => {
            this.wsServer.broadcast({
                type: 'agent_execution_event',
                data: msg,
            });
        });

        this.workflowCatalogService.onExecutionComplete(msg => {
            this.wsServer.broadcast({
                type: 'agent_execution_complete',
                data: msg,
            });
        });
    }

    /**
     * 初始化 AgentCore — 统一编排中枢
     */
    private initAgentCore(): void {
        try {
            this.cozeLlmAdapter = new CozeLlmAdapter(
                (this.cozeClient as any) || {
                    getConfig: () => ({ agentLlmWorkflowId: '' }),
                    runWorkflow: async () => ({ code: -1, msg: 'no client', data: { execute_id: '', output: '', execute_status: 'Failed' } }),
                    isAvailable: async () => false,
                }
            );

            this.wireToolExecutors();

            const dagExecutor = new DAGExecutor(this.cozeLlmAdapter, this.agentToolRegistry);
            const workflowGenerator = new WorkflowGenerator(this.cozeLlmAdapter, this.agentToolRegistry);

            this.agentCore = new AgentCore({
                llm: this.cozeLlmAdapter,
                toolRegistry: this.agentToolRegistry,
                dagExecutor,
                workflowGenerator,
                catalogService: this.workflowCatalogService,
                cozeClient: this.cozeClient as any,
                approvalCallback: async (nodeId, promptData) => {
                    return new Promise(resolve => {
                        const approvalId = `agent-approval-${Date.now()}`;
                        this.wsServer.broadcast({
                            type: 'agent_approval_needed',
                            data: { approvalId, nodeId, promptData },
                        });
                        this.pendingInterrupts.set(approvalId, {
                            resolve: (decision) => resolve({
                                approved: decision.decision === 'APPROVE',
                                data: { reason: decision.reason },
                            }),
                            workflowId: 'agent',
                            executeId: approvalId,
                        });
                    });
                },
            });

            const cozePathPlanId = (this.cozeClient as any)?.getConfig?.()?.pathPlanningWorkflowId || '';
            const existingCoze = this.workflowCatalogService.getById(`coze_${cozePathPlanId}`);
            const pathPlanEntry: ZenohWorkflowEntry = {
                id: 'wf_path_planning',
                name: '路径规划',
                description: '为实体规划从起点到终点的路径',
                version: 1,
                source: 'config',
                actions: ['path_plan', 'path_planning'],
                keywords: ['路径', '规划', 'path', 'plan', 'navigate'],
                applicableEntityTypes: ['machine'],
                cozeWorkflowId: cozePathPlanId,
                dag: existingCoze?.dag ?? {
                    nodes: [
                        { id: 'start_0', type: 'start', position: { x: 250, y: 0 }, data: { label: '开始' } },
                        { id: 'code_1', type: 'code', position: { x: 250, y: 150 }, data: { label: '路径计算' } },
                        { id: 'end_0', type: 'end', position: { x: 250, y: 300 }, data: { label: '结束' } },
                    ],
                    edges: [
                        { id: 'e_s_c', source: 'start_0', target: 'code_1' },
                        { id: 'e_c_e', source: 'code_1', target: 'end_0' },
                    ],
                },
                createdAt: Date.now(),
                updatedAt: Date.now(),
            };
            this.workflowCatalogService.register(pathPlanEntry);
            this.agentCore.registerWorkflow({
                id: pathPlanEntry.id,
                name: pathPlanEntry.name,
                description: pathPlanEntry.description,
                actions: pathPlanEntry.actions,
                keywords: pathPlanEntry.keywords,
                cozeWorkflowId: pathPlanEntry.cozeWorkflowId,
            });

            this.agentCore.onAgentEvent(event => {
                this.wsServer.broadcast({
                    type: 'agent_event',
                    data: event,
                });
                this.bridgeAgentEventToWorkflowPanel(event);
            });

            console.log('[ZhoCore] AgentCore initialized successfully');
        } catch (err) {
            console.warn('[ZhoCore] AgentCore initialization failed, will use legacy flow:', err);
        }
    }

    private agentExecutionId?: string;

    /**
     * 将 AgentCore 事件桥接到右侧工作流面板：
     *  - workflow_generated → 广播 workflow_definition（推送到设计器）
     *  - node_started / node_completed → 广播 workflow_node（驱动运行 Tab）
     *  - completed / failed → 广播 workflow_complete
     */
    private bridgeAgentEventToWorkflowPanel(event: AgentEvent): void {
        if (event.eventType === 'workflow_generated' && event.data?.workflowDefinition) {
            this.agentExecutionId = `agent-${event.requestId}`;
            this.wsServer.broadcast({
                type: 'workflow_definition',
                data: event.data.workflowDefinition,
            });
        }

        const execId = this.agentExecutionId || `agent-${event.requestId}`;

        switch (event.eventType) {
            case 'node_started':
                this.wsServer.broadcast({
                    type: 'workflow_node',
                    data: {
                        executionId: execId,
                        nodeId: event.nodeId || event.data?.nodeType as string || 'unknown',
                        nodeName: event.message || 'Node',
                        status: 'started',
                        workflowName: event.data?.dagName as string,
                    },
                });
                break;
            case 'node_completed':
                this.wsServer.broadcast({
                    type: 'workflow_node',
                    data: {
                        executionId: execId,
                        nodeId: event.nodeId || event.data?.nodeType as string || 'unknown',
                        nodeName: event.message || 'Node',
                        status: 'completed',
                        output: event.data?.output,
                    },
                });
                break;
            case 'completed':
                this.wsServer.broadcast({
                    type: 'workflow_complete',
                    data: { executionId: execId, status: 'completed', output: { message: event.message } },
                });
                this.agentExecutionId = undefined;
                break;
            case 'failed':
                this.wsServer.broadcast({
                    type: 'workflow_complete',
                    data: { executionId: execId, status: 'failed', output: { message: event.message } },
                });
                this.agentExecutionId = undefined;
                break;
        }
    }

    /**
     * 将 ToolRegistry 中的占位 execute 绑定到实际实现
     */
    private wireToolExecutors(): void {
        const pathPlanTool = this.agentToolRegistry.get('path_plan');
        if (pathPlanTool) {
            pathPlanTool.execute = async (params) => {
                const result = await this.pathPlanningService.planPath({
                    entityId: params.entityId as string,
                    startPos: params.startPos as any,
                    endPos: params.endPos as any,
                    entityType: params.entityType as string,
                    navMeshBounds: this.navMeshCache?.bounds,
                });
                return result;
            };
        }

        const execPathTool = this.agentToolRegistry.get('execute_path');
        if (execPathTool) {
            execPathTool.execute = async (params) => {
                await this.pathPlanningService.executePath(
                    params.entityId as string,
                    params.waypoints as any[],
                );
                return { status: 'success' };
            };
        }

        const teleportTool = this.agentToolRegistry.get('teleport');
        if (teleportTool) {
            teleportTool.execute = async (params) => {
                if (this.zenohClient.isConnected()) {
                    const topic = `zho/entity/${params.entityId}/control/teleport`;
                    await this.zenohClient.publish(topic, JSON.stringify({
                        entityId: params.entityId,
                        pose: params.pose,
                        timestamp: Date.now(),
                    }));
                    return { status: 'success' };
                }
                throw new Error('Zenoh not connected');
            };
        }

        const zenohTool = this.agentToolRegistry.get('zenoh_publish');
        if (zenohTool) {
            zenohTool.execute = async (params) => {
                if (this.zenohClient.isConnected()) {
                    await this.zenohClient.publish(
                        params.topic as string,
                        JSON.stringify(params.payload),
                    );
                    return { status: 'success' };
                }
                throw new Error('Zenoh not connected');
            };
        }

        const entityStatusTool = this.agentToolRegistry.get('get_entity_status');
        if (entityStatusTool) {
            entityStatusTool.execute = async (params) => {
                const contexts = this.contextIndexer.getAllContexts();
                const found = contexts.find((c: any) => c.entityId === params.entityId);
                return found || { entityId: params.entityId, status: 'unknown' };
            };
        }

        if (this.cozeLlmAdapter) {
            const llmTool = this.agentToolRegistry.get('llm_query');
            if (llmTool) {
                const adapter = this.cozeLlmAdapter;
                llmTool.execute = async (params) => {
                    const result = await adapter.query(
                        params.systemPrompt as string,
                        params.userMessage as string,
                        { temperature: params.temperature as number },
                    );
                    return { output: result };
                };
            }
        }
    }

    /**
     * 处理 Agent 请求（统一入口）
     */
    private async handleAgentRequest(clientId: string, data: any): Promise<void> {
        if (!this.agentCore) {
            this.wsServer.sendToClient(clientId, {
                type: 'agent_result',
                data: { type: 'error', message: 'AgentCore not initialized' },
            });
            return;
        }

        const request = createAgentRequest(
            data.source || 'ui',
            {
                naturalLanguage: data.naturalLanguage || data.message,
                structuredIntent: data.structuredIntent,
                context: data.context,
            },
        );

        const action = await this.agentCore.process(request);

        this.wsServer.sendToClient(clientId, {
            type: 'agent_result',
            data: { requestId: request.id, ...action },
        });

        if (action.type === 'use_workflow' && action.workflowId) {
            console.log(`[ZhoCore] Agent selected workflow: ${action.workflowId}`);
        }
    }

    private handleRegisterAgentWorkflow(clientId: string, data: any): void {
        if (!data) {
            this.wsServer.sendToClient(clientId, {
                type: 'register_workflow_result',
                data: { success: false, error: 'Invalid data' },
            });
            return;
        }

        try {
            const name: string = data.name || 'Unnamed Workflow';
            const description: string = data.description || '';
            const keywords = this.extractKeywords(name, description);
            const wfId = data.id || `wf_custom_${Date.now()}`;

            const catalogEntry: ZenohWorkflowEntry = {
                id: wfId,
                name,
                description,
                version: data.version || 1,
                source: 'designer',
                actions: keywords,
                keywords,
                applicableEntityTypes: data.applicableEntityTypes,
                dag: data.nodes ? { nodes: data.nodes, edges: data.edges || [], inputSchema: data.inputSchema } : undefined,
                createdAt: data.createdAt || Date.now(),
                updatedAt: Date.now(),
            };
            this.workflowCatalogService.register(catalogEntry);

            if (this.agentCore) {
                this.agentCore.registerWorkflow({
                    id: wfId,
                    name,
                    description,
                    actions: keywords,
                    keywords,
                    dag: data,
                });
            }

            console.log(`[ZhoCore] Registered workflow to catalog + agent: ${name} (keywords: ${keywords.join(', ')})`);
            this.wsServer.sendToClient(clientId, {
                type: 'register_workflow_result',
                data: { success: true, workflowId: wfId, name },
            });
        } catch (err) {
            this.wsServer.sendToClient(clientId, {
                type: 'register_workflow_result',
                data: { success: false, error: String(err) },
            });
        }
    }

    private extractKeywords(name: string, description: string): string[] {
        const text = `${name} ${description}`.toLowerCase();
        const keywords: string[] = [];
        const patterns: Array<[RegExp, string]> = [
            [/路径|规划|path|plan|navigate/g, 'path_plan'],
            [/审批|approve|approval/g, 'approval'],
            [/分析|analyze|analysis/g, 'analyze'],
            [/安全|safety|security/g, 'safety_check'],
            [/监控|monitor/g, 'monitor'],
            [/报告|report/g, 'report'],
        ];
        for (const [regex, action] of patterns) {
            if (regex.test(text)) keywords.push(action);
        }
        const nameTokens = name.split(/[\s_\-,，]+/).filter(t => t.length >= 2);
        keywords.push(...nameTokens);
        return [...new Set(keywords)];
    }

    /**
     * 泳道面板元数据/路径点输入 → 发布到 Zenoh + 广播通知
     */
    private async handlePublishMetadata(_clientId: string, data: any): Promise<void> {
        if (!data) return;
        const { entityId, dataType, payload, timestamp } = data;
        console.log(`[ZhoCore] Metadata published: ${entityId} -> ${dataType}`, payload);

        if (this.zenohClient) {
            try {
                const topic = `zho/metadata/${entityId}/${dataType}`;
                const buf = new TextEncoder().encode(JSON.stringify({ entityId, dataType, payload, timestamp }));
                await this.zenohClient.publish(topic, buf);
            } catch (err) {
                console.warn('[ZhoCore] Failed to publish metadata to Zenoh:', err);
            }
        }

        this.wsServer.broadcast({
            type: 'metadata_published',
            data: { entityId, dataType, payload, timestamp },
        });

        if (this.agentCore) {
            this.agentCore.notifyExternalTask({
                source: 'swimlane_input',
                taskType: dataType === 'waypoint' ? 'manual_waypoint' : 'metadata',
                entityId,
                phase: 'published',
                detail: payload,
            });
        }
    }

    private async handlePublishWorkflowToCoze(clientId: string, data: any): Promise<void> {
        if (!data) {
            this.wsServer.sendToClient(clientId, {
                type: 'publish_workflow_result',
                data: { success: false, error: 'No workflow data' },
            });
            return;
        }

        try {
            const config = this.loadCozeConfig();
            if (!config.runtimeUrl || !config.token || !config.spaceId) {
                throw new Error('Coze config incomplete: runtimeUrl, token, spaceId required');
            }

            const result = await this.publishToCozeStudio(config, data);

            this.wsServer.broadcast({
                type: 'publish_workflow_result',
                data: result,
            });

            if (result.success && result.workflowId) {
                const name: string = data.name || 'Published Workflow';
                const keywords = this.extractKeywords(name, data.description || '');
                const wfId = data.id || `wf_coze_${Date.now()}`;

                const catalogEntry: ZenohWorkflowEntry = {
                    id: wfId,
                    name,
                    description: data.description || '',
                    version: data.version || 1,
                    source: 'coze',
                    actions: keywords,
                    keywords,
                    cozeWorkflowId: result.workflowId,
                    dag: data.nodes ? { nodes: data.nodes, edges: data.edges || [], inputSchema: data.inputSchema } : undefined,
                    createdAt: data.createdAt || Date.now(),
                    updatedAt: Date.now(),
                };
                this.workflowCatalogService.register(catalogEntry);

                if (this.agentCore) {
                    this.agentCore.registerWorkflow({
                        id: wfId,
                        name,
                        description: data.description || '',
                        actions: keywords,
                        keywords,
                        cozeWorkflowId: result.workflowId,
                        dag: data,
                    });
                }
                console.log(`[ZhoCore] Published & registered Coze workflow: ${name} → ${result.workflowId}`);
            }
        } catch (err) {
            console.error('[ZhoCore] Coze publish failed:', err);
            this.wsServer.sendToClient(clientId, {
                type: 'publish_workflow_result',
                data: { success: false, error: String(err) },
            });
        }
    }

    private async publishToCozeStudio(config: any, wf: any): Promise<{ success: boolean; workflowId?: string; error?: string }> {
        const fetchModule = await import('node-fetch');
        const fetch = fetchModule.default;

        const cozeApi = async (path: string, body: Record<string, unknown>) => {
            const url = `${config.runtimeUrl}${path}`;
            const res = await fetch(url, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${config.token}`,
                },
                body: JSON.stringify(body),
            });
            if (!res.ok) {
                const text = await res.text();
                throw new Error(`Coze API ${path}: ${res.status} ${text}`);
            }
            const json = await res.json() as any;
            return json.data ?? json;
        };

        const createRes = await cozeApi('/api/workflow_api/create', {
            space_id: config.spaceId,
            name: wf.name || 'IDE Workflow',
            desc: wf.description || '',
        });

        if (!createRes?.workflow_id) {
            return { success: false, error: 'Coze API did not return workflow_id' };
        }
        const workflowId = createRes.workflow_id;

        const schema = this.workflowToFDL(wf);
        await cozeApi('/api/workflow_api/save', {
            workflow_id: workflowId,
            space_id: config.spaceId,
            schema: JSON.stringify(schema),
            name: wf.name || 'IDE Workflow',
            desc: wf.description || '',
        });

        await cozeApi('/api/workflow_api/publish', {
            workflow_id: workflowId,
            space_id: config.spaceId,
        });

        return { success: true, workflowId };
    }

    private workflowToFDL(wf: any): Record<string, unknown> {
        const nodeTypeMap: Record<string, string> = {
            start: 'Start', end: 'End', llm: 'LLM',
            code: 'Code', question: 'Question', condition: 'If',
        };

        const fdlNodes = (wf.nodes || []).map((n: any) => {
            const base: Record<string, unknown> = {
                id: n.id,
                type: nodeTypeMap[n.type] || n.type,
                name: n.data?.label || n.id,
                position: n.position,
            };
            if (n.type === 'llm') {
                base.config = {
                    model: n.data?.model || 'qwen2.5:7b',
                    system_prompt: n.data?.systemPrompt || '',
                    temperature: n.data?.temperature ?? 0.3,
                };
            } else if (n.type === 'code') {
                base.config = { code: n.data?.code || '' };
            } else if (n.type === 'question') {
                base.config = {
                    prompt: n.data?.prompt || '',
                    options: n.data?.options || ['APPROVE', 'REJECT'],
                    interrupt_type: 'question',
                };
            } else if (n.type === 'condition') {
                base.config = { expression: n.data?.expression || '' };
            }
            return base;
        });

        return {
            version: '1.0',
            nodes: fdlNodes,
            edges: (wf.edges || []).map((e: any) => ({
                id: e.id, source: e.source, target: e.target,
                source_handle: e.sourceHandle, label: e.label,
            })),
        };
    }

    private loadCozeConfig(): any {
        try {
            const path = require('path');
            const fs = require('fs');
            const configPath = path.resolve(__dirname, '../../../../configs/coze-config.json');
            const raw = fs.readFileSync(configPath, 'utf-8');
            return JSON.parse(raw);
        } catch (err) {
            console.warn('[ZhoCore] Failed to load coze-config.json:', err);
            return {};
        }
    }

    /**
     * 辅助地图 plan_path → 经 AgentCore 统一调度（与 task-panel 对等）
     */
    private async handlePathPlanViaAgent(clientId: string, data: any): Promise<void> {
        if (!data?.entityId || !data?.startPos || !data?.endPos) {
            console.warn(`[ZhoCore] Invalid plan_path request from ${clientId}`);
            this.wsServer.sendToClient(clientId, {
                type: 'path_plan_result',
                data: { status: 'failed', waypoints: [], message: 'Invalid request' },
            });
            return;
        }

        const agentDisplayName = this.resolveDisplayName(data.entityId);
        console.log(`[ZhoCore] Path plan via Agent: ${agentDisplayName} (${data.entityId}) → (${data.endPos.x?.toFixed(0)}, ${data.endPos.y?.toFixed(0)})`);

        if (this.agentCore) {
            const request = createAgentRequest('minimap', {
                naturalLanguage: `为实体 ${agentDisplayName} 规划路径，从 (${data.startPos.x?.toFixed(0)}, ${data.startPos.y?.toFixed(0)}) 到 (${data.endPos.x?.toFixed(0)}, ${data.endPos.y?.toFixed(0)})`,
                structuredIntent: {
                    action: 'path_plan',
                    params: {
                        entityId: data.entityId,
                        startPos: data.startPos,
                        endPos: data.endPos,
                        entityType: data.entityType,
                    },
                    entityId: data.entityId,
                },
                context: { source: 'minimap', entityId: data.entityId },
            });

            this.wsServer.broadcast({
                type: 'agent_event',
                data: {
                    requestId: request.id,
                    eventType: 'thinking',
                    message: `[辅助地图] 路径规划: ${agentDisplayName}`,
                    timestamp: Date.now(),
                },
            });

            const action = await this.agentCore.process(request);

            this.wsServer.broadcast({
                type: 'agent_result',
                data: { requestId: request.id, source: 'minimap', ...action },
            });

            console.log(`[ZhoCore] Agent path plan result: ${action.type} - ${action.message}`);
        }

        await this.handlePathPlanRequest(clientId, data);
    }

    /**
     * 路径规划专用执行 — TaskContext、审批、waypoints 提取等特化逻辑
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
     * 同样由 TaskContext 驱动——如果 Coze 失败则 fallback 到 handlePathPlanSync，
     * 后者会自己创建一个新的 TaskContext。
     */
    private async handlePathPlanStream(clientId: string, data: any): Promise<void> {
        const executionId = `pp-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
        const config = this.cozeClient!.getConfig?.() || {} as any;
        const workflowId = config.pathPlanningWorkflowId || '7610608537433014272';

        const entityId = data.entityId;
        const displayName = this.resolveDisplayName(entityId);

        const entities: TaskEntity[] = [{
            entityId,
            role: 'primary',
            category: 'machine',
            displayName,
        }];

        const taskCtx = this.taskContextManager.createTask(
            'path_planning',
            { startPos: data.startPos, endPos: data.endPos, entityType: data.entityType },
            entities,
            { source: 'coze_stream', clientId, cozeWorkflowId: workflowId },
        );
        const taskId = taskCtx.id;
        this.activeTaskByExecution.set(executionId, taskId);

        if (this.agentCore) {
            this.agentCore.notifyExternalTask({
                source: 'minimap',
                taskType: 'path_planning',
                entityId,
                phase: 'created',
                detail: { startPos: data.startPos, endPos: data.endPos, taskContextId: taskId, cozeWorkflowId: workflowId },
            });
        }

        this.taskContextManager.transitionPhase(taskId, 'planning');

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
                        this.taskContextManager.recordMachineStep(taskId, {
                            stepId: event.data.node_id || 'unknown',
                            stepName: event.data.node_name || event.data.node_id || 'Node',
                            startedAt: Date.now(),
                            success: true,
                        });
                        this.wsServer.broadcast({
                            type: 'workflow_node',
                            data: {
                                executionId,
                                nodeId: event.data.node_id || 'unknown',
                                nodeName: event.data.node_name || event.data.node_id || 'Node',
                                status: 'started',
                                taskContextId: taskId,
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
                                taskContextId: taskId,
                            }
                        });
                    }
                }
            );

            if (result.interrupted && result.interruptData) {
                this.taskContextManager.transitionPhase(taskId, 'awaiting_approval');
                const approvalPresentedAt = Date.now();

                this.wsServer.broadcast({
                    type: 'workflow_interrupt',
                    data: {
                        executionId,
                        workflowName: '路径规划',
                        entityId,
                        entityDisplayName: displayName,
                        taskContextId: taskId,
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

                const decisionLatencyMs = Date.now() - approvalPresentedAt;

                if (decision.decision === 'APPROVE') {
                    this.taskContextManager.recordDecision(taskId, {
                        decision: 'approve', decidedBy: 'human',
                        decidedAt: Date.now(), latencyMs: decisionLatencyMs, reason: decision.reason,
                    });
                    this.taskContextManager.recordHumanIntervention(taskId, 'approve', decisionLatencyMs);
                    this.taskContextManager.transitionPhase(taskId, 'approved');

                    const resumeResult = await this.cozeClient!.resumeWorkflow!(
                        workflowId,
                        result.executeId,
                        'APPROVE',
                        'ide-user',
                        decision.reason,
                    );
                    console.log(`[ZhoCore] Workflow resumed: executeId=${resumeResult.executeId}`);
                } else {
                    this.taskContextManager.recordDecision(taskId, {
                        decision: 'reject', decidedBy: 'human',
                        decidedAt: Date.now(), latencyMs: decisionLatencyMs, reason: decision.reason,
                    });
                    this.taskContextManager.recordHumanIntervention(taskId, 'reject', decisionLatencyMs);
                    this.taskContextManager.completeTask(taskId, 'failed', { message: 'Rejected by user' });

                    this.wsServer.broadcast({
                        type: 'workflow_complete',
                        data: { executionId, status: 'failed', output: { message: 'Rejected by user' }, taskContextId: taskId }
                    });
                    this.wsServer.sendToClient(clientId, {
                        type: 'path_plan_result',
                        data: { status: 'failed', waypoints: [], message: 'Rejected by user', entityId, taskContextId: taskId }
                    });
                    this.activeTaskByExecution.delete(executionId);
                    return;
                }
            }

            const waypoints = this.extractWaypointsFromCozeOutput(result);
            if (!waypoints || waypoints.length < 2) {
                console.warn('[ZhoCore] Coze 未返回有效路径点，降级到本地计算。Coze output:', JSON.stringify(result).slice(0, 500));
                this.taskContextManager.completeTask(taskId, 'failed', { message: 'Coze 无有效路径，降级' });
                this.activeTaskByExecution.delete(executionId);
                this.wsServer.broadcast({
                    type: 'workflow_node',
                    data: { executionId, nodeId: 'coze_fallback', nodeName: 'Coze 无路径 → 本地计算', status: 'started', taskContextId: taskId }
                });
                await this.handlePathPlanSync(clientId, data);
                return;
            }

            this.taskContextManager.setPlanResult(taskId, { waypoints, source: 'coze' });

            if (!result.interrupted) {
                this.taskContextManager.transitionPhase(taskId, 'awaiting_approval');
                const approvalPresentedAt = Date.now();

                this.wsServer.broadcast({
                    type: 'workflow_node',
                    data: { executionId, nodeId: 'approval', nodeName: '人工审批', status: 'started', taskContextId: taskId }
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
                        taskContextId: taskId,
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

                const decisionLatencyMs = Date.now() - approvalPresentedAt;

                if (localDecision.decision !== 'APPROVE') {
                    this.taskContextManager.recordDecision(taskId, {
                        decision: 'reject', decidedBy: 'human',
                        decidedAt: Date.now(), latencyMs: decisionLatencyMs, reason: localDecision.reason,
                    });
                    this.taskContextManager.recordHumanIntervention(taskId, 'reject', decisionLatencyMs);
                    this.taskContextManager.completeTask(taskId, 'failed', { message: `用户拒绝: ${localDecision.reason || ''}` });

                    this.wsServer.broadcast({
                        type: 'workflow_node',
                        data: { executionId, nodeId: 'approval', nodeName: '人工审批', status: 'failed', taskContextId: taskId }
                    });
                    this.wsServer.broadcast({
                        type: 'workflow_complete',
                        data: { executionId, status: 'failed', output: { message: `用户拒绝: ${localDecision.reason || ''}` }, taskContextId: taskId }
                    });
                    this.wsServer.sendToClient(clientId, {
                        type: 'path_plan_result',
                        data: { status: 'rejected', waypoints: [], entityId, message: localDecision.reason || '用户拒绝', taskContextId: taskId }
                    });
                    this.activeTaskByExecution.delete(executionId);
                    return;
                }

                this.taskContextManager.recordDecision(taskId, {
                    decision: 'approve', decidedBy: 'human',
                    decidedAt: Date.now(), latencyMs: decisionLatencyMs, reason: localDecision.reason,
                });
                this.taskContextManager.recordHumanIntervention(taskId, 'approve', decisionLatencyMs);
                this.taskContextManager.transitionPhase(taskId, 'approved');

                this.wsServer.broadcast({
                    type: 'workflow_node',
                    data: { executionId, nodeId: 'approval', nodeName: '人工审批', status: 'completed', taskContextId: taskId }
                });
            }

            this.wsServer.broadcast({
                type: 'workflow_complete',
                data: { executionId, status: 'completed', output: { waypointCount: waypoints.length }, taskContextId: taskId }
            });
            this.wsServer.sendToClient(clientId, {
                type: 'path_plan_result',
                data: { status: 'success', waypoints, entityId, taskContextId: taskId }
            });
        } catch (error) {
            console.error('[ZhoCore] Stream workflow failed, falling back to local planning:', error);
            try { this.taskContextManager.completeTask(taskId, 'failed', { error: String(error) }); } catch { /* may already be completed */ }
            this.activeTaskByExecution.delete(executionId);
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
     * 同步路径规划 — 用 TaskContext 驱动全流程，计算 waypoints 后进入审批环节
     */
    private async handlePathPlanSync(clientId: string, data: any): Promise<void> {
        const executionId = `pp-sync-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
        const entityId = data.entityId;
        const displayName = this.resolveDisplayName(entityId);

        const entities: TaskEntity[] = [{
            entityId,
            role: 'primary',
            category: 'machine',
            displayName,
        }];

        const taskCtx = this.taskContextManager.createTask(
            'path_planning',
            { startPos: data.startPos, endPos: data.endPos, entityType: data.entityType },
            entities,
            { source: 'sync', clientId },
        );
        const taskId = taskCtx.id;
        this.activeTaskByExecution.set(executionId, taskId);

        if (this.agentCore) {
            this.agentCore.notifyExternalTask({
                source: 'minimap',
                taskType: 'path_planning',
                entityId,
                phase: 'created',
                detail: { startPos: data.startPos, endPos: data.endPos, taskContextId: taskId },
            });
        }

        const template = this.taskContextManager.getTemplate('path_planning');
        if (template) {
            this.dashboardGen.generate(taskCtx, template).then(config => {
                const ctx = this.taskContextManager.getTask(taskId);
                if (ctx) {
                    ctx.dashboardConfig = config;
                    ctx.updatedAt = Date.now();
                    console.log(`[ZhoCore] Dashboard config generated for task ${taskId}: ${config.components.length} components`);
                }
            }).catch(err => {
                console.warn(`[ZhoCore] Dashboard generation failed for task ${taskId}:`, err);
            });
        }

        this.taskContextManager.transitionPhase(taskId, 'planning');

        const inputParseStart = Date.now();
        this.wsServer.broadcast({
            type: 'workflow_node',
            data: {
                executionId,
                nodeId: 'input_parse',
                nodeName: '输入解析',
                status: 'started',
                workflowName: '路径规划',
                entityDisplayName: displayName,
                taskContextId: taskId,
            }
        });

        try {
            this.taskContextManager.recordMachineStep(taskId, {
                stepId: 'input_parse', stepName: '输入解析',
                startedAt: inputParseStart, completedAt: Date.now(), success: true,
            });
            this.wsServer.broadcast({
                type: 'workflow_node',
                data: { executionId, nodeId: 'input_parse', nodeName: '输入解析', status: 'completed', taskContextId: taskId }
            });

            const pathCalcStart = Date.now();
            this.wsServer.broadcast({
                type: 'workflow_node',
                data: { executionId, nodeId: 'path_calc', nodeName: '路径计算', status: 'started', taskContextId: taskId }
            });

            const result = await this.pathPlanningService.planPath({
                entityId: data.entityId,
                startPos: data.startPos,
                endPos: data.endPos,
                entityType: data.entityType,
                navMeshBounds: this.navMeshCache?.bounds,
            });

            if (result.status === 'failed') {
                this.taskContextManager.recordMachineStep(taskId, {
                    stepId: 'path_calc', stepName: '路径计算',
                    startedAt: pathCalcStart, completedAt: Date.now(), success: false,
                });
                this.wsServer.broadcast({
                    type: 'workflow_node',
                    data: { executionId, nodeId: 'path_calc', nodeName: '路径计算', status: 'failed', taskContextId: taskId }
                });
                this.wsServer.broadcast({
                    type: 'workflow_complete',
                    data: { executionId, status: 'failed', output: { message: result.message }, taskContextId: taskId }
                });
                this.taskContextManager.completeTask(taskId, 'failed', { message: result.message });
                this.wsServer.sendToClient(clientId, { type: 'path_plan_result', data: result });
                this.activeTaskByExecution.delete(executionId);
                return;
            }

            this.taskContextManager.recordMachineStep(taskId, {
                stepId: 'path_calc', stepName: '路径计算',
                startedAt: pathCalcStart, completedAt: Date.now(), success: true,
            });
            this.wsServer.broadcast({
                type: 'workflow_node',
                data: { executionId, nodeId: 'path_calc', nodeName: '路径计算', status: 'completed', taskContextId: taskId }
            });

            const waypoints = result.waypoints || [];
            this.taskContextManager.setPlanResult(taskId, {
                waypoints,
                totalDistance: result.totalDistance,
                estimatedSeconds: result.estimatedTimeSeconds,
            });

            // ── 审批决策引擎 ──
            const template = this.taskContextManager.getTemplate('path_planning');
            const approvalPolicy = template?.approvalPolicy ?? { mode: 'auto' as const };
            const taskCtx = this.taskContextManager.getTask(taskId)!;
            const engineDecision = await this.approvalEngine.evaluate(taskCtx, approvalPolicy);
            console.log(`[ZhoCore] ApprovalEngine: needsApproval=${engineDecision.needsApproval}, confidence=${engineDecision.confidence}, by=${engineDecision.decidedBy}, reason=${engineDecision.reason}`);

            if (!engineDecision.needsApproval) {
                // 自动审批 — 跳过人工审批
                this.taskContextManager.recordDecision(taskId, {
                    decision: 'approve', decidedBy: 'auto',
                    decidedAt: Date.now(), latencyMs: 0, reason: engineDecision.reason,
                });
                this.taskContextManager.transitionPhase(taskId, 'approved');

                this.wsServer.broadcast({
                    type: 'workflow_node',
                    data: { executionId, nodeId: 'approval', nodeName: '自动审批', status: 'completed', taskContextId: taskId }
                });
                this.wsServer.broadcast({
                    type: 'workflow_complete',
                    data: { executionId, status: 'completed', output: { waypointCount: waypoints.length, autoApproved: true }, taskContextId: taskId }
                });
                this.wsServer.sendToClient(clientId, {
                    type: 'path_plan_result',
                    data: { ...result, taskContextId: taskId }
                });
            } else {
                // 需要人工审批
                this.taskContextManager.transitionPhase(taskId, 'awaiting_approval');
                const approvalPresentedAt = Date.now();

                this.wsServer.broadcast({
                    type: 'workflow_node',
                    data: { executionId, nodeId: 'approval', nodeName: '人工审批', status: 'started', taskContextId: taskId }
                });

                const startPt = waypoints[0] || data.startPos;
                const endPt = waypoints[waypoints.length - 1] || data.endPos;

                this.wsServer.broadcast({
                    type: 'workflow_interrupt',
                    data: {
                        executionId,
                        workflowName: '路径规划',
                        entityId,
                        entityDisplayName: displayName,
                        taskContextId: taskId,
                        interruptData: {
                            实体: displayName,
                            起点: `(${this.fmtNum(startPt.x)}, ${this.fmtNum(startPt.y)}, ${this.fmtNum(startPt.z)})`,
                            终点: `(${this.fmtNum(endPt.x)}, ${this.fmtNum(endPt.y)}, ${this.fmtNum(endPt.z)})`,
                            路径点数: waypoints.length,
                            审批原因: engineDecision.reason,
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

                const decisionLatencyMs = Date.now() - approvalPresentedAt;
                console.log(`[ZhoCore] Path plan decision: ${decision.decision} for ${executionId} (latency ${decisionLatencyMs}ms)`);

                if (decision.decision === 'APPROVE') {
                    this.taskContextManager.recordDecision(taskId, {
                        decision: 'approve',
                        decidedBy: 'human',
                        decidedAt: Date.now(),
                        latencyMs: decisionLatencyMs,
                        reason: decision.reason,
                    });
                    this.taskContextManager.recordHumanIntervention(taskId, 'approve', decisionLatencyMs);
                    this.taskContextManager.transitionPhase(taskId, 'approved');

                    this.wsServer.broadcast({
                        type: 'workflow_node',
                        data: { executionId, nodeId: 'approval', nodeName: '人工审批', status: 'completed', taskContextId: taskId }
                    });
                    this.wsServer.broadcast({
                        type: 'workflow_complete',
                        data: { executionId, status: 'completed', output: { waypointCount: waypoints.length }, taskContextId: taskId }
                    });
                    this.wsServer.sendToClient(clientId, {
                        type: 'path_plan_result',
                        data: { ...result, taskContextId: taskId }
                    });
                } else {
                    this.taskContextManager.recordDecision(taskId, {
                        decision: 'reject',
                        decidedBy: 'human',
                        decidedAt: Date.now(),
                        latencyMs: decisionLatencyMs,
                        reason: decision.reason,
                    });
                    this.taskContextManager.recordHumanIntervention(taskId, 'reject', decisionLatencyMs);
                    this.taskContextManager.transitionPhase(taskId, 'rejected');
                    this.taskContextManager.completeTask(taskId, 'failed', { message: `用户拒绝: ${decision.reason || ''}` });

                    this.wsServer.broadcast({
                        type: 'workflow_node',
                        data: { executionId, nodeId: 'approval', nodeName: '人工审批', status: 'failed', taskContextId: taskId }
                    });
                    this.wsServer.broadcast({
                        type: 'workflow_complete',
                        data: { executionId, status: 'failed', output: { message: `用户拒绝: ${decision.reason || '无理由'}` }, taskContextId: taskId }
                    });
                    this.wsServer.sendToClient(clientId, {
                        type: 'path_plan_result',
                        data: { status: 'rejected', waypoints: [], entityId, message: decision.reason || '用户拒绝', taskContextId: taskId }
                    });
                    this.activeTaskByExecution.delete(executionId);
                }
            }
        } catch (error) {
            console.error('[ZhoCore] Path planning failed:', error);
            this.taskContextManager.completeTask(taskId, 'failed', { error: String(error) });
            this.wsServer.broadcast({
                type: 'workflow_complete',
                data: { executionId, status: 'failed', output: { error: String(error) }, taskContextId: taskId }
            });
            this.wsServer.sendToClient(clientId, {
                type: 'path_plan_result',
                data: { status: 'failed', waypoints: [], message: String(error), taskContextId: taskId }
            });
            this.activeTaskByExecution.delete(executionId);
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

        const taskContextId: string | undefined = data.taskContextId || this.findTaskForEntity(data.entityId);
        const estimatedSeconds = data.estimatedSeconds as number | undefined;

        if (taskContextId) {
            try {
                const calibrated = this.calibrateEstimate(estimatedSeconds, 'path_planning');
                this.taskContextManager.startExecution(taskContextId, calibrated);
                this.taskContextManager.recordHumanIntervention(taskContextId, 'execute_path');
                const execId = Array.from(this.activeTaskByExecution.entries()).find(([, tid]) => tid === taskContextId)?.[0];
                this.waypointTracker.set(data.entityId, {
                    total: data.waypoints.length,
                    reached: 0,
                    taskContextId,
                    waypoints: data.waypoints,
                    executionId: execId,
                });
            } catch { /* task may not exist */ }
        }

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
                data: { status: 'success', entityId: data.entityId, waypointCount: data.waypoints.length, taskContextId }
            });
        } catch (error) {
            console.error('[ZhoCore] Execute path failed:', error);
            if (taskContextId) {
                try { this.taskContextManager.completeTask(taskContextId, 'failed', { error: String(error) }); } catch { /* ignore */ }
            }
            this.wsServer.sendToClient(clientId, {
                type: 'execute_path_result',
                data: { status: 'failed', message: String(error), taskContextId }
            });
        }
    }

    /**
     * 查找某实体当前关联的、处于指定阶段的 TaskContext
     */
    private findTaskForEntity(entityId: string, ...phases: string[]): string | undefined {
        const allowed = phases.length > 0 ? phases : ['approved'];
        for (const [, taskId] of this.activeTaskByExecution) {
            const ctx = this.taskContextManager.getTask(taskId);
            if (ctx && ctx.entities.some(e => e.entityId === entityId) && allowed.includes(ctx.phase)) {
                return taskId;
            }
        }
        return undefined;
    }

    /**
     * 处理 path_complete 实体事件：将关联任务标记为 completed
     */
    private handlePathCompleteEvent(entityId: string): void {
        const taskId = this.findTaskForEntity(entityId, 'executing', 'approved');
        if (!taskId) return;

        try {
            this.taskContextManager.completeTask(taskId, 'success', { completedBy: 'path_complete', entityId });
            console.log(`[ZhoCore] Task ${taskId} completed via path_complete for entity ${entityId}`);

            for (const [execId, tid] of this.activeTaskByExecution) {
                if (tid === taskId) {
                    this.activeTaskByExecution.delete(execId);
                    break;
                }
            }
        } catch (err) {
            console.warn(`[ZhoCore] Failed to complete task ${taskId} on path_complete:`, err);
        }
    }

    /**
     * UAID → 短名映射：从 UAID 格式提取基础实体名进行模糊匹配
     * 例如: BP_Warhound_C_UAID_C0470E57A238E4B402_1798695706 → BP_Warhound_C-6
     */
    private resolveEntityId(rawId: string): string {
        if (this.entityIdAliases.has(rawId)) {
            return this.entityIdAliases.get(rawId)!;
        }

        if (this.waypointTracker.has(rawId)) return rawId;

        const uaidMatch = rawId.match(/^(.+?)_UAID_/);
        if (uaidMatch) {
            const prefix = uaidMatch[1];
            for (const trackedId of this.waypointTracker.keys()) {
                const trackedPrefix = trackedId.replace(/-\d+$/, '');
                if (trackedPrefix === prefix || trackedId.startsWith(prefix)) {
                    this.entityIdAliases.set(rawId, trackedId);
                    console.log(`[ZhoCore] Entity alias: ${rawId} → ${trackedId}`);
                    return trackedId;
                }
            }
        }

        return rawId;
    }

    /**
     * UE 蓝图类名 → 中文显示名映射。
     * key 为类名前缀（不含实例后缀 -N），value 为显示名。
     */
    private static readonly UE_CLASS_DISPLAY_NAMES: Record<string, string> = {
        'BP_Warhound_C': '机器狗',
        'B_Hero_ShooterMannequin_C': '操作员',
    };

    /**
     * 从 entityId 提取 UE 类名前缀：
     *   BP_Warhound_C_UAID_xxx → BP_Warhound_C
     *   BP_Warhound_C-3        → BP_Warhound_C
     *   some-other-id          → some-other-id（原样返回）
     */
    private extractClassPrefix(entityId: string): string {
        const uaid = entityId.match(/^(.+?)_UAID_/);
        if (uaid) return uaid[1];
        const inst = entityId.match(/^(.+?)-\d+$/);
        if (inst) return inst[1];
        return entityId;
    }

    /**
     * 解析实体的展示名称：
     *  1) NodeRegistry 精确匹配（已有注册 displayName）
     *  2) resolveEntityId 别名匹配
     *  3) 按类名前缀在注册表中模糊查找
     *  4) UE 类名映射表 → 降级到类名前缀
     */
    private resolveDisplayName(entityId: string): string {
        const prefix = this.extractClassPrefix(entityId);
        const mapped = ZhoCoreBackendService.UE_CLASS_DISPLAY_NAMES[prefix];

        const direct = this.nodeRegistry.getNode(entityId);
        if (direct?.displayName && direct.displayName !== entityId
            && direct.displayName !== prefix) {
            return direct.displayName;
        }

        const resolvedId = this.resolveEntityId(entityId);
        if (resolvedId !== entityId) {
            const aliased = this.nodeRegistry.getNode(resolvedId);
            if (aliased?.displayName && aliased.displayName !== resolvedId) {
                return aliased.displayName;
            }
        }

        for (const regNode of this.nodeRegistry.getAllNodes()) {
            if (this.extractClassPrefix(regNode.nodeId) === prefix
                && regNode.displayName
                && regNode.displayName !== regNode.nodeId
                && regNode.displayName !== prefix) {
                return regNode.displayName;
            }
        }

        return mapped || prefix;
    }

    /**
     * 处理 waypoint_reached 事件：广播到达的路径点坐标，计数到达全部 waypoints 时视为任务完成
     */
    private handleWaypointReached(entityId: string): void {
        const tracker = this.waypointTracker.get(entityId);
        if (!tracker) return;

        tracker.reached++;
        const displayName = this.resolveDisplayName(entityId);
        const wp = tracker.waypoints[tracker.reached - 1];
        const coordStr = wp ? `(${this.fmtNum(wp.x)}, ${this.fmtNum(wp.y)}, ${this.fmtNum(wp.z)})` : '';

        console.log(`[ZhoCore] Waypoint reached: ${displayName} ${coordStr} (${tracker.reached}/${tracker.total})`);

        this.wsServer.broadcast({
            type: 'entity_event',
            data: {
                entityId,
                eventType: 'waypoint_reached',
                displayName,
                waypointIndex: tracker.reached,
                waypointTotal: tracker.total,
                coordinate: wp || null,
                description: `${displayName} 到达路径点 ${tracker.reached}/${tracker.total} ${coordStr}`,
                taskContextId: tracker.taskContextId,
            }
        });

        if (tracker.executionId) {
            this.wsServer.broadcast({
                type: 'workflow_node',
                data: {
                    executionId: tracker.executionId,
                    nodeId: `waypoint_${tracker.reached}`,
                    nodeName: `到达路径点 ${tracker.reached}/${tracker.total} ${coordStr}`,
                    status: 'completed',
                    taskContextId: tracker.taskContextId,
                    output: { waypointIndex: tracker.reached, coordinate: wp },
                }
            });
        }

        if (tracker.reached >= tracker.total) {
            console.log(`[ZhoCore] All waypoints reached for ${displayName}, completing task`);
            this.waypointTracker.delete(entityId);
            for (const [alias, mapped] of this.entityIdAliases) {
                if (mapped === entityId) this.entityIdAliases.delete(alias);
            }
            this.handlePathCompleteEvent(entityId);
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
     * 订阅 TaskContextManager 事件，广播到所有 WebSocket 客户端
     */
    private setupTaskContextEvents(): void {
        this.taskContextManager.onTaskEvent(event => {
            this.wsServer.broadcast({
                type: 'task_context_event',
                data: event,
            });
        });
    }

    /**
     * 用历史实际执行时间校准预估值
     */
    private calibrateEstimate(rawEstimate: number | undefined, taskType: string): number | undefined {
        if (!rawEstimate) return rawEstimate;
        const records = this.taskContextManager.getHistoryStore().getByTaskType(taskType);
        const successRecords = records.filter(r =>
            r.execution?.outcome === 'success' && r.execution?.actualDurationSec
        );
        if (successRecords.length < 2) return rawEstimate;

        const avgActual = successRecords.reduce((s, r) => s + r.execution!.actualDurationSec!, 0) / successRecords.length;
        const historyWeight = Math.min(0.7, successRecords.length * 0.1);
        const calibrated = rawEstimate * (1 - historyWeight) + avgActual * historyWeight;
        console.log(`[ZhoCore] Calibrated estimate: raw=${rawEstimate.toFixed(1)}s, avg=${avgActual.toFixed(1)}s, result=${calibrated.toFixed(1)}s`);
        return Math.round(calibrated * 10) / 10;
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
        this.agentCore?.dispose();
        this.workflowCatalogService.dispose();
        this.onSpatialPointEmitter.dispose();
        this.taskContextManager.dispose();
        this.automationTracker.dispose();
        this.workflowRegistry.dispose();
        this.contextIndexer.dispose();
        this.wsServer.dispose();
        this.nodeRegistry.dispose();
        this.zenohClient.disconnect();
    }
}
