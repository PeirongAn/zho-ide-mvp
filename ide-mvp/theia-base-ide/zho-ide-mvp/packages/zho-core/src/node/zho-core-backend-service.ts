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
import type { ScenarioSession, SessionResetReason } from '../common/scenario-session';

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

const MACHINE_TYPES_SET = new Set(['machine', 'robot', 'uav', 'ugv', 'vehicle', 'mech', 'MT_ROBOT', 'MT_UAV', 'MT_VEHICLE', 'MT_MECH', 'robot_dog']);

/**
 * 将 UE5/ZEP Protobuf 枚举字符串归一化为标准 category 值。
 * ENTITY_HUMAN → human, ENTITY_MACHINE → machine, ENTITY_OBJECT → object。
 * 若无法识别则原样返回（供 toEntityCategory 兜底处理）。
 */
function normalizeEntityCategory(raw: string | undefined): string {
    if (!raw) return 'unknown';
    switch (raw.toLowerCase()) {
        case 'entity_human':
        case 'human':
        case 'character':
        case 'player':
        case 'npc':
            return 'human';
        case 'entity_machine':
        case 'machine':
        case 'robot':
        case 'uav':
        case 'ugv':
        case 'drone':
        case 'vehicle':
        case 'mech':
            return 'machine';
        case 'entity_object':
        case 'object':
        case 'prop':
        case 'item':
        case 'obstacle':
            return 'object';
        default:
            return raw;
    }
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
    private sceneMapCache: any = null;
    private zoneCoverageCache: any = null;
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

    private btTicker?: import('./bt-ticker').BehaviorTreeTicker;
    private btBlackboard?: import('./bt-blackboard').Blackboard;
    private planVersionManager?: import('./plan-version-manager').PlanVersionManager;
    private activeBehaviorTree?: any;
    private _capabilitySerializer?: import('./capability-serializer').CapabilitySerializer;
    private _autoFeedbackCollector?: import('./auto-feedback-collector').AutoFeedbackCollector;
    private _feedbackStore?: import('./feedback-store').FeedbackStore;
    private _capabilityAdjuster?: import('./capability-adjuster').CapabilityAdjuster;
    private _planExpectationCalc?: import('./plan-expectation-calculator').PlanExpectationCalculator;
    private _activePlanExpectation?: import('../common/plan-expectation').PlanExpectation;
    private btWaypointTracker = new Map<string, { treeId: string; nodeId: string; total: number; reached: number; waypoints: { x: number; y: number; z: number }[] }>();
    private directiveEntityCache = new Map<string, string>();
    /** Manual control guard: entity → expiry timestamp (ms). While active, suppress HMTA FAILURE forwarding. */
    private manualControlUntil = new Map<string, number>();
    private static readonly MANUAL_CONTROL_GUARD_MS = 6000;

    private currentSession?: ScenarioSession;
    private ueClientId?: string;
    private ueDisconnected = false;

    @inject(CozeClientToken) @optional()
    private readonly cozeClient?: CozeWorkflowClientLike;

    // 空间打点事件 — 供 PlanModeOrchestrator 等外部模块订阅
    private readonly onSpatialPointEmitter = new Emitter<SpatialPointMessage>();
    readonly onSpatialPoint: Event<SpatialPointMessage> = this.onSpatialPointEmitter.event;

    /**
     * 向所有前端客户端发送统一的消息流转追踪事件。
     * @param channel  传输通道: zenoh / websocket / http / internal
     * @param direction 流向: inbound（外部→后端）/ outbound（后端→外部）
     * @param source   消息来源标识，如 'ue5' / 'hmta' / 'coze' / 'frontend'
     * @param msgType  消息类型标识（WS type 或 Zenoh topic）
     * @param summary  一行摘要
     * @param detail   可选的完整 payload（前端可展开查看）
     */
    private emitTrace(
        channel: 'zenoh' | 'websocket' | 'http' | 'internal',
        direction: 'inbound' | 'outbound',
        source: string,
        msgType: string,
        summary?: string,
        detail?: any,
    ): void {
        this.wsServer.broadcast({
            type: 'message_trace',
            data: { channel, direction, source, msgType, summary, detail },
        });
    }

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
                    const existingNode = this.nodeRegistry.getNode(message.nodeId);
                    if (!existingNode) {
                        const hbDisplayName = message.displayName || message.display_name || undefined;
                        if (!this.evictStaleByDisplayName(message.nodeId, hbDisplayName)) return;
                        console.log(`[ZhoCore] Auto-registering node from heartbeat: ${message.nodeId}`);
                        this.nodeRegistry.register({
                            nodeId: message.nodeId,
                            nodeType: message.nodeType || 'unknown',
                            capabilities: message.capabilities || [],
                            displayName: hbDisplayName,
                        });
                        this.emitTrace('zenoh', 'inbound', 'ue5', 'heartbeat', `新节点注册 ${message.nodeId} (${message.nodeType || 'unknown'})`);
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
            try { const m = this.parseZenohMessage(data); if (m?.nodeId) this.emitTrace('zenoh', 'inbound', 'ue5', 'register', `节点注册 ${m.nodeId}`); } catch { /* skip */ }
        });
        
        // 格式2: zho/node/{nodeId}/register (UAV 模拟器使用的格式)
        await this.zenohClient.subscribe('zho/node/**/register', async (data) => {
            this.handleNodeRegistration(data);
            try { const m = this.parseZenohMessage(data); if (m?.nodeId) this.emitTrace('zenoh', 'inbound', 'ue5', 'node_register', `UAV节点注册 ${m.nodeId}`); } catch { /* skip */ }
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
                const obstCount = this.navMeshCache?.obstacles?.length ?? 0;
                this.emitTrace('zenoh', 'inbound', 'ue5', 'navmesh', `NavMesh 数据 (${obstCount} 障碍物)`);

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

        // 订阅语义场景图 (SSSG)
        await this.zenohClient.subscribe('zho/scene/map', async (data) => {
            try {
                const json = new TextDecoder().decode(data);
                this.sceneMapCache = JSON.parse(json);
                const zoneCount = this.sceneMapCache?.zones?.length ?? 0;
                const landmarkCount = this.sceneMapCache?.landmarks?.length ?? 0;
                const floorCount = this.sceneMapCache?.floors?.length ?? 0;
                console.log(`[ZhoCore] Received Scene Map: ${zoneCount} zones, ${landmarkCount} landmarks, ${floorCount} floors`);
                this.emitTrace('zenoh', 'inbound', 'ue5', 'scene_map', `语义地图 (${zoneCount} zones)`);
                this.wsServer.broadcast({
                    type: 'scene_map',
                    data: this.sceneMapCache
                });
            } catch (error) {
                console.error('[ZhoCore] Failed to parse Scene Map data:', error);
            }
        });

        // 订阅 POI 增删改事件
        await this.zenohClient.subscribe('zho/scene/map/poi', async (data) => {
            try {
                const json = new TextDecoder().decode(data);
                const msg = JSON.parse(json);
                const action = msg.action || 'ADD';
                const poiId = msg.poi?.id || 'unknown';
                console.log(`[ZhoCore] Scene Map POI event: ${action} ${poiId}`);
                this.emitTrace('zenoh', 'inbound', 'ue5', 'scene_map_poi', `POI ${action}: ${poiId}`);

                // Update local sceneMapCache POI list
                if (this.sceneMapCache) {
                    if (!this.sceneMapCache.pois) {
                        this.sceneMapCache.pois = [];
                    }
                    if (action === 'ADD' && msg.poi) {
                        this.sceneMapCache.pois = this.sceneMapCache.pois.filter((p: any) => p.id !== msg.poi.id);
                        this.sceneMapCache.pois.push(msg.poi);
                    } else if (action === 'REMOVE' && msg.poi?.id) {
                        this.sceneMapCache.pois = this.sceneMapCache.pois.filter((p: any) => p.id !== msg.poi.id);
                    } else if (action === 'CONFIRM' && msg.poi?.id) {
                        const existing = this.sceneMapCache.pois.find((p: any) => p.id === msg.poi.id);
                        if (existing) {
                            existing.confirmed = true;
                        }
                    } else if (action === 'UPDATE' && msg.poi) {
                        const idx = this.sceneMapCache.pois.findIndex((p: any) => p.id === msg.poi.id);
                        if (idx >= 0) {
                            this.sceneMapCache.pois[idx] = { ...this.sceneMapCache.pois[idx], ...msg.poi };
                        }
                    }
                }

                this.wsServer.broadcast({
                    type: 'scene_map_poi',
                    data: msg
                });
            } catch (error) {
                console.error('[ZhoCore] Failed to parse Scene Map POI data:', error);
            }
        });

        // ZEP: 订阅实体注册 (新协议)
        await this.zenohClient.subscribe('zho/entity/registry', async (data) => {
            try {
                const json = new TextDecoder().decode(data);
                const msg = JSON.parse(json);
                // Support both camelCase (entityId) and snake_case (entity_id) from UE5
                const entityId = msg.entityId || msg.entity_id;
                const rawAction = (msg.action || 'register').toString().toLowerCase();
                const action = rawAction.replace(/^reg_/, '');
                // 归一化 UE5/ZEP Protobuf 枚举字符串（如 ENTITY_HUMAN → human）
                const category = normalizeEntityCategory(msg.category);
                const displayName = msg.displayName || msg.display_name || entityId;

                if (action === 'register' && entityId) {
                    if (!this.evictStaleByDisplayName(entityId, displayName)) return;

                    // Extract device ownership from metadata (UE registers devices as ENTITY_OBJECT)
                    let owner = (msg.metadata?.owner || msg.owner) as string | undefined;
                    let deviceType = (msg.metadata?.device_type || msg.metadata?.deviceType || msg.deviceType) as string | undefined;

                    // Auto-infer device ownership from known device ID patterns / display names
                    // when UE doesn't set metadata.owner (common for wearable devices)
                    if (!owner) {
                        const inferResult = this.inferDeviceOwner(entityId, displayName, category);
                        if (inferResult) {
                            owner = inferResult.owner;
                            if (!deviceType) deviceType = inferResult.deviceType;
                            console.log(`[ZhoCore] Auto-inferred device ownership: ${entityId} → owner=${owner} type=${deviceType}`);
                        }
                    }

                    this.nodeRegistry.register({
                        nodeId: entityId,
                        nodeType: category || 'unknown',
                        capabilities: msg.capabilities || [],
                        displayName,
                        owner,
                        deviceType,
                    });

                    const regPartial: any = {
                        entityType: category || 'unknown',
                        displayName,
                        capabilities: msg.capabilities || [],
                        state: 'IDLE',
                    };
                    if (msg.constraints) {
                        regPartial.constraints = {
                            maxSpeed: msg.constraints.max_speed ?? msg.constraints.maxSpeed ?? 0,
                            maxPayload: msg.constraints.max_payload ?? msg.constraints.maxPayload ?? 0,
                            maxRange: msg.constraints.max_range ?? msg.constraints.maxRange ?? 0,
                            maxClimb: msg.constraints.max_climb ?? msg.constraints.maxClimb ?? 0,
                        };
                    }

                    const rawCaps = msg.structured_capabilities || msg.structuredCapabilities || [];
                    if (rawCaps.length > 0) {
                        regPartial.structuredCapabilities = rawCaps.map((c: any) => ({
                            id: c.id || c.name || 'unknown',
                            type: c.type || 'generic',
                            name: c.name || c.id || 'unknown',
                            enabled: c.enabled !== false,
                            params: c.params || {},
                        }));
                    }

                    if (msg.metadata && typeof msg.metadata === 'object') {
                        regPartial.metadata = msg.metadata;
                    }

                    this.contextIndexer.updateSnapshot(entityId, regPartial);

                    if (regPartial.structuredCapabilities?.length > 0 && MACHINE_TYPES_SET.has(category)) {
                        const serializer = this.getOrCreateSerializer();
                        serializer.registerMachineCapabilities(entityId, regPartial.structuredCapabilities);
                    }

                    this.wsServer.broadcast({
                        type: 'entity_register',
                        data: {
                            entityId,
                            category,
                            displayName,
                            capabilities: msg.capabilities,
                            structuredCapabilities: msg.structuredCapabilities,
                            owner,
                            deviceType,
                        }
                    });
                    console.log(`[ZhoCore] ZEP entity registered: ${entityId} [${category}]${owner ? ` (device of ${owner})` : ''}`);
                    this.emitTrace('zenoh', 'inbound', 'ue5', 'entity_register', `实体注册 ${displayName} (${category})${owner ? ` → ${owner}` : ''}`);
                } else if (action === 'unregister' && entityId) {
                    this.nodeRegistry.unregister(entityId);
                    this.wsServer.broadcast({
                        type: 'entity_unregister',
                        data: { entityId }
                    });
                    console.log(`[ZhoCore] ZEP entity unregistered: ${entityId}`);
                    this.emitTrace('zenoh', 'inbound', 'ue5', 'entity_unregister', `实体注销 ${entityId}`);
                }
            } catch (error) {
                console.warn('[ZhoCore] Failed to parse ZEP entity registry:', error);
            }
        });

        // ZEP: 订阅实体事件 (新协议)
        await this.zenohClient.subscribe('zho/entity/*/event', async (data, keyexpr) => {
            try {
                const json = new TextDecoder().decode(data);
                const msg = JSON.parse(json);

                if (!msg.entityId && !msg.entity_id) {
                    const key = typeof keyexpr === 'string' ? keyexpr : String(keyexpr);
                    const parts = key.split('/');
                    if (parts.length >= 4) {
                        msg.entityId = parts[2];
                    }
                }
                if (!msg.entityId) msg.entityId = msg.entity_id;

                if (!msg.entityId) {
                    console.warn('[ZhoCore] entity event missing entityId, skipping:', JSON.stringify(msg).slice(0, 200));
                    return;
                }

                // 用 UAID 映射表将 entityId 转为稳定 ID
                const stableId = this.contextIndexer.resolveUaid(msg.entityId);
                if (stableId !== msg.entityId) {
                    msg.entityId = stableId;
                }

                this.wsServer.broadcast({
                    type: 'entity_event',
                    data: msg
                });
                const evtType = msg.eventType || msg.event_type || msg.type || '';
                console.log(`[ZhoCore] ZEP entity event: ${msg.entityId} -> ${evtType}`);
                this.emitTrace('zenoh', 'inbound', 'ue5', 'entity_event', `${msg.entityId} → ${evtType}`);

                const resolvedId = this.resolveEntityId(msg.entityId);

                if (evtType === 'path_complete') {
                    this.handlePathCompleteEvent(resolvedId);
                } else if (evtType === 'waypoint_reached') {
                    this.handleWaypointReached(resolvedId);
                } else if (evtType === 'object_detected') {
                    // UE nests detection info inside msg.data: { class, confidence, bbox_norm, ... }
                    const nestedData = msg.data || {};
                    const detectedClass = (msg.objectType || msg.detectedClass || msg.className || msg.detected_class || nestedData.class || nestedData.objectType || '').toLowerCase();
                    const isBomb = /bomb|explosive|ied|threat|suspicious/i.test(detectedClass + ' ' + (msg.message || nestedData.message || ''));
                    if (isBomb) {
                        console.log(`[ZhoCore] BOMB detected by ${resolvedId}: class="${detectedClass}" confidence=${nestedData.confidence ?? '?'} — forwarding action_result SUCCESS`);
                        const successPayload = {
                            entity_id: resolvedId,
                            actionType: msg.actionType || 'scan',
                            nodeId: msg.nodeId || '',
                            result: 'SUCCESS',
                            event_type: 'bomb_detected',
                            detected_class: detectedClass,
                            confidence: nestedData.confidence,
                            position: msg.position || msg.pose || nestedData.position || {},
                            message: msg.message || nestedData.message || `bomb detected by ${resolvedId}`,
                        };
                        this.zenohClient.publish(
                            `zho/entity/${resolvedId}/control/action_result`,
                            JSON.stringify(successPayload)
                        );
                    }
                } else if (!evtType || evtType === 'task_failed' || evtType === 'undefined') {
                    // When evtType is empty, UE may be sending a plain state-update (IDLE/MOVING)
                    // rather than a real task failure. Check msg.state to filter non-failure states.
                    const entityState = (msg.state || '').toUpperCase();
                    const isStateUpdateOnly = ['IDLE', 'MOVING', 'SCANNING', 'PATROLLING'].includes(entityState);
                    if (isStateUpdateOnly) {
                        // Pure state-update broadcast — not a task failure, just ignore.
                        console.log(`[ZhoCore] State update (not failure): ${resolvedId} state=${entityState}`);
                    } else {
                        // STUCK / FAILED / unknown state or empty state → real task failure
                        // But if manual control guard is active, suppress forwarding to avoid overriding manual navigate
                        const manualGuardExpiry = this.manualControlUntil.get(resolvedId) ?? 0;
                        if (Date.now() < manualGuardExpiry) {
                            console.log(`[ZhoCore] Suppressing FAILURE forward for ${resolvedId} (manual control guard active, ${Math.ceil((manualGuardExpiry - Date.now()) / 1000)}s remaining)`);
                        } else {
                            console.warn(`[ZhoCore] Entity ${resolvedId} task failure (evtType="${evtType}" state="${entityState}") — forwarding action_result FAILURE`);
                            const failPayload = {
                                entity_id: resolvedId,
                                actionType: msg.actionType || 'UNKNOWN',
                                nodeId: msg.nodeId || '',
                                result: 'FAILURE',
                                message: msg.message || `entity event: ${evtType || 'unknown'} state=${entityState || 'unknown'}`,
                            };
                            this.zenohClient.publish(
                                `zho/entity/${resolvedId}/control/action_result`,
                                JSON.stringify(failPayload)
                            );
                        }
                    }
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

        const TERMINAL_STATES = new Set(['DEAD', 'DESTROYED', 'DISCONNECTED']);

        this.contextIndexer.onContextUpdate(event => {
            const resolvedId = this.resolveEntityId(event.entityId);
            const displayName = event.snapshot.displayName || this.resolveDisplayName(resolvedId);

            if (TERMINAL_STATES.has(event.snapshot.state)) {
                const existing = this.nodeRegistry.getNode(resolvedId);
                if (existing && existing.online) {
                    existing.online = false;
                    this.wsServer.broadcast({ type: 'node_offline', data: { nodeId: resolvedId } });
                }
                return;
            }

            if (!this.nodeRegistry.getNode(resolvedId)) {
                if (!this.evictStaleByDisplayName(resolvedId, displayName)) return;
                this.nodeRegistry.register({
                    nodeId: resolvedId,
                    nodeType: event.snapshot.entityType || 'unknown',
                    capabilities: event.snapshot.capabilities || [],
                    displayName,
                });
            } else {
                this.nodeRegistry.updateHeartbeat(resolvedId);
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

        // ── HMTA Service bridge (Zenoh → WebSocket) ──────────────────────────
        // 1. LangGraph 多 Agent 生成进度 + 结果
        await this.zenohClient.subscribe('zho/bt/generate/**', async (data, key) => {
            try {
                const topic = typeof key === 'string' ? key : String(key);
                const msg = JSON.parse(new TextDecoder().decode(data));
                const taskId = msg.task_id;
                if (topic.endsWith('/progress')) {
                    if (taskId) this.cancelHmtaTimeout(taskId);
                    this.wsServer.broadcast({ type: 'generation_progress', data: msg });
                    this.emitTrace('zenoh', 'inbound', 'hmta', 'generation_progress', `[${msg.step ?? ''}] ${msg.status ?? ''}${msg.message ? ': ' + msg.message : ''}`);
                } else if (topic.endsWith('/result')) {
                    if (taskId) this.cancelHmtaTimeout(taskId);
                    if (msg.behavior_tree) {
                        this.persistLastBT(msg.behavior_tree, msg.task_context?.objective ?? '');
                        this.activeBehaviorTree = msg.behavior_tree;
                    }
                    this.wsServer.broadcast({
                        type: 'bt_plan_result',
                        data: { success: true, tree: msg.behavior_tree, ...msg },
                    });
                    if (msg.allocation_trace) {
                        this.wsServer.broadcast({ type: 'allocation_trace', data: msg.allocation_trace });
                    }
                    if (msg.capability_graph) {
                        this.wsServer.broadcast({ type: 'capability_graph_snapshot', data: msg.capability_graph });
                    }
                    const nodeCount = msg.behavior_tree ? Object.keys(msg.behavior_tree.nodes || {}).length : 0;
                    this.emitTrace('zenoh', 'inbound', 'hmta', 'bt_result', `BT 生成完成 (${nodeCount} 节点)`);
                } else if (topic.endsWith('/error')) {
                    if (taskId) this.cancelHmtaTimeout(taskId);
                    this.wsServer.broadcast({
                        type: 'bt_plan_result',
                        data: { success: false, error: msg.message },
                    });
                    this.emitTrace('zenoh', 'inbound', 'hmta', 'bt_error', `BT 生成失败: ${msg.message ?? 'unknown'}`);
                }
            } catch (err) {
                console.warn('[ZhoCore] HMTA generation message parse error:', err);
            }
        });

        // 2. py_trees tick 快照 → 前端节点高亮
        await this.zenohClient.subscribe('zho/bt/execution/tick', async (data) => {
            try {
                const msg = JSON.parse(new TextDecoder().decode(data));
                this.wsServer.broadcast({ type: 'bt_tick_snapshot', data: msg });
                this.emitTrace('zenoh', 'inbound', 'hmta', 'bt_tick', `tick #${msg.tick_count ?? '?'}`);
            } catch (err) {
                console.warn('[ZhoCore] bt_tick_snapshot parse error:', err);
            }
        });

        // 3. HMTA 执行状态
        await this.zenohClient.subscribe('zho/bt/execution/status', async (data) => {
            try {
                const msg = JSON.parse(new TextDecoder().decode(data));
                this.emitTrace('zenoh', 'inbound', 'hmta', 'bt_execution_status', `BT 执行 → ${msg.status ?? 'unknown'}`);
                if (msg.status === 'completed' || msg.status === 'failed' || msg.status === 'stopped') {
                    this.wsServer.broadcast({
                        type: 'bt_completed',
                        data: {
                            status: msg.status,
                            detail: msg.detail,
                            failed_node: msg.failed_node,
                            failure_type: msg.failure_type,
                            treeId: this.activeBehaviorTree?.id,
                        },
                    });
                    console.log(`[ZhoCore] BT execution terminal: ${msg.status}${msg.failed_node ? ' node=' + msg.failed_node : ''}${msg.detail ? ' detail=' + msg.detail : ''}`);
                }
            } catch (err) {
                console.warn('[ZhoCore] bt execution status parse error:', err);
            }
        });

        // 3a. Phase completed → frontend phase transition UI
        await this.zenohClient.subscribe('zho/bt/execution/phase_completed', async (data) => {
            try {
                const msg = JSON.parse(new TextDecoder().decode(data));
                this.wsServer.broadcast({ type: 'phase_completed', data: msg });
                this.emitTrace('zenoh', 'inbound', 'hmta', 'phase_completed',
                    `Phase ${msg.phase_id} → ${msg.status} (${msg.total_phases} total)`);
                console.log(`[ZhoCore] Phase completed: ${msg.phase_id} status=${msg.status}`);
            } catch (err) {
                console.warn('[ZhoCore] phase_completed parse error:', err);
            }
        });

        // 3b. Zone coverage update → minimap overlay
        await this.zenohClient.subscribe('zho/bt/execution/zone_coverage', async (data) => {
            try {
                const msg = JSON.parse(new TextDecoder().decode(data));
                this.zoneCoverageCache = msg;
                this.wsServer.broadcast({ type: 'zone_coverage_update', data: msg });
                const summary = msg.summary;
                this.emitTrace('zenoh', 'inbound', 'hmta', 'zone_coverage',
                    `Zone coverage: ${summary?.checked ?? '?'}/${summary?.total ?? '?'} checked`);
            } catch (err) {
                console.warn('[ZhoCore] zone_coverage parse error:', err);
            }
        });

        // 3c. Scan grid updates → minimap cell-by-cell visualization
        await this.zenohClient.subscribe('zho/bt/execution/scan_grid', async (data) => {
            try {
                const msg = JSON.parse(new TextDecoder().decode(data));
                this.wsServer.broadcast({ type: 'scan_grid_update', data: msg });
            } catch (err) {
                console.warn('[ZhoCore] scan_grid parse error:', err);
            }
        });

        // 3d. Task queue snapshot → frontend TaskQueuePanel
        await this.zenohClient.subscribe('zho/bt/task_queue', async (data) => {
            try {
                const msg = JSON.parse(new TextDecoder().decode(data));
                this.wsServer.broadcast({ type: 'task_queue_update', data: msg });
            } catch (err) {
                console.warn('[ZhoCore] task_queue parse error:', err);
            }
        });

        // 3e. HMTA param_request → 前端参数输入卡片
        await this.zenohClient.subscribe('zho/bt/execution/param_request', async (data) => {
            try {
                const msg = JSON.parse(new TextDecoder().decode(data));
                this.wsServer.broadcast({ type: 'bt_param_request', data: msg });
                this.emitTrace('zenoh', 'inbound', 'hmta', 'bt_param_request', `参数请求 node=${msg.node_id}, intent=${msg.intent}`);
                console.log(`[ZhoCore] BT param_request forwarded to frontend: node=${msg.node_id}, missing=${(msg.missing_params || []).map((p: any) => p.name)}`);
            } catch (err) {
                console.warn('[ZhoCore] bt_param_request parse error:', err);
            }
        });

        // 4. Human Directive 卡片 → 前端
        await this.zenohClient.subscribe('zho/directive/**', async (data) => {
            try {
                const msg = JSON.parse(new TextDecoder().decode(data));
                if (msg.directive_id && msg.entity_id) {
                    this.directiveEntityCache.set(msg.directive_id, msg.entity_id);
                }
                this.wsServer.broadcast({ type: 'human_directive', data: msg });
                this.emitTrace('zenoh', 'inbound', 'hmta', 'human_directive', `指令 ${msg.directive_id ?? ''} → ${msg.entity_id ?? ''}`);
            } catch (err) {
                console.warn('[ZhoCore] human_directive parse error:', err);
            }
        });

        // 5. Task Profiler 甘特图 + 瓶颈分析
        await this.zenohClient.subscribe('zho/bt/profiler/gantt', async (data) => {
            try {
                const parsed = JSON.parse(new TextDecoder().decode(data));
                this.wsServer.broadcast({ type: 'profiler_gantt', data: parsed });
                this.emitTrace('zenoh', 'inbound', 'hmta', 'profiler_gantt', 'Profiler 甘特图数据');
            } catch (err) {
                console.warn('[ZhoCore] profiler_gantt parse error:', err);
            }
        });

        await this.zenohClient.subscribe('zho/bt/mission_started', async (data) => {
            try {
                const parsed = JSON.parse(new TextDecoder().decode(data));
                this.wsServer.broadcast({ type: 'mission_started', data: parsed });
                this.emitTrace('zenoh', 'inbound', 'hmta', 'mission_started', '任务开始');
            } catch (err) {
                console.warn('[ZhoCore] mission_started parse error:', err);
            }
        });

        await this.zenohClient.subscribe('zho/bt/mission_summary', async (data) => {
            try {
                const parsed = JSON.parse(new TextDecoder().decode(data));
                this.wsServer.broadcast({ type: 'mission_summary', data: parsed });
                this.emitTrace('zenoh', 'inbound', 'hmta', 'mission_summary', `任务总结: ${parsed.end_reason ?? '?'}`);
            } catch (err) {
                console.warn('[ZhoCore] mission_summary parse error:', err);
            }
        });

        await this.zenohClient.subscribe('zho/bt/profiler/bottlenecks', async (data) => {
            try {
                const parsed = JSON.parse(new TextDecoder().decode(data));
                this.wsServer.broadcast({ type: 'profiler_bottlenecks', data: parsed });
                this.emitTrace('zenoh', 'inbound', 'hmta', 'profiler_bottlenecks', 'Profiler 瓶颈分析');
            } catch (err) {
                console.warn('[ZhoCore] profiler_bottlenecks parse error:', err);
            }
        });

        await this.zenohClient.subscribe('zho/bt/profiler/capability_proposals', async (data) => {
            try {
                const parsed = JSON.parse(new TextDecoder().decode(data));
                this.wsServer.broadcast({ type: 'proficiency_proposals', data: parsed });
                this.emitTrace('zenoh', 'inbound', 'hmta', 'proficiency_proposals', '能力评估提案');
            } catch (err) {
                console.warn('[ZhoCore] proficiency_proposals parse error:', err);
            }
        });

        await this.zenohClient.subscribe('zho/oracle/capability_judgments', async (data) => {
            try {
                const parsed = JSON.parse(new TextDecoder().decode(data));
                this.wsServer.broadcast({ type: 'oracle_judgments', data: parsed });
                this.emitTrace('zenoh', 'inbound', 'oracle', 'oracle_judgments', `Oracle 判定: ${parsed.judgments?.length ?? 0} 条`);
            } catch (err) {
                console.warn('[ZhoCore] oracle_judgments parse error:', err);
            }
        });

        await this.zenohClient.subscribe('zho/bt/profiler/proficiency_history', async (data) => {
            try {
                const parsed = JSON.parse(new TextDecoder().decode(data));
                this.wsServer.broadcast({ type: 'proficiency_history', data: parsed });
                this.emitTrace('zenoh', 'inbound', 'hmta', 'proficiency_history', '能力熟练度历史');
            } catch (err) {
                console.warn('[ZhoCore] proficiency_history parse error:', err);
            }
        });

        await this.zenohClient.subscribe('zho/bt/profiler/bottleneck_history', async (data) => {
            try {
                const parsed = JSON.parse(new TextDecoder().decode(data));
                this.wsServer.broadcast({ type: 'bottleneck_history', data: parsed });
                this.emitTrace('zenoh', 'inbound', 'hmta', 'bottleneck_history', '瓶颈历史');
            } catch (err) {
                console.warn('[ZhoCore] bottleneck_history parse error:', err);
            }
        });

        // ── Hypergraph / Build / Runtime bridge ─────────────────────────────

        await this.zenohClient.subscribe('zho/capability/snapshot', async (data) => {
            try {
                const parsed = JSON.parse(new TextDecoder().decode(data));
                this.wsServer.broadcast({ type: 'capability_graph_snapshot', data: parsed });
                this.emitTrace('zenoh', 'inbound', 'hmta', 'capability_graph_snapshot', '能力超图快照');
            } catch (err) {
                console.warn('[ZhoCore] capability_graph_snapshot parse error:', err);
            }
        });

        await this.zenohClient.subscribe('zho/build/progress', async (data) => {
            try {
                const parsed = JSON.parse(new TextDecoder().decode(data));
                this.wsServer.broadcast({ type: 'build_progress', data: parsed });
                this.emitTrace('zenoh', 'inbound', 'hmta', 'build_progress', 'Build 编译进度');
            } catch (err) {
                console.warn('[ZhoCore] build_progress parse error:', err);
            }
        });

        await this.zenohClient.subscribe('zho/build/result', async (data) => {
            try {
                const parsed = JSON.parse(new TextDecoder().decode(data));
                this.wsServer.broadcast({ type: 'build_result', data: parsed });
                this.emitTrace('zenoh', 'inbound', 'hmta', 'build_result', 'Build 编译结果');
            } catch (err) {
                console.warn('[ZhoCore] build_result parse error:', err);
            }
        });

        await this.zenohClient.subscribe('zho/runtime/status', async (data) => {
            try {
                const parsed = JSON.parse(new TextDecoder().decode(data));
                this.wsServer.broadcast({ type: 'runtime_status', data: parsed });
                this.emitTrace('zenoh', 'inbound', 'runtime', 'runtime_status', 'Runtime 状态');
            } catch (err) {
                console.warn('[ZhoCore] runtime_status parse error:', err);
            }
        });

        await this.zenohClient.subscribe('zho/runtime/alert', async (data) => {
            try {
                const parsed = JSON.parse(new TextDecoder().decode(data));
                this.wsServer.broadcast({ type: 'runtime_alert', data: parsed });
                this.emitTrace('zenoh', 'inbound', 'runtime', 'runtime_alert', 'Runtime 告警');
            } catch (err) {
                console.warn('[ZhoCore] runtime_alert parse error:', err);
            }
        });

        await this.zenohClient.subscribe('zho/human/intervention/ack', async (data) => {
            try {
                const parsed = JSON.parse(new TextDecoder().decode(data));
                this.wsServer.broadcast({ type: 'intervention_ack', data: parsed });
                this.emitTrace('zenoh', 'inbound', 'hmta', 'intervention_ack', '干预响应');
            } catch (err) {
                console.warn('[ZhoCore] intervention_ack parse error:', err);
            }
        });

        await this.zenohClient.subscribe('zho/bt/edit/ack', async (data) => {
            try {
                const parsed = JSON.parse(new TextDecoder().decode(data));
                this.wsServer.broadcast({ type: 'edit_ack', data: parsed });
                this.emitTrace('zenoh', 'inbound', 'hmta', 'edit_ack', 'BT 编辑响应');
            } catch (err) {
                console.warn('[ZhoCore] edit_ack parse error:', err);
            }
        });

        // ── end HMTA bridge ────────────────────────────────────────────────────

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

            const regDisplayName = request.displayName || request.display_name || undefined;
            if (!this.evictStaleByDisplayName(request.nodeId, regDisplayName)) return;

            this.nodeRegistry.register({
                nodeId: request.nodeId,
                nodeType: request.nodeType || 'unknown',
                capabilities: request.capabilities || [],
                displayName: regDisplayName,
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
            if (this.zenohClient?.isConnected()) {
                const payload = JSON.stringify({
                    entity_id: event.node.nodeId,
                    timestamp: Date.now(),
                });
                this.zenohClient.publish(`zho/entity/${event.node.nodeId}/offline`, payload);
                console.log(`[ZhoCore] Published entity offline to Zenoh: ${event.node.nodeId}`);
            }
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

        // UE WebSocket 断连检测
        this.wsServer.onClientDisconnected(client => {
            if (client.metadata?.isUE && client.id === this.ueClientId) {
                console.log(`[ZhoCore] UE client disconnected: ${client.id}`);
                this.ueDisconnected = true;
                this.ueClientId = undefined;
            }
        });

        // WebSocket 客户端连接
        this.wsServer.onClientConnected(client => {
            console.log(`[ZhoCore] WS client connected: ${client.id}`);
            // 发送当前节点列表
            this.wsServer.sendToClient(client.id, {
                type: 'node_list',
                data: this.nodeRegistry.getAllNodes()
            });
            // 发送当前实体快照（排除已断连/死亡等终态实体）
            const TERMINAL_STATES = new Set(['DEAD', 'DESTROYED', 'DISCONNECTED']);
            const entities = this.contextIndexer.getAllContexts()
                .filter(e => !TERMINAL_STATES.has(e.state));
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
            // 发送缓存的语义场景图
            if (this.sceneMapCache) {
                this.wsServer.sendToClient(client.id, {
                    type: 'scene_map',
                    data: this.sceneMapCache
                });
            }
            // 发送缓存的区域覆盖状态（如果已有BT在执行）
            if (this.zoneCoverageCache) {
                this.wsServer.sendToClient(client.id, {
                    type: 'zone_coverage_update',
                    data: this.zoneCoverageCache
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
    private static readonly WS_TRACE_SKIP = new Set(['ping', 'get_nodes', 'get_entities', 'get_navmesh', 'get_scene_map', 'get_workflows', 'get_workflow_catalog', 'get_capability_status']);

    private async handleWebSocketMessage(clientId: string, message: WsMessage): Promise<void> {
        if (!ZhoCoreBackendService.WS_TRACE_SKIP.has(message.type)) {
            const isUE = message.type === 'register' || message.type === 'spatial_point';
            this.emitTrace('websocket', 'inbound', isUE ? 'ue5' : 'frontend', message.type,
                message.type + (message.data?.entityId ? ` (${message.data.entityId})` : '')
                    + (message.data?.objective ? `: ${(message.data.objective as string).substring(0, 60)}` : ''));
        }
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

            case 'get_entities': {
                const TERMINAL = new Set(['DEAD', 'DESTROYED', 'DISCONNECTED']);
                this.wsServer.sendToClient(clientId, {
                    type: 'entity_list',
                    data: this.contextIndexer.getAllContexts()
                        .filter(e => !TERMINAL.has(e.state))
                });
                break;
            }

            case 'get_navmesh':
                // 返回缓存的 Nav Mesh 数据
                if (this.navMeshCache) {
                    this.wsServer.sendToClient(clientId, {
                        type: 'navmesh',
                        data: this.navMeshCache
                    });
                }
                break;

            case 'get_scene_map':
                if (this.sceneMapCache) {
                    this.wsServer.sendToClient(clientId, {
                        type: 'scene_map',
                        data: this.sceneMapCache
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
                    this.emitTrace('zenoh', 'outbound', 'ue5', 'camera_focus', `聚焦 ${message.data.entityId}`);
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

            case 'entity_command':
                this.handleEntityCommand(clientId, message.data);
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

            case 'preview_gantt_context':
            case 'preview_bt_context':
                this.handlePreviewBTContext(clientId, message.data);
                break;

            case 'patrol_points_selected':
                if (message.data?.points) {
                    console.log(`[ZhoCore] Patrol points selected: ${message.data.points.length} points`);
                    this.wsServer.broadcast({
                        type: 'patrol_points_selected',
                        data: message.data,
                    });
                }
                break;

            case 'confirm_gantt_plan':
            case 'confirm_bt_plan':
                this.handleConfirmBTPlan(clientId, message.data);
                break;

            case 'load_last_bt':
                this.handleLoadLastBT(clientId);
                break;

            case 'request_gantt_plan':
            case 'request_bt_plan':
                this.handleRequestBTPlan(clientId, message.data);
                break;

            case 'gantt_plan_approve':
            case 'bt_approve':
                this.handleBTApprove(clientId, message.data);
                break;

            case 'gantt_plan_replan':
            case 'bt_replan':
                this.handleBTReplan(clientId, message.data);
                break;

            case 'bt_stop':
                this.handleBTStop(clientId, message.data);
                break;

            case 'gantt_task_decision':
            case 'bt_human_decision':
                this.handleBTHumanDecision(clientId, message.data);
                break;

            case 'bt_param_response':
                this.handleBTParamResponse(clientId, message.data);
                break;

            case 'task_feedback':
                this.handleTaskFeedback(clientId, message.data);
                break;

            // ── HMTA Service: forward capability proposal confirmation to Zenoh ─
            case 'capability_proposal_confirm':
                try {
                    this.zenohClient.publish(
                        'zho/bt/profiler/capability_confirm',
                        JSON.stringify(message.data ?? {})
                    );
                    this.emitTrace('zenoh', 'outbound', 'frontend', 'capability_proposal_confirm', '能力提案确认');
                } catch (err) {
                    console.warn('[ZhoCore] Failed to publish capability_proposal_confirm to Zenoh:', err);
                }
                break;

            // ── HMTA Service: forward human response to Zenoh ─────────────────
            case 'human_response':
                if (message.data?.directive_id) {
                    const directiveId = message.data.directive_id;
                    const cachedEntityId = this.directiveEntityCache.get(directiveId) || '';
                    const hmtaPayload: Record<string, unknown> = {
                        response_id: directiveId,
                        entity_id: message.data.entity_id || cachedEntityId,
                        selected_option: message.data.decision || message.data.selected_option || 'approve',
                        reason: message.data.reason,
                        conditions: message.data.conditions,
                        waypoints: message.data.waypoints,
                        response_data: message.data.response_data,
                        timestamp: Date.now() / 1000,
                    };
                    try {
                        this.zenohClient.publish(
                            `zho/response/${directiveId}`,
                            JSON.stringify(hmtaPayload)
                        );
                        this.directiveEntityCache.delete(directiveId);

                        if (hmtaPayload.waypoints && Array.isArray(hmtaPayload.waypoints)) {
                            this.storeWaypointsInTaskContext(directiveId, hmtaPayload.waypoints as any[]);
                        }

                        console.log(`[ZhoCore] Human response forwarded to Zenoh: directive=${directiveId} option=${hmtaPayload.selected_option}`);
                        this.emitTrace('zenoh', 'outbound', 'frontend', 'human_response', `人工回复 → zho/response/${directiveId}`);
                    } catch (err) {
                        console.warn('[ZhoCore] Failed to publish human_response to Zenoh:', err);
                    }
                }
                break;

            case 'get_capability_status':
                this.handleGetCapabilityStatus(clientId);
                break;

            case 'reset_session':
                console.log(`[ZhoCore] Manual session reset requested by ${clientId}`);
                this.startNewSession('manual_reset', message.data?.scenarioName);
                break;

            // ── Build / Runtime / Intervention commands from frontend ─────────
            case 'build_scenario':
                try {
                    this.zenohClient.publish('zho/build/request', JSON.stringify(message.data || {}));
                    console.log('[ZhoCore] Build request forwarded to Zenoh');
                    this.emitTrace('zenoh', 'outbound', 'frontend', 'build_request', 'Build 编译请求');
                } catch (err) {
                    console.warn('[ZhoCore] Failed to publish build_request:', err);
                }
                break;

            case 'intervention':
                if (message.data) {
                    try {
                        this.zenohClient.publish('zho/human/intervention', JSON.stringify(message.data));
                        console.log(`[ZhoCore] Intervention forwarded: ${message.data.intervention_type}`);
                        this.emitTrace('zenoh', 'outbound', 'frontend', 'intervention', `干预指令: ${message.data.intervention_type}`);
                    } catch (err) {
                        console.warn('[ZhoCore] Failed to publish intervention:', err);
                    }
                }
                break;

            case 'bt_edit':
                if (message.data) {
                    try {
                        this.zenohClient.publish('zho/bt/edit', JSON.stringify(message.data));
                        console.log(`[ZhoCore] BT edit forwarded: ${message.data.edit_type}`);
                        this.emitTrace('zenoh', 'outbound', 'frontend', 'bt_edit', `BT 编辑: ${message.data.edit_type}`);
                    } catch (err) {
                        console.warn('[ZhoCore] Failed to publish bt_edit:', err);
                    }
                }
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

        // UE 断连后重连 → 触发 session reset
        if (this.ueDisconnected && this.currentSession) {
            console.log(`[ZhoCore] UE reconnected after disconnect, resetting session...`);
            this.startNewSession('ue_reconnect');
        }
        this.ueClientId = clientId;
        this.ueDisconnected = false;

        // 将 WebSocket 客户端元数据关联到注册信息
        const client = this.wsServer.getClient(clientId);
        if (client) {
            client.metadata = { ...client.metadata, nodeId: data.nodeId, nodeType: data.nodeType, isUE: true };
        }

        // 首次 UE 连接时自动创建 session
        if (!this.currentSession) {
            this.startNewSession('new_scenario', data.scenarioName);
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
            data: { nodeId: data.nodeId, status: 'ok', sessionId: this.currentSession?.sessionId }
        });
    }

    /**
     * 启动新场景会话，清空所有旧状态
     */
    private startNewSession(reason: SessionResetReason, scenarioName?: string): void {
        const previousSessionId = this.currentSession?.sessionId;
        if (this.currentSession) {
            this.currentSession.status = 'ended';
        }

        const sessionId = `session-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
        this.currentSession = {
            sessionId,
            scenarioName,
            startedAt: Date.now(),
            status: 'active',
        };

        // 清空后端所有状态
        this.nodeRegistry.resetSession(sessionId);
        this.contextIndexer.resetSession();
        this.entityIdAliases.clear();
        this.actorRegistry.clear();
        this.actorIdToEntity.clear();
        this.waypointTracker.clear();
        this.btWaypointTracker.clear();
        this.navMeshCache = null;
        this.sceneMapCache = null;
        this.zoneCoverageCache = null;
        this.pendingInterrupts.clear();
        this.activeTaskByExecution.clear();
        this.activeBehaviorTree = undefined;
        this._activePlanExpectation = undefined;

        if (this.btTicker) {
            this.btTicker.deactivate();
        }
        if (this.btBlackboard) {
            this.btBlackboard.reset();
        }

        console.log(`[ZhoCore] New session started: ${sessionId} (reason: ${reason}, prev: ${previousSessionId || 'none'})`);

        // 广播给所有前端客户端
        this.wsServer.broadcast({
            type: 'session_reset',
            data: {
                previousSessionId,
                newSession: this.currentSession,
                reason,
            },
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
     *
     * 所有请求统一路由到 HMTA Service：
     *  - 收集当前实体/场景上下文
     *  - 发送 bt_context_preview 给前端确认
     *  - 用户确认后由 handleConfirmBTPlan → generateBTViaHMTA 走 Zenoh 到 hmta-service
     */
    private async handleAgentRequest(clientId: string, data: any): Promise<void> {
        const objective = data.naturalLanguage || data.message || '';

        if (!objective.trim()) {
            this.wsServer.sendToClient(clientId, {
                type: 'agent_result',
                data: { type: 'ask_user', message: '请描述你想执行的任务。' },
            });
            return;
        }

        console.log(`[ZhoCore] Agent request → routing to HMTA: "${objective}"`);
        this.wsServer.sendToClient(clientId, {
            type: 'agent_event',
            data: { id: `evt-${Date.now()}`, eventType: 'thinking', message: '正在收集上下文，准备通过 HMTA Service 处理...', timestamp: Date.now() },
        });

        await this.handlePreviewBTContext(clientId, { objective });

        this.wsServer.sendToClient(clientId, {
            type: 'agent_result',
            data: { type: 'bt_context_preview', message: '已收集规划上下文，请在下方确认执行者与参数后点击「确认并生成方案」。' },
        });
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
            this.contextIndexer.lockState(data.entityId, 'MOVING');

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
        this.contextIndexer.unlockState(entityId);
        this.contextIndexer.updateSnapshot(entityId, { state: 'IDLE' });

        const taskId = this.findTaskForEntity(entityId, 'executing', 'approved');
        if (taskId) {
            const tracker = this.waypointTracker.get(entityId);
            if (tracker) {
                const collector = this.getOrCreateFeedbackCollector();
                collector.recordWaypointSnapshot(taskId, tracker.total, tracker.reached);
            }

            try {
                this.taskContextManager.completeTask(taskId, 'success', { completedBy: 'path_complete', entityId });
                console.log(`[ZhoCore] Task ${taskId} completed via path_complete for entity ${entityId}`);

                this.collectAndBroadcastFeedback(taskId);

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

        const btTracker = this.btWaypointTracker.get(entityId);
        if (btTracker) {
            console.log(`[ZhoCore] BT action completed via path_complete for ${entityId}`);
            this.btWaypointTracker.delete(entityId);
            this.completeBTAction(btTracker.treeId, btTracker.nodeId, entityId);
        }
    }

    private completeBTAction(treeId: string, nodeId: string, executorId?: string): void {
        if (executorId) {
            this.contextIndexer.unlockState(executorId);
            this.contextIndexer.updateSnapshot(executorId, { state: 'IDLE' });
        }

        if (this.btTicker?.isActive()) {
            this.btTicker.onActionCompleted(nodeId);
        }

        if (executorId) {
            this.collectBTActionFeedback(treeId, nodeId, executorId);
        }
    }

    private collectBTActionFeedback(treeId: string, nodeId: string, entityId: string): void {
        try {
            const tree = this.activeBehaviorTree;
            if (!tree?.nodes) return;

            const node = tree.nodes[nodeId];
            if (!node) return;

            const store = this.getOrCreateFeedbackStore();
            const adjuster = this.getOrCreateCapabilityAdjuster();
            const waypoints = node.params?.waypoints ?? [];
            const estimatedDur = node.estimatedDurationSec ?? 60;
            const actualDur = Math.max(1, (Date.now() - (node.startedAt ?? Date.now() - estimatedDur * 1000)) / 1000);

            const report: import('../common/task-context').TaskFeedbackReport = {
                taskContextId: `bt_${treeId}_${nodeId}`,
                entityId,
                capabilityId: (node.action ?? 'patrol').toLowerCase(),
                timestamp: Date.now(),
                auto: {
                    outcome: 'success',
                    plannedDurationSec: estimatedDur,
                    actualDurationSec: Math.round(actualDur),
                    timeEfficiency: estimatedDur / Math.max(1, actualDur),
                    waypointsPlanned: waypoints.length,
                    waypointsReached: waypoints.length,
                    completionRate: 1,
                },
            };

            store.append(report);
            console.log(`[ZhoCore] BT action feedback collected: ${nodeId} (${node.name}) for ${entityId}`);

            this.wsServer.broadcast({
                type: 'task_feedback_request',
                data: {
                    taskContextId: report.taskContextId,
                    taskName: node.name || tree.name || '任务',
                    entityId,
                    entityName: this.resolveDisplayName(entityId),
                    autoMetrics: report.auto,
                },
            });

            this.adjustCapabilitiesForEntity(entityId, adjuster, store);
        } catch (err) {
            console.warn(`[ZhoCore] Failed to collect BT action feedback:`, err);
        }
    }

    /**
     * UAID → 短名映射：从 UAID 格式提取基础实体名进行模糊匹配
     * 例如: BP_Warhound_C_UAID_C0470E57A238E4B402_1798695706 → BP_Warhound_C-6
     */
    private resolveEntityId(rawId: string): string {
        // 优先使用 ContextIndexer 的 UAID→稳定ID 映射（从 state 消息中学习）
        const fromUaidMap = this.contextIndexer.resolveUaid(rawId);
        if (fromUaidMap !== rawId) return fromUaidMap;

        const cached = this.entityIdAliases.get(rawId);
        if (cached) {
            const hasActiveTracker = this.waypointTracker.has(cached) || this.btWaypointTracker.has(cached);
            if (hasActiveTracker) {
                return cached;
            }
            this.entityIdAliases.delete(rawId);
        }

        if (this.waypointTracker.has(rawId) || this.btWaypointTracker.has(rawId)) return rawId;

        const uaidMatch = rawId.match(/^(.+?)_UAID_/);
        if (uaidMatch) {
            const prefix = uaidMatch[1];
            const allTrackedIds = [...this.waypointTracker.keys(), ...this.btWaypointTracker.keys()];
            for (const trackedId of allTrackedIds) {
                const trackedPrefix = trackedId.replace(/-\d+$/, '');
                if (trackedPrefix === prefix || trackedId.startsWith(prefix)) {
                    this.entityIdAliases.set(rawId, trackedId);
                    console.log(`[ZhoCore] Entity alias: ${rawId} → ${trackedId}`);
                    return trackedId;
                }
            }
        }

        if (cached) return cached;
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
        const ganttTracker = this.btWaypointTracker.get(entityId);

        if (!tracker && !ganttTracker) return;

        const displayName = this.resolveDisplayName(entityId);

        if (tracker) {
            tracker.reached++;
            const wp = tracker.waypoints[tracker.reached - 1];
            const coordStr = wp ? `(${this.fmtNum(wp.x)}, ${this.fmtNum(wp.y)}, ${this.fmtNum(wp.z)})` : '';

            console.log(`[ZhoCore] Waypoint reached: ${displayName} ${coordStr} (${tracker.reached}/${tracker.total})`);

            if (wp) {
                this.contextIndexer.updateSnapshot(entityId, {
                    pose: { x: wp.x, y: wp.y, z: wp.z, yaw: 0 },
                    state: 'MOVING',
                });
            }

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

        if (ganttTracker) {
            ganttTracker.reached++;
            const wp = ganttTracker.waypoints[ganttTracker.reached - 1];
            const coordStr = wp ? `(${this.fmtNum(wp.x)}, ${this.fmtNum(wp.y)}, ${this.fmtNum(wp.z)})` : '';
            const progress = ganttTracker.total > 0 ? ganttTracker.reached / ganttTracker.total : 0;

            console.log(`[ZhoCore] BT waypoint reached: ${displayName} ${coordStr} (${ganttTracker.reached}/${ganttTracker.total})`);

            if (wp) {
                this.contextIndexer.updateSnapshot(entityId, {
                    pose: { x: wp.x, y: wp.y, z: wp.z, yaw: 0 },
                    state: 'MOVING',
                });
            }

            this.wsServer.broadcast({
                type: 'bt_node_status_update',
                data: {
                    treeId: ganttTracker.treeId,
                    nodeId: ganttTracker.nodeId,
                    status: 'running',
                    progress,
                    timestamp: Date.now(),
                },
            });

            if (ganttTracker.reached >= ganttTracker.total) {
                console.log(`[ZhoCore] BT action completed for ${displayName}: all ${ganttTracker.total} waypoints reached`);
                this.btWaypointTracker.delete(entityId);
                this.completeBTAction(ganttTracker.treeId, ganttTracker.nodeId, entityId);
            }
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
     * 遥控指令：将前端下发的 entity_command 直接发布到 Zenoh，绕过 BT
     */
    private async handleEntityCommand(clientId: string, data: any): Promise<void> {
        const { entityId, intent, params } = data || {};
        if (!entityId || !intent) {
            console.warn(`[ZhoCore] Invalid entity_command from ${clientId}:`, data);
            return;
        }

        if (!this.zenohClient.isConnected()) {
            console.warn('[ZhoCore] entity_command: Zenoh not connected');
            return;
        }

        const NAVIGATE_INTENTS = new Set([
            'navigation', 'navigation.move_to', 'navigate', 'move', 'move_to',
        ]);

        if (NAVIGATE_INTENTS.has(intent) && params?.end) {
            const startPos = params.start || params.end;
            const endPos = params.end;
            // Protect manual navigation: suppress BT FAILURE forwarding for this entity for a window
            const guardExpiry = Date.now() + ZhoCoreBackendService.MANUAL_CONTROL_GUARD_MS;
            this.manualControlUntil.set(entityId, guardExpiry);
            console.log(`[ZhoCore] Manual control guard activated for ${entityId} (${ZhoCoreBackendService.MANUAL_CONTROL_GUARD_MS / 1000}s)`);
            try {
                const result = await this.pathPlanningService.planPath({
                    entityId,
                    startPos,
                    endPos,
                    entityType: 'robot',
                    navMeshBounds: this.navMeshCache?.bounds,
                });
                if (result.status === 'success' && result.waypoints?.length >= 2) {
                    await this.pathPlanningService.executePath(entityId, result.waypoints, {
                        speed: params.speed ?? 200.0,
                    });
                    this.contextIndexer.lockState(entityId, 'MOVING');
                    console.log(`[ZhoCore] entity_command navigate: ${entityId}, ${result.waypoints.length} waypoints`);
                } else {
                    const fallbackWaypoints = [startPos, endPos];
                    await this.pathPlanningService.executePath(entityId, fallbackWaypoints);
                    this.contextIndexer.lockState(entityId, 'MOVING');
                    console.log(`[ZhoCore] entity_command navigate (direct): ${entityId}`);
                }
            } catch (err) {
                console.error(`[ZhoCore] entity_command navigate failed for ${entityId}:`, err);
            }
        } else {
            const INTENT_TO_ACTION: Record<string, string> = {
                'perception.scan_zone': 'SCAN',
                'scan': 'SCAN',
                'detect': 'DETECT',
                'patrol': 'PATROL',
                'halt': 'WAIT',
                'stop': 'WAIT',
                'wait': 'WAIT',
                'manipulation.disarm': 'DISARM',
                'disarm': 'DISARM',
            };
            const actionType = INTENT_TO_ACTION[intent] || intent.toUpperCase();
            try {
                await this.zenohClient.publish(
                    `zho/entity/${entityId}/control/action`,
                    JSON.stringify({
                        actionType,
                        params: params || {},
                        timestamp: Date.now(),
                        source: 'remote_control',
                    })
                );
                console.log(`[ZhoCore] entity_command: ${entityId} → ${actionType}`, params);
                this.emitTrace('zenoh', 'outbound', 'ue5', 'entity_command', `遥控 ${entityId} → ${actionType}`);
            } catch (err) {
                console.error(`[ZhoCore] entity_command failed for ${entityId}:`, err);
            }
        }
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
    // ===== Behavior Tree Plan Handlers =====

    private async handlePreviewBTContext(clientId: string, data: any): Promise<void> {
        const objective = data?.objective || '';
        if (!objective) {
            this.wsServer.sendToClient(clientId, {
                type: 'bt_context_preview',
                data: { ready: false, context: null, warnings: [], errors: ['未提供任务目标'] },
            });
            return;
        }

        try {
            console.log(`[ZhoCore] BT context preview requested: "${objective}"`);

            const serializer = this.getOrCreateSerializer();

            if (this.navMeshCache) {
                serializer.setNavMeshData(this.navMeshCache);
            }
            if (this.sceneMapCache) {
                serializer.setSceneMapData(this.sceneMapCache);
            }

            const zenohConnected = this.zenohClient.isConnected();
            const checkResult = serializer.checkContext(objective, zenohConnected);

            this.wsServer.sendToClient(clientId, {
                type: 'bt_context_preview',
                data: checkResult,
            });

            const zoneCount = checkResult.context?.scene?.zones?.length ?? 0;
            const topoCount = checkResult.context?.scene?.topology?.length ?? 0;
            console.log(`[ZhoCore] BT context preview: ready=${checkResult.ready}, machines=${checkResult.context.executors.machines.length}, humans=${checkResult.context.executors.humans.length}, zones=${zoneCount}, topology=${topoCount}, sceneName=${checkResult.context?.scene?.sceneName ?? 'N/A'}, sceneMapCacheHasZones=${Array.isArray(this.sceneMapCache?.zones) ? this.sceneMapCache.zones.length : 'none'}`);
        } catch (err) {
            console.error('[ZhoCore] BT context preview failed:', err);
            this.wsServer.sendToClient(clientId, {
                type: 'bt_context_preview',
                data: { ready: false, context: null, warnings: [], errors: [String(err)] },
            });
        }
    }

    private async handleConfirmBTPlan(clientId: string, data: any): Promise<void> {
        const objective = data?.objective || '';
        const contextOverrides = data?.contextOverrides;
        const currentPhaseId: string | undefined = contextOverrides?.current_phase_id || data?.current_phase_id;

        if (!objective) {
            this.wsServer.sendToClient(clientId, {
                type: 'bt_plan_result',
                data: { success: false, error: 'No task objective provided' },
            });
            return;
        }

        try {
            console.log(`[ZhoCore] BT plan confirmed, generating: "${objective}"`);
            this._lastTaskObjective = objective;

            const serializer = this.getOrCreateSerializer();

            if (contextOverrides?.patrolPoints) {
                serializer.setPatrolPoints(contextOverrides.patrolPoints);
            }

            let planningContext = serializer.serializeForLLM(objective, 10);

            if (contextOverrides?.executors) {
                planningContext = {
                    ...planningContext,
                    executors: {
                        machines: contextOverrides.executors.machines ?? planningContext.executors.machines,
                        humans: contextOverrides.executors.humans ?? planningContext.executors.humans,
                    },
                };
            }

            // ── 后端路由：HMTA Service（默认）或 Coze ─────────────────────────
            const config = this.loadCozeConfig();
            const btBackend: string = config.btBackend ?? 'hmta';

            if (btBackend === 'hmta') {
                await this.generateBTViaHMTA(clientId, objective, planningContext, currentPhaseId);
            } else {
                await this.generateBTViaCoze(clientId, objective, planningContext);
            }
        } catch (err) {
            console.error('[ZhoCore] BT plan generation failed:', err);
            this.wsServer.sendToClient(clientId, {
                type: 'bt_plan_result',
                data: { success: false, error: String(err) },
            });
        }
    }

    /**
     * 通过 HMTA Service（Zenoh）生成行为树。
     * 将生成请求发布到 zho/bt/generate/request，结果由 Zenoh→WebSocket 桥接
     * 自动转发给所有前端客户端（progress / result / error）。
     */
    private hmtaResponseTimers = new Map<string, NodeJS.Timeout>();
    private static readonly HMTA_RESPONSE_TIMEOUT_MS = 15000;

    private async generateBTViaHMTA(clientId: string, objective: string, planningContext: any, currentPhaseId?: string): Promise<void> {
        if (!this.zenohClient.isConnected()) {
            console.error('[ZhoCore] Cannot generate BT: Zenoh not connected');
            this.wsServer.sendToClient(clientId, {
                type: 'bt_plan_result',
                data: {
                    success: false,
                    error: 'Zenoh 未连接，无法与 HMTA Service 通信。请检查 zenohd 是否已启动。',
                },
            });
            this.wsServer.sendToClient(clientId, {
                type: 'generation_progress',
                data: { step: 'pipeline', status: 'error', message: 'Zenoh 未连接' },
            });
            return;
        }

        const taskId = `bt_${Date.now()}`;

        const entities: any[] = [
            ...(planningContext.executors?.machines ?? [])
                .map((m: any) => ({
                    entity_id: m.entityId,
                    type: 'robot',
                    display_name: m.displayName ?? m.entityId,
                    status: m.state === 'offline' || m.state === 'DEAD' ? 'offline' : 'online',
                    position: m.currentPosition ?? { x: 0, y: 0, z: 0 },
                    battery: m.battery ?? 100,
                    capabilities: (m.capabilities ?? []).map((c: any) =>
                        typeof c === 'string'
                            ? { id: c, name: c }
                            : { id: c.id ?? c.name ?? String(c), name: c.name ?? c.id ?? String(c) }
                    ),
                }))
                .filter((e: any) => e.capabilities.length > 0),
            ...(planningContext.executors?.humans ?? []).map((h: any) => ({
                entity_id: h.entityId,
                type: 'human',
                display_name: h.displayName ?? h.entityId,
                status: 'online',
                capabilities: h.abilities ?? ['approve', 'report'],
            })),
        ];

        const scene = planningContext.scene ?? {};
        const environment = this.buildHMTAEnvironment(scene);

        const request: Record<string, any> = {
            task_id: taskId,
            task_description: objective,
            entities,
            environment,
            task_context: { objective },
        };
        if (currentPhaseId) {
            request.current_phase_id = currentPhaseId;
        }

        for (const e of entities) {
            console.log(`[ZhoCore] HMTA entity: ${e.entity_id} caps=[${(e.capabilities || []).map((c: any) => typeof c === 'string' ? c : `${c.id}(${c.name})`).join(', ')}]`);
        }
        console.log(`[ZhoCore] Routing BT generation to HMTA Service: task_id=${taskId}, entities=${entities.length}`);

        this.wsServer.sendToClient(clientId, {
            type: 'generation_progress',
            data: { task_id: taskId, step: 'pipeline', status: 'started', message: '已发送请求到 HMTA Service，等待响应...' },
        });

        // 超时检测：如果 HMTA Service 未启动，不会有 progress/result 回来
        const timer = setTimeout(() => {
            this.hmtaResponseTimers.delete(taskId);
            console.warn(`[ZhoCore] HMTA Service response timeout for task ${taskId}`);
            this.wsServer.sendToClient(clientId, {
                type: 'generation_progress',
                data: {
                    task_id: taskId, step: 'pipeline', status: 'error',
                    message: 'HMTA Service 无响应（超时 15s）。请检查 hmta-service 是否已启动。',
                },
            });
            this.wsServer.sendToClient(clientId, {
                type: 'bt_plan_result',
                data: {
                    success: false,
                    error: 'HMTA Service 无响应。请确认 hmta-service 已启动（cd hmta-service && python -m app.main）。',
                },
            });
        }, ZhoCoreBackendService.HMTA_RESPONSE_TIMEOUT_MS);
        this.hmtaResponseTimers.set(taskId, timer);

        await this.zenohClient.publish('zho/bt/generate/request', JSON.stringify(request));
        this.emitTrace('zenoh', 'outbound', 'hmta', 'bt_generate_request', `BT 生成请求 task_id=${taskId}, ${entities.length} 实体`);
    }

    /**
     * Build HMTA-compatible environment from real UE data.
     *
     * Priority:
     * 1. sceneMapCache (SSSG zones from UE via zho/scene/map) — real zone boundaries & centers
     * 2. scene.patrolPoints — user-selected or UE-published patrol waypoints
     * 3. Fallback: generate grid zones from scene bounds
     */
    private buildHMTAEnvironment(scene: any): Record<string, any> {
        const bounds = scene.bounds ?? { minX: -5000, minY: -5000, maxX: 5000, maxY: 5000 };
        const patrolPoints: any[] = scene.patrolPoints ?? [];

        // ── 1. Build zones from SSSG (real UE zone data) ──────────────────
        const zones: Record<string, any> = {};
        const sssgZones = this.sceneMapCache?.zones;
        const sssgLandmarks = this.sceneMapCache?.landmarks;
        const sssgPois = this.sceneMapCache?.pois;

        if (sssgZones && Array.isArray(sssgZones) && sssgZones.length > 0) {
            for (const zone of sssgZones) {
                const zoneId = (zone.id || zone.display_name || '').replace(/\s+/g, '_').toLowerCase() || `zone_${Object.keys(zones).length}`;
                const center = zone.center ?? this.computePolygonCenter(zone.boundary_2d);
                const zRange = zone.z_range;

                zones[zoneId] = {
                    name: zone.display_name || zoneId,
                    center: center ? {
                        x: center.x,
                        y: center.y,
                        z: center.z ?? (zRange ? (zRange.min + zRange.max) / 2 : 0),
                    } : null,
                    shape: zone.shape || 'polygon',
                    radius: zone.radius,
                    boundary_2d: zone.boundary_2d,
                    z_range: zRange,
                    floor: zone.floor,
                    floor_name: zone.floor_name,
                    type: zone.type,
                    navigable: zone.navigable ?? true,
                    connects_floors: zone.connects_floors,
                    semantics: zone.semantics ?? {},
                    tags: zone.tags,
                };

                if (center && patrolPoints.length > 0) {
                    const zoneRadius = zone.radius ?? this.estimateZoneRadius(zone.boundary_2d, center);
                    zones[zoneId].patrolPoints = patrolPoints.filter((p: any) => {
                        if (!p.position) return false;
                        const dx = p.position.x - center.x;
                        const dy = p.position.y - center.y;
                        return Math.sqrt(dx * dx + dy * dy) < zoneRadius;
                    });
                }
            }
            console.log(`[ZhoCore] Built ${Object.keys(zones).length} HMTA zones from SSSG`);
        }

        // ── 2. Fallback: grid zones if no SSSG data ───────────────────────
        if (Object.keys(zones).length === 0) {
            const midX = (bounds.minX + bounds.maxX) / 2;
            const midY = (bounds.minY + bounds.maxY) / 2;
            const quadrants = [
                { id: 'zone_a', name: 'A区', cx: (bounds.minX + midX) / 2, cy: (bounds.minY + midY) / 2, bMinX: bounds.minX, bMinY: bounds.minY, bMaxX: midX, bMaxY: midY },
                { id: 'zone_b', name: 'B区', cx: (midX + bounds.maxX) / 2, cy: (bounds.minY + midY) / 2, bMinX: midX, bMinY: bounds.minY, bMaxX: bounds.maxX, bMaxY: midY },
                { id: 'zone_c', name: 'C区', cx: (bounds.minX + midX) / 2, cy: (midY + bounds.maxY) / 2, bMinX: bounds.minX, bMinY: midY, bMaxX: midX, bMaxY: bounds.maxY },
                { id: 'zone_d', name: 'D区', cx: (midX + bounds.maxX) / 2, cy: (midY + bounds.maxY) / 2, bMinX: midX, bMinY: midY, bMaxX: bounds.maxX, bMaxY: bounds.maxY },
            ];
            for (const q of quadrants) {
                zones[q.id] = {
                    name: q.name,
                    center: { x: q.cx, y: q.cy, z: 0 },
                    shape: 'rect',
                    bounds: { minX: q.bMinX, minY: q.bMinY, maxX: q.bMaxX, maxY: q.bMaxY },
                };
            }
            console.log('[ZhoCore] No SSSG zones, generated fallback 2x2 grid');
        }

        // ── 3. Landmarks & POIs as named locations ────────────────────────
        const landmarks: any[] = [];
        if (sssgLandmarks && Array.isArray(sssgLandmarks)) {
            for (const lm of sssgLandmarks) {
                landmarks.push({
                    id: lm.id,
                    name: lm.display_name ?? lm.id,
                    position: lm.position ? { x: lm.position.x, y: lm.position.y, z: lm.position.z ?? 0 } : null,
                    type: lm.type,
                });
            }
        }
        if (sssgPois && Array.isArray(sssgPois)) {
            for (const poi of sssgPois) {
                landmarks.push({
                    id: poi.id,
                    name: poi.display_name ?? poi.id,
                    position: poi.position ? { x: poi.position.x, y: poi.position.y, z: poi.position.z ?? 0 } : null,
                    type: poi.type,
                    confirmed: poi.confirmed,
                });
            }
        }

        const result: Record<string, any> = {
            scene_name: this.sceneMapCache?.scene_name ?? (scene.navMeshSummary ? 'navmesh_map' : 'default_map'),
            bounds,
            zones,
            landmarks,
            obstacles: scene.obstacles ?? [],
            has_nav_mesh: scene.hasNavMesh ?? false,
            patrol_points: patrolPoints.map((p: any) => ({
                id: p.id,
                name: p.name,
                position: p.position,
            })),
        };

        // Topology (zone adjacency graph from SSSG)
        const topology = this.sceneMapCache?.topology;
        if (topology && Array.isArray(topology) && topology.length > 0) {
            result.topology = topology;
        }

        // Floors metadata
        const floors = this.sceneMapCache?.floors;
        if (floors && Array.isArray(floors)) {
            result.floors = floors;
        }

        // World frame metadata (unit, scale)
        const worldFrame = this.sceneMapCache?.world_frame;
        if (worldFrame) {
            result.unit = worldFrame.unit ?? 'cm';
            result.scale_factor = worldFrame.scale_factor ?? 100;
        }

        return result;
    }

    private computePolygonCenter(boundary: any[] | undefined): { x: number; y: number; z: number } | null {
        if (!boundary || boundary.length === 0) return null;
        let sx = 0, sy = 0;
        for (const p of boundary) {
            sx += p.x ?? 0;
            sy += p.y ?? 0;
        }
        return { x: sx / boundary.length, y: sy / boundary.length, z: 0 };
    }

    private estimateZoneRadius(boundary: any[] | undefined, center: { x: number; y: number }): number {
        if (!boundary || boundary.length === 0) return 1000;
        let maxDist = 0;
        for (const p of boundary) {
            const dx = (p.x ?? 0) - center.x;
            const dy = (p.y ?? 0) - center.y;
            maxDist = Math.max(maxDist, Math.sqrt(dx * dx + dy * dy));
        }
        return maxDist || 1000;
    }

    /**
     * 当收到 HMTA 进度/结果消息时取消超时计时器
     */
    private cancelHmtaTimeout(taskId: string): void {
        const timer = this.hmtaResponseTimers.get(taskId);
        if (timer) {
            clearTimeout(timer);
            this.hmtaResponseTimers.delete(taskId);
        }
    }

    /**
     * 通过 Coze Workflow 生成行为树（旧路径，btBackend = "coze" 时使用）。
     */
    private async generateBTViaCoze(clientId: string, objective: string, planningContext: any): Promise<void> {
        const contextJson = JSON.stringify(planningContext);
        console.log(`[ZhoCore] Routing BT generation to Coze: context ${contextJson.length} chars`);

        const tree = await this.generateBTFromLLM(objective, planningContext, contextJson);

        if (tree) {
            this.activeBehaviorTree = tree;
            this.persistLastBT(tree, objective);
            console.log(`[ZhoCore] BehaviorTree saved: ${tree.id}, ${Object.keys(tree.nodes).length} nodes`);
        }
        this.wsServer.broadcast({
            type: 'bt_plan_result',
            data: { success: !!tree, tree, planningContext, error: tree ? undefined : 'Failed to parse BehaviorTree from LLM output' },
        });
    }

    private async handleRequestBTPlan(clientId: string, data: any): Promise<void> {
        const objective = data?.objective || data?.taskObjective || '';
        if (!objective) {
            this.wsServer.sendToClient(clientId, {
                type: 'bt_plan_result',
                data: { success: false, error: 'No task objective provided' },
            });
            return;
        }

        try {
            console.log(`[ZhoCore] BT plan requested: "${objective}"`);
            this._lastTaskObjective = objective;

            const serializer = this.getOrCreateSerializer();
            const planningContext = serializer.serializeForLLM(objective, 10);

            const config = this.loadCozeConfig();
            const btBackend: string = config.btBackend ?? 'hmta';

            if (btBackend === 'hmta') {
                await this.generateBTViaHMTA(clientId, objective, planningContext);
            } else {
                await this.generateBTViaCoze(clientId, objective, planningContext);
            }
        } catch (err) {
            console.error('[ZhoCore] BT plan generation failed:', err);
            this.wsServer.sendToClient(clientId, {
                type: 'bt_plan_result',
                data: { success: false, error: String(err) },
            });
        }
    }

    private handleLoadLastBT(clientId: string): void {
        const saved = this.loadLastBT();
        if (saved) {
            this.activeBehaviorTree = saved.tree;
            console.log(`[ZhoCore] Loaded last BT: ${saved.tree.id}, objective="${saved.objective}", saved at ${new Date(saved.savedAt).toLocaleString()}`);
            this.wsServer.sendToClient(clientId, {
                type: 'bt_plan_result',
                data: {
                    success: true,
                    tree: saved.tree,
                    fromCache: true,
                    objective: saved.objective,
                    savedAt: saved.savedAt,
                },
            });
        } else {
            this.wsServer.sendToClient(clientId, {
                type: 'bt_plan_result',
                data: { success: false, error: '没有缓存的行为树' },
            });
        }
    }

    private persistLastBT(tree: any, objective: string): void {
        try {
            const fs = require('fs');
            const path = require('path');
            const os = require('os');
            const dir = path.join(os.homedir(), '.zho-ide');
            if (!fs.existsSync(dir)) {
                fs.mkdirSync(dir, { recursive: true });
            }
            const filePath = path.join(dir, 'last-behavior-tree.json');
            const payload = { tree, objective, savedAt: Date.now() };
            fs.writeFileSync(filePath, JSON.stringify(payload, null, 2), 'utf-8');
            console.log(`[ZhoCore] Last BT persisted to ${filePath}`);
        } catch (err) {
            console.warn('[ZhoCore] Failed to persist last BT:', err);
        }
    }

    private loadLastBT(): { tree: any; objective: string; savedAt: number } | null {
        try {
            const fs = require('fs');
            const path = require('path');
            const os = require('os');
            const filePath = path.join(os.homedir(), '.zho-ide', 'last-behavior-tree.json');
            if (!fs.existsSync(filePath)) return null;
            const raw = fs.readFileSync(filePath, 'utf-8');
            const parsed = JSON.parse(raw);
            const tree = parsed?.tree;
            if (tree?.nodes && (tree.rootId || tree.root_id || Object.keys(tree.nodes).length > 0)) {
                return parsed;
            }
            return null;
        } catch (err) {
            console.warn('[ZhoCore] Failed to load last BT:', err);
            return null;
        }
    }

    private async generateBTFromLLM(objective: string, planningContext: any, contextJson: string): Promise<any> {
        const config = this.loadCozeConfig();
        const btWorkflowId = config.ganttPlannerWorkflowId;

        if (btWorkflowId && this.cozeClient) {
            const result = await this.runCozeWorkflowWithLog(btWorkflowId, {
                planning_context: contextJson,
                task_objective: objective,
            }, 'bt_planner');

            const cozeError = this.checkCozeError(result);
            if (cozeError) throw new Error(`Coze workflow error: ${cozeError}`);

            const llmText = this.extractCozeOutput(result);
            return this.extractBehaviorTreeFromText(llmText);
        }

        const promptTemplate = this.loadBTPromptTemplate();

        const performanceHistory = this.getBTPerformanceHistory();

        const systemPrompt = promptTemplate
            .replace('{{executors_json}}', JSON.stringify(planningContext.executors, null, 2))
            .replace('{{scene_json}}', JSON.stringify(planningContext.scene, null, 2))
            .replace('{{task_objective}}', objective)
            .replace('{{performance_history}}', performanceHistory);

        if (config.agentLlmWorkflowId && this.cozeClient) {
            const result = await this.runCozeWorkflowWithLog(config.agentLlmWorkflowId, {
                input: `根据以下信息生成人机协同行为树方案:\n任务目标: ${objective}`,
                system_prompt: systemPrompt,
            }, 'bt_llm');

            const cozeError = this.checkCozeError(result);
            if (cozeError) throw new Error(`Coze workflow error: ${cozeError}`);

            const llmText = this.extractCozeOutput(result);
            return this.extractBehaviorTreeFromText(llmText);
        }

        throw new Error('No Coze workflow configured for BT planning');
    }

    private getBTPerformanceHistory(): string {
        try {
            const store = this._feedbackStore;
            if (!store) return '';
            const recent = store.getAll?.() ?? [];
            if (recent.length === 0) return '';

            const lines = recent.slice(-10).map((r: any) => {
                const outcome = r.auto?.outcome ?? 'unknown';
                const dur = r.auto?.actualDurationSec ?? '?';
                return `- ${r.capabilityId}(${r.entityId}): ${outcome}, 耗时 ${dur}s`;
            });

            return `## 上次执行绩效\n${lines.join('\n')}`;
        } catch {
            return '';
        }
    }

    private async runCozeWorkflowWithLog(
        workflowId: string,
        params: Record<string, string>,
        endpoint: string
    ): Promise<any> {
        this.wsServer.broadcast({
            type: 'coze_api_log',
            data: {
                direction: 'request',
                endpoint,
                payload: { workflowId, params: this.truncateForLog(params) },
            },
        });
        this.emitTrace('http', 'outbound', 'coze', endpoint, `Coze Workflow 请求 ${workflowId}`);

        const startMs = Date.now();
        try {
            const result = await this.cozeClient!.runWorkflow(workflowId, params);
            const durationMs = Date.now() - startMs;

            this.wsServer.broadcast({
                type: 'coze_api_log',
                data: {
                    direction: 'response',
                    endpoint,
                    payload: this.truncateForLog(result),
                    durationMs,
                },
            });
            this.emitTrace('http', 'inbound', 'coze', endpoint, `Coze 响应 (${durationMs}ms)`);
            return result;
        } catch (err: any) {
            const durationMs = Date.now() - startMs;
            this.wsServer.broadcast({
                type: 'coze_api_log',
                data: {
                    direction: 'response',
                    endpoint,
                    payload: null,
                    durationMs,
                    error: String(err),
                },
            });
            this.emitTrace('http', 'inbound', 'coze', endpoint, `Coze 错误 (${durationMs}ms): ${String(err).substring(0, 100)}`);
            throw err;
        }
    }

    private truncateForLog(obj: any, maxLen = 2000): any {
        const str = typeof obj === 'string' ? obj : JSON.stringify(obj);
        if (!str || str.length <= maxLen) return obj;
        return str.substring(0, maxLen) + `...(truncated, total ${str.length} chars)`;
    }

    private checkCozeError(result: any): string | null {
        let parsed = result;
        if (typeof parsed === 'string') {
            try { parsed = JSON.parse(parsed); } catch { return null; }
        }
        if (parsed?.data && typeof parsed.data === 'string') {
            try { parsed = JSON.parse(parsed.data); } catch { /* keep original */ }
        }
        if (parsed && typeof parsed === 'object') {
            const code = parsed.code;
            if (code && code !== 0) {
                const msg = parsed.msg || 'Unknown error';
                console.error(`[ZhoCore] Coze workflow error: code=${code}, msg=${msg}`);
                if (msg.includes('Range of input length')) {
                    return '输入内容超过 LLM 长度限制 (30720 字符)，请减少障碍物或简化场景';
                }
                return msg;
            }
        }
        return null;
    }

    private extractCozeOutput(result: any): string {
        let data: any = typeof result === 'string' ? result : result?.data;
        if (typeof data === 'string') {
            try { data = JSON.parse(data); } catch { /* use raw string */ }
        }
        if (data && typeof data === 'object' && 'output' in data) {
            return String(data.output);
        }
        if (typeof data === 'string') return data;
        if (result && typeof result === 'object' && 'output' in result) {
            return String(result.output);
        }
        return typeof result === 'string' ? result : JSON.stringify(result);
    }

    private extractBehaviorTreeFromText(text: string): any {
        console.log(`[ZhoCore] extractBehaviorTreeFromText: input length=${text.length}`);

        const tryParse = (json: string, source: string): any => {
            try {
                const parsed = JSON.parse(json);
                if (parsed.rootId && parsed.nodes) {
                    const nodeCount = typeof parsed.nodes === 'object' ? Object.keys(parsed.nodes).length : 0;
                    console.log(`[ZhoCore] Parsed BehaviorTree from ${source}, ${nodeCount} nodes`);
                    if (!parsed.id) parsed.id = `bt_${Date.now()}`;
                    if (!parsed.version) parsed.version = 1;
                    if (!parsed.status) parsed.status = 'draft';
                    if (!parsed.createdAt) parsed.createdAt = new Date().toISOString();
                    if (!parsed.updatedAt) parsed.updatedAt = new Date().toISOString();
                    for (const node of Object.values(parsed.nodes) as any[]) {
                        if (!node.status) node.status = 'idle';
                    }
                    return parsed;
                }
            } catch { /* continue */ }
            return null;
        };

        // Step 1: markdown code block
        const codeBlockMatch = text.match(/```(?:json)?\s*\n?([\s\S]*?)\n?\s*```/);
        if (codeBlockMatch) {
            const result = tryParse(codeBlockMatch[1].trim(), 'code block');
            if (result) return result;
        }

        // Step 2: direct JSON
        let result = tryParse(text, 'direct');
        if (result) return result;

        // Step 3: nested data field
        try {
            const outer = JSON.parse(text);
            if (outer.data && typeof outer.data === 'string') {
                result = tryParse(outer.data, 'nested data');
                if (result) return result;
            }
        } catch { /* continue */ }

        // Step 4: greedy regex for "nodes"
        const nodesMatch = text.match(/\{[\s\S]*"nodes"\s*:\s*\{[\s\S]*\}[\s\S]*\}/);
        if (nodesMatch) {
            result = tryParse(nodesMatch[0], 'greedy regex');
            if (result) return result;
        }

        // Step 5: first { to last }
        const firstBrace = text.indexOf('{');
        const lastBrace = text.lastIndexOf('}');
        if (firstBrace >= 0 && lastBrace > firstBrace) {
            result = tryParse(text.substring(firstBrace, lastBrace + 1), 'brace extraction');
            if (result) return result;
        }

        console.error(`[ZhoCore] Failed to extract BehaviorTree. LLM output (first 500):\n${text.substring(0, 500)}`);
        throw new Error('No valid BehaviorTree JSON found in output');
    }

    private async handleBTApprove(clientId: string, data: any): Promise<void> {
        const treeId = data?.treeId || data?.planId;
        const tree = data?.tree || data?.plan || this.activeBehaviorTree;
        if (!treeId) return;

        if (tree && !tree.rootId && tree.root_id) {
            tree.rootId = tree.root_id;
        }
        if (tree && !tree.id && tree.tree_id) {
            tree.id = tree.tree_id;
        }

        if (!tree || !tree.nodes || !tree.rootId) {
            console.warn(`[ZhoCore] BT approve received but no valid tree data (treeId=${treeId})`);
            return;
        }

        const nodeCount = Object.keys(tree.nodes).length;
        console.log(`[ZhoCore] BT approved: ${treeId}, ${nodeCount} nodes`);

        this.activeBehaviorTree = tree;

        const { PlanVersionManager } = await import('./plan-version-manager');
        if (!this.planVersionManager) {
            this.planVersionManager = new PlanVersionManager();
        }
        this.planVersionManager.saveVersion(treeId, tree, 'Initial approved BT');

        const { Blackboard } = await import('./bt-blackboard');
        this.btBlackboard = new Blackboard(
            this.contextIndexer,
            (entityId: string) => !!this.nodeRegistry.getNode(entityId),
        );

        const { BehaviorTreeTicker } = await import('./bt-ticker');
        this.btTicker = new BehaviorTreeTicker();

        this.btTicker.onActionStarted(event => {
            this.handleBTActionStarted(event);
        });

        this.btTicker.onNodeStatusChanged(event => {
            this.wsServer.broadcast({
                type: 'bt_node_status_update',
                data: event,
            });
        });

        this.btTicker.onHumanGateReached(event => {
            console.log(`[ZhoCore] HumanGate reached: ${event.gateDescription}`);
            this.wsServer.broadcast({
                type: 'bt_human_gate_reached',
                data: event,
            });
        });

        this.btTicker.onTreeCompleted(event => {
            console.log(`[ZhoCore] BT completed: ${event.treeId} status=${event.status}`);
            this.collectBTPlanFeedback(event.treeId);
            this.wsServer.broadcast({
                type: 'bt_completed',
                data: event,
            });
        });

        this.btTicker.activate(tree, this.btBlackboard);

        this.computeAndBroadcastPlanExpectation(tree, 'approved');

        this.wsServer.broadcast({
            type: 'bt_approved',
            data: { treeId, timestamp: Date.now() },
        });

        try {
            this.zenohClient.publish('zho/bt/execute/start', JSON.stringify({
                tree_id: treeId,
                tick_period_ms: 200,
                timestamp: Date.now(),
            }));
            console.log(`[ZhoCore] Sent execution start command to HMTA: ${treeId}`);
            this.emitTrace('zenoh', 'outbound', 'hmta', 'bt_execute_start', `BT 执行启动命令 treeId=${treeId}`);
        } catch (err) {
            console.warn('[ZhoCore] Failed to send execution start to HMTA:', err);
        }
    }

    /**
     * 基于 display_name 驱逐旧实体：当同一 display_name 对应多个实体 ID
     * (后缀数字不同) 时，保留后缀最大的（最新），驱逐其余。
     * @param displayName 为空时跳过驱逐（允许注册）
     * @returns true = 允许注册；false = 该实体已过时，不应注册
     */
    /**
     * Infer device ownership when UE doesn't set metadata.owner.
     * Matches known device ID/name patterns to registered human entities.
     */
    private inferDeviceOwner(
        entityId: string,
        displayName: string,
        category: string | undefined,
    ): { owner: string; deviceType?: string } | null {
        const DEVICE_PATTERNS: Array<{ pattern: RegExp; deviceType: string }> = [
            { pattern: /^xr[_-]|xr.*glasses|眼镜/i, deviceType: 'xr_glasses' },
            { pattern: /^ring[_-]|戒指/i, deviceType: 'ring' },
            { pattern: /^glove[_-]|手套/i, deviceType: 'glove' },
            { pattern: /^tablet[_-]|平板/i, deviceType: 'tablet' },
            { pattern: /^headset[_-]|耳机/i, deviceType: 'headset' },
        ];

        const idLower = entityId.toLowerCase();
        const nameLower = displayName.toLowerCase();
        let detectedType: string | undefined;

        for (const dp of DEVICE_PATTERNS) {
            if (dp.pattern.test(idLower) || dp.pattern.test(nameLower)) {
                detectedType = dp.deviceType;
                break;
            }
        }
        if (!detectedType && category !== 'object' && category !== undefined) {
            return null;
        }
        if (!detectedType) return null;

        const allNodes = this.nodeRegistry.getAllNodes();
        const humans = allNodes.filter(n => {
            const cat = (n as any).category || n.nodeType;
            return cat === 'human' || cat === 'ENTITY_HUMAN' || cat === 'character' || cat === 'player';
        });

        if (humans.length === 1) {
            return { owner: humans[0].nodeId, deviceType: detectedType };
        }

        const idSuffix = entityId.match(/[\-_](\d+)$/)?.[1];
        if (idSuffix) {
            const match = humans.find(h => h.nodeId.includes(idSuffix));
            if (match) return { owner: match.nodeId, deviceType: detectedType };
        }

        if (humans.length > 0) {
            return { owner: humans[0].nodeId, deviceType: detectedType };
        }

        return null;
    }

    private evictStaleByDisplayName(newEntityId: string, displayName: string | undefined): boolean {
        if (!displayName) return true;

        const m = newEntityId.match(/-(\d+)$/);
        if (!m) return true;
        const newSuffix = parseInt(m[1], 10);

        const allNodes = this.nodeRegistry.getAllNodes();
        for (const node of allNodes) {
            if (node.nodeId === newEntityId) continue;
            if (node.displayName !== displayName) continue;
            const nm = node.nodeId.match(/-(\d+)$/);
            if (!nm) continue;
            if (parseInt(nm[1], 10) > newSuffix) {
                this.nodeRegistry.evict(newEntityId);
                this.contextIndexer.removeEntity(newEntityId);
                console.log(`[ZhoCore] Blocked stale entity: ${newEntityId} (newer exists: ${node.nodeId}, displayName="${displayName}")`);
                return false;
            }
        }

        this.nodeRegistry.allow(newEntityId);
        this.contextIndexer.allowEntity(newEntityId);

        for (const node of allNodes) {
            if (node.nodeId === newEntityId) continue;
            if (node.displayName !== displayName) continue;
            const nm = node.nodeId.match(/-(\d+)$/);
            if (!nm) continue;
            if (parseInt(nm[1], 10) < newSuffix) {
                this.nodeRegistry.evict(node.nodeId);
                this.contextIndexer.removeEntity(node.nodeId);
                this.wsServer.broadcast({ type: 'entity_unregister', data: { entityId: node.nodeId } });
                console.log(`[ZhoCore] Evicted stale entity: ${node.nodeId} → ${newEntityId} (displayName="${displayName}")`);
            }
        }

        for (const ctx of this.contextIndexer.getAllContexts()) {
            if (ctx.entityId === newEntityId) continue;
            if (ctx.displayName !== displayName) continue;
            const cm = ctx.entityId.match(/-(\d+)$/);
            if (!cm) continue;
            if (parseInt(cm[1], 10) < newSuffix) {
                this.contextIndexer.removeEntity(ctx.entityId);
            }
        }

        return true;
    }

    /**
     * Resolve a possibly-stale entity ID (from LLM plan) to a currently online entity.
     * UE regenerates suffix numbers on each session (e.g. BP_Warhound_C-63 → BP_Warhound_C-66).
     */
    private resolveBTEntityId(planEntityId: string): string {
        if (this.contextIndexer.getEntityContext(planEntityId)) {
            return planEntityId;
        }

        const prefix = planEntityId.replace(/_C-\d+$/, '').replace(/-\d+$/, '');
        const allEntities = this.contextIndexer.getAllContexts();
        const candidates = allEntities.filter(e =>
            (e.entityId.startsWith(prefix)) &&
            e.state !== 'DEAD' && e.state !== 'DESTROYED' && e.state !== 'DISCONNECTED'
        );

        if (candidates.length === 0) {
            console.warn(`[ZhoCore] Entity remap: no online match for "${planEntityId}" (prefix=${prefix})`);
            return planEntityId;
        }

        const usedIds = new Set<string>();
        for (const [id] of this.btWaypointTracker) {
            usedIds.add(id);
        }
        const available = candidates.filter(c => !usedIds.has(c.entityId));
        const chosen = available.length > 0 ? available[0] : candidates[0];
        console.log(`[ZhoCore] Entity remap: "${planEntityId}" → "${chosen.entityId}" (${candidates.length} candidates)`);
        return chosen.entityId;
    }

    private handleBTActionStarted(event: { treeId: string; nodeId: string; node: any }): void {
        const { node } = event;
        const NAVIGATION_ACTIONS = new Set(['PATROL', 'MOVE', 'NAVIGATE', 'FOLLOW_BY_PATH', 'patrol', 'move', 'navigate', 'follow_by_path']);

        if (node.executorType === 'machine') {
            const actionParams = node.params || {};
            const upperAction = (node.action || '').toUpperCase();

            const resolvedEntityId = this.resolveBTEntityId(node.executorId);
            if (resolvedEntityId !== node.executorId) {
                console.log(`[ZhoCore] BT dispatching: ${node.name} → ${resolvedEntityId} (remapped)`);
                node.executorId = resolvedEntityId;
            } else {
                console.log(`[ZhoCore] BT dispatching: ${node.name} → ${node.executorId} (${node.action})`);
            }

            if (NAVIGATION_ACTIONS.has(node.action || '')) {
                const rawWaypoints = actionParams.waypoints;
                let waypoints: { x: number; y: number; z: number }[] | undefined;

                if (typeof rawWaypoints === 'string') {
                    try { waypoints = JSON.parse(rawWaypoints); } catch { /* ignore */ }
                } else if (Array.isArray(rawWaypoints)) {
                    waypoints = rawWaypoints;
                }

                if (waypoints && waypoints.length > 0) {
                    console.log(`[ZhoCore] BT ${upperAction} → PathPlanning: ${waypoints.length} waypoints`);
                    const speed = actionParams.speed ? parseFloat(actionParams.speed) : undefined;

                    this.btWaypointTracker.set(node.executorId, {
                        treeId: event.treeId,
                        nodeId: event.nodeId,
                        total: waypoints.length,
                        reached: 0,
                        waypoints,
                    });

                    this.contextIndexer.lockState(node.executorId, 'MOVING');

                    this.pathPlanningService.executePath(
                        node.executorId,
                        waypoints,
                        { speed, replace: true }
                    ).then(() => {
                        console.log(`[ZhoCore] Path dispatched for ${node.executorId}`);
                    }).catch(err => {
                        console.warn(`[ZhoCore] Path dispatch failed for ${node.executorId}:`, err);
                        if (this.btTicker) {
                            this.btTicker.onActionFailed(event.nodeId, `Path dispatch error: ${err}`);
                        }
                    });
                } else {
                    console.log(`[ZhoCore] ${upperAction} has no waypoints, requesting human selection`);
                    this.wsServer.broadcast({
                        type: 'bt_human_gate_reached',
                        data: {
                            treeId: event.treeId,
                            nodeId: event.nodeId,
                            gateDescription: `为 ${node.executorId} 选择${upperAction === 'PATROL' ? '巡逻' : '移动'}路径点`,
                            executorId: node.executorId,
                        },
                    });
                }
            } else if (this.zenohClient.isConnected()) {
                this.zenohClient.publish(
                    `zho/entity/${node.executorId}/control/action`,
                    JSON.stringify({
                        treeId: event.treeId,
                        nodeId: event.nodeId,
                        actionType: node.action,
                        params: actionParams,
                        timestamp: Date.now(),
                    })
                ).catch(err => console.warn('[ZhoCore] Failed to dispatch action:', err));
                this.emitTrace('zenoh', 'outbound', 'ue5', 'control_action', `${node.executorId} → ${node.action}`);
            }
        }
    }

    private _lastTaskObjective: string = '';

    private async handleBTReplan(clientId: string, data: any): Promise<void> {
        const treeId = data?.treeId || data?.planId;
        const currentTree = data?.currentTree || data?.currentPlan;
        const objective = data?.objective || currentTree?.description || this._lastTaskObjective || '';

        console.log(`[ZhoCore] BT replan requested for: ${treeId}, objective="${objective}"`);

        if (this.planVersionManager && treeId && currentTree) {
            this.planVersionManager.saveVersion(treeId, currentTree, 'Pre-replan snapshot');
        }

        if (this.btTicker?.isActive()) {
            this.btTicker.deactivate();
        }

        if (!objective) {
            this.wsServer.sendToClient(clientId, {
                type: 'bt_plan_result',
                data: { success: false, error: 'No task objective — please enter a new task in the task panel' },
            });
            return;
        }

        await this.handleRequestBTPlan(clientId, { objective });
    }

    private handleBTStop(_clientId: string, data: any): void {
        const treeId = data?.treeId;
        console.log(`[ZhoCore] BT stop requested for: ${treeId}`);

        // Deactivate the JS-side ticker
        if (this.btTicker?.isActive()) {
            this.btTicker.deactivate();
            console.log('[ZhoCore] BT ticker deactivated');
        }

        // Publish stop command to HMTA via Zenoh
        try {
            this.zenohClient.publish(
                'zho/bt/execute/stop',
                JSON.stringify({ tree_id: treeId, timestamp: Date.now() })
            );
            this.emitTrace('zenoh', 'outbound', 'hmta', 'bt_execute_stop', `BT 停止命令 treeId=${treeId}`);
            console.log(`[ZhoCore] BT stop command sent to HMTA via Zenoh: ${treeId}`);
        } catch (err) {
            console.warn('[ZhoCore] Failed to publish bt_execute_stop to Zenoh:', err);
        }
    }

    private handleBTHumanDecision(_clientId: string, data: any): void {
        const { nodeId, decision, taskId } = data || {};
        const effectiveNodeId = nodeId || taskId;
        if (!effectiveNodeId) return;

        console.log(`[ZhoCore] BT human decision: ${effectiveNodeId} → ${decision}`);

        if (this.btTicker?.isActive()) {
            this.btTicker.onHumanDecision(effectiveNodeId, decision === 'APPROVE' ? 'approve' : 'reject');
        }

        if (this._activePlanExpectation) {
            const te = this._activePlanExpectation.taskExpectations.find(t => t.taskId === taskId);
            if (te) {
                te.status = decision === 'APPROVE' ? 'completed' : 'failed';
            }
            this.wsServer.broadcast({ type: 'plan_expectation', data: this._activePlanExpectation });
        }
    }

    private handleBTParamResponse(_clientId: string, data: any): void {
        const { node_id, tree_id, params } = data || {};
        if (!node_id || !params) {
            console.warn('[ZhoCore] bt_param_response missing node_id or params');
            return;
        }
        console.log(`[ZhoCore] BT param response: node=${node_id}, params=${Object.keys(params).join(', ')}`);
        try {
            this.zenohClient.publish(
                'zho/bt/execution/param_response',
                JSON.stringify({ node_id, tree_id: tree_id || '', params })
            );
            this.emitTrace('zenoh', 'outbound', 'hmta', 'bt_param_response', `参数回传 node=${node_id}`);
        } catch (err) {
            console.warn('[ZhoCore] Failed to publish bt_param_response to Zenoh:', err);
        }
    }

    private getOrCreateFeedbackCollector(): import('./auto-feedback-collector').AutoFeedbackCollector {
        if (!this._autoFeedbackCollector) {
            const { AutoFeedbackCollector } = require('./auto-feedback-collector');
            this._autoFeedbackCollector = new AutoFeedbackCollector();
        }
        return this._autoFeedbackCollector!;
    }

    private getOrCreateFeedbackStore(): import('./feedback-store').FeedbackStore {
        if (!this._feedbackStore) {
            const { FeedbackStore } = require('./feedback-store');
            this._feedbackStore = new FeedbackStore();
        }
        return this._feedbackStore!;
    }

    private getOrCreateCapabilityAdjuster(): import('./capability-adjuster').CapabilityAdjuster {
        if (!this._capabilityAdjuster) {
            const { CapabilityAdjuster } = require('./capability-adjuster');
            this._capabilityAdjuster = new CapabilityAdjuster();
        }
        return this._capabilityAdjuster!;
    }

    private getOrCreatePlanExpectationCalc(): import('./plan-expectation-calculator').PlanExpectationCalculator {
        if (!this._planExpectationCalc) {
            const { PlanExpectationCalculator } = require('./plan-expectation-calculator');
            this._planExpectationCalc = new PlanExpectationCalculator();
        }
        return this._planExpectationCalc!;
    }

    private computeAndBroadcastPlanExpectation(plan: any, phase: 'generated' | 'approved'): void {
        try {
            const calc = this.getOrCreatePlanExpectationCalc();
            const store = this.getOrCreateFeedbackStore();
            const adjuster = this.getOrCreateCapabilityAdjuster();

            const expectation = calc.calculate(plan, this.contextIndexer, store, adjuster);
            expectation.phase = phase;
            if (phase === 'approved') {
                expectation.approvedAt = Date.now();
            }

            this._activePlanExpectation = expectation;

            this.wsServer.broadcast({
                type: 'plan_expectation',
                data: expectation,
            });
            console.log(`[ZhoCore] Plan expectation broadcast (${phase}): risk=${expectation.overallRiskScore}, tasks=${expectation.totalTaskCount}, duration=${expectation.totalEstimatedDurationSec}s`);
        } catch (err) {
            console.warn('[ZhoCore] Failed to compute plan expectation:', err);
        }
    }

    private handleTaskFeedback(_clientId: string, data: any): void {
        if (!data?.taskContextId || !data?.score) return;

        const store = this.getOrCreateFeedbackStore();
        const adjuster = this.getOrCreateCapabilityAdjuster();

        const humanFeedback = {
            score: data.score as number,
            tags: (data.tags as string[]) || [],
            comment: data.comment as string | undefined,
            ratedAt: Date.now(),
            ratedBy: data.ratedBy || 'operator',
        };

        const updated = store.updateHuman(data.taskContextId, humanFeedback);
        if (!updated) {
            console.warn(`[ZhoCore] Feedback not found for task ${data.taskContextId}`);
            return;
        }

        this.taskContextManager.getHistoryStore().updateFeedback(data.taskContextId, {
            taskContextId: data.taskContextId,
            entityId: data.entityId || '',
            capabilityId: '',
            timestamp: Date.now(),
            auto: { outcome: 'success', plannedDurationSec: 0, actualDurationSec: 0, timeEfficiency: 1, waypointsPlanned: 0, waypointsReached: 0, completionRate: 1 },
            human: humanFeedback,
        });

        const entityId = data.entityId;
        if (entityId) {
            this.adjustCapabilitiesForEntity(entityId, adjuster, store);
        }

        console.log(`[ZhoCore] Task feedback received: ${data.taskContextId}, score=${data.score}`);
    }

    private collectAndBroadcastFeedback(taskId: string): void {
        const ctx = this.taskContextManager.getTask(taskId) ??
            this.taskContextManager.getTaskHistory().find(h => h.id === taskId);
        if (!ctx) return;

        const collector = this.getOrCreateFeedbackCollector();
        const store = this.getOrCreateFeedbackStore();

        const report = collector.collect(ctx);
        if (!report) return;

        store.append(report);
        this.taskContextManager.getHistoryStore().updateFeedback(taskId, report);

        const primary = ctx.entities.find(e => e.role === 'primary');
        this.wsServer.broadcast({
            type: 'task_feedback_request',
            data: {
                taskContextId: ctx.id,
                taskName: ctx.taskName,
                entityId: primary?.entityId ?? '',
                entityName: primary?.displayName || primary?.entityId || '未知',
                autoMetrics: report.auto,
            },
        });

        const entityId = primary?.entityId;
        if (entityId) {
            const adjuster = this.getOrCreateCapabilityAdjuster();
            this.adjustCapabilitiesForEntity(entityId, adjuster, store);
        }
    }

    private adjustCapabilitiesForEntity(
        entityId: string,
        adjuster: import('./capability-adjuster').CapabilityAdjuster,
        store: import('./feedback-store').FeedbackStore,
    ): void {
        const snapshot = this.contextIndexer.getEntityContext(entityId);
        if (!snapshot) return;

        const caps = snapshot.structuredCapabilities ?? [];
        const capInfos: Array<import('./capability-adjuster').AdjustmentResult> = [];

        for (const cap of caps) {
            const feedbacks = store.getRecent(entityId, cap.id, 10);
            if (feedbacks.length === 0) continue;
            const result = adjuster.adjust(entityId, cap.id, feedbacks, cap);
            capInfos.push(result);

            cap.reliability = result.reliability;
            cap.lastEvaluatedAt = Date.now();
            if (result.adjustments.length > 0) {
                cap.adjustmentHistory = [...(cap.adjustmentHistory ?? []), ...result.adjustments].slice(-20);
            }
            if (result.shouldDisable) {
                cap.enabled = false;
            }
            cap.params = result.updatedParams;
        }

        if (capInfos.length > 0) {
            this.contextIndexer.updateSnapshot(entityId, { structuredCapabilities: caps });

            const serializer = this.getOrCreateSerializer();
            const updatedCaps = caps.filter(c => c.enabled).map(c => ({
                id: c.id,
                type: c.type,
                name: c.name,
                params: c.params,
            }));
            serializer.registerMachineCapabilities(entityId, updatedCaps);

            this.wsServer.broadcast({
                type: 'capability_updated',
                data: {
                    entityId,
                    capabilities: caps.map(c => ({
                        capabilityId: c.id,
                        capabilityName: c.name,
                        reliability: c.reliability ?? 1.0,
                        enabled: c.enabled,
                        recentHistory: adjuster.generateHistorySummary(
                            store.getRecent(entityId, c.id, 5)
                        ),
                    })),
                },
            });

            console.log(`[ZhoCore] Capabilities adjusted for ${entityId}: ${capInfos.map(r => `${r.capabilityId}=${r.reliability.toFixed(2)}`).join(', ')}`);
        }
    }

    private collectBTPlanFeedback(treeId: string): void {
        const tree = this.activeBehaviorTree;
        if (!tree || tree.id !== treeId) return;

        const store = this.getOrCreateFeedbackStore();
        const adjuster = this.getOrCreateCapabilityAdjuster();

        for (const node of Object.values(tree.nodes) as any[]) {
            if (node.type !== 'action' || node.executorType !== 'machine') continue;

            const entityId = node.executorId;
            if (!entityId) continue;

            const waypoints = node.params?.waypoints ?? [];
            const estimatedDur = node.estimatedDurationSec ?? 60;
            const startTime = node.startedAt ?? Date.now() - estimatedDur * 1000;
            const actualDur = (Date.now() - startTime) / 1000;
            const completed = node.status === 'success';

            const report: import('../common/task-context').TaskFeedbackReport = {
                taskContextId: `bt_${treeId}_${node.id}`,
                entityId,
                capabilityId: (node.action ?? 'patrol').toLowerCase(),
                timestamp: Date.now(),
                auto: {
                    outcome: completed ? 'success' : 'failed',
                    plannedDurationSec: estimatedDur,
                    actualDurationSec: Math.round(actualDur),
                    timeEfficiency: estimatedDur > 0 ? estimatedDur / Math.max(1, actualDur) : 1,
                    waypointsPlanned: waypoints.length,
                    waypointsReached: completed ? waypoints.length : 0,
                    completionRate: completed ? 1 : 0,
                },
            };

            store.append(report);
            this.adjustCapabilitiesForEntity(entityId, adjuster, store);
        }
    }

    private storeWaypointsInTaskContext(directiveId: string, waypoints: { x: number; y: number; z: number }[]): void {
        if (!this.taskContextManager) return;
        try {
            const allTasks = (this.taskContextManager as any).tasks as Map<string, any> | undefined;
            if (!allTasks) return;
            for (const [, task] of allTasks) {
                if (task.phase === 'executing' || task.phase === 'awaiting_approval') {
                    task.contextFeatures = task.contextFeatures || {};
                    task.contextFeatures.waypoints = waypoints;
                    task.contextFeatures.waypointSource = 'minimap';
                    task.contextFeatures.waypointDirectiveId = directiveId;
                    console.log(`[ZhoCore] Stored ${waypoints.length} waypoints in TaskContext ${task.id}`);
                    break;
                }
            }
        } catch (err) {
            console.warn('[ZhoCore] Failed to store waypoints in TaskContext:', err);
        }
    }

    private handleGetCapabilityStatus(clientId: string): void {
        const allContexts = this.contextIndexer.getAllContexts();
        const store = this.getOrCreateFeedbackStore();
        const adjuster = this.getOrCreateCapabilityAdjuster();
        const result: Array<{ entityId: string; entityName: string; capabilities: any[] }> = [];

        for (const [entityId, snapshot] of Object.entries(allContexts)) {
            const caps = (snapshot as any).structuredCapabilities;
            if (!caps || !Array.isArray(caps) || caps.length === 0) continue;

            const entityName = (snapshot as any).displayName || entityId;
            const capInfos = caps.map((c: any) => {
                const feedbacks = store.getRecent(entityId, c.id, 5);
                return {
                    capabilityId: c.id,
                    capabilityName: c.name,
                    reliability: c.reliability ?? 1.0,
                    enabled: c.enabled !== false,
                    recentHistory: feedbacks.length > 0
                        ? adjuster.generateHistorySummary(feedbacks)
                        : undefined,
                };
            });

            result.push({ entityId, entityName, capabilities: capInfos });
        }

        const recentFeedbacks = store.getAll().slice(-10);
        this.wsServer.sendToClient(clientId, {
            type: 'capability_status',
            data: { entities: result, recentFeedbacks },
        });
        console.log(`[ZhoCore] Capability status sent to ${clientId}: ${result.length} entities`);

        if (this._activePlanExpectation) {
            this.wsServer.sendToClient(clientId, {
                type: 'plan_expectation',
                data: this._activePlanExpectation,
            });
            console.log(`[ZhoCore] Active plan expectation sent to ${clientId}`);
        }
    }

    private getOrCreateSerializer(): import('./capability-serializer').CapabilitySerializer {
        if (!this._capabilitySerializer) {
            const { CapabilitySerializer } = require('./capability-serializer');
            this._capabilitySerializer = new CapabilitySerializer();
            (this._capabilitySerializer as any).contextIndexer = this.contextIndexer;
        }
        if (this.navMeshCache) {
            this._capabilitySerializer!.setNavMeshData(this.navMeshCache);
        }
        const store = this.getOrCreateFeedbackStore();
        const adjuster = this.getOrCreateCapabilityAdjuster();
        this._capabilitySerializer!.setFeedbackStore(store);
        this._capabilitySerializer!.setCapabilityAdjuster(adjuster);
        return this._capabilitySerializer!;
    }

    private loadBTPromptTemplate(): string {
        try {
            const fs = require('fs');
            const path = require('path');
            const configPaths = [
                path.join(process.cwd(), 'configs', 'bt-planner-prompt.md'),
                path.join(__dirname, '..', '..', '..', '..', 'configs', 'bt-planner-prompt.md'),
            ];
            for (const p of configPaths) {
                if (fs.existsSync(p)) {
                    return fs.readFileSync(p, 'utf-8');
                }
            }
        } catch (err) {
            console.warn('[ZhoCore] Failed to load BT prompt template:', err);
        }
        return '你是一个人机协同行为树规划器。请根据场景信息和执行者能力，输出 JSON 格式的 BehaviorTree 方案。根节点为 sequence，多实体用 parallel，异常处理用 selector + condition(abortMode:self)，必须包含 humanGate 节点。';
    }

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
        this.btTicker?.dispose();
        this.btBlackboard?.dispose();
        this.planVersionManager?.dispose();
        this.wsServer.dispose();
        this.nodeRegistry.dispose();
        this.zenohClient.disconnect();
    }
}
