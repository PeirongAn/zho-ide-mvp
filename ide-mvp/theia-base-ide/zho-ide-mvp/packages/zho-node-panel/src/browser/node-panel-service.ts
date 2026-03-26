import { injectable, postConstruct } from '@theia/core/shared/inversify';
import { Emitter, Event } from '@theia/core/lib/common';
import { FrontendApplicationContribution } from '@theia/core/lib/browser';
import { NodeInfo, EntityCategory, toEntityCategory, SceneMapData, SceneMapPOI } from '../common/protocol';
import { HistoryStore } from './history-store';
import type { TaskContextEvent, TaskContext } from 'zho-core/lib/common/task-context';
import type { SessionResetEvent } from 'zho-core/lib/common/scenario-session';

export interface GanttLaneWaypoints {
    executorId: string;
    executorName: string;
    executorType: 'human' | 'machine';
    taskName: string;
    waypoints: { x: number; y: number; z: number }[];
}

/**
 * 节点面板服务
 * 管理节点数据，提供订阅机制
 * 通过 WebSocket 与后端通信获取实时节点数据
 */
@injectable()
export class NodePanelService implements FrontendApplicationContribution {
    
    protected nodes: Map<string, NodeInfo> = new Map();
    protected heartbeatTimeout = 10000; // 10秒无心跳视为离线
    protected checkInterval?: NodeJS.Timeout;
    protected ws?: WebSocket;
    protected reconnectTimer?: NodeJS.Timeout;
    
    // 设置为 false 禁用模拟数据，只显示真实连接的节点
    protected readonly enableMockData = false;
    
    // 后端 WebSocket 地址
    protected readonly wsUrl = 'ws://localhost:8081';

    protected navMeshData: any = null;
    protected sceneMapData: SceneMapData | null = null;

    protected readonly onNodesChangedEmitter = new Emitter<NodeInfo[]>();
    readonly onNodesChanged: Event<NodeInfo[]> = this.onNodesChangedEmitter.event;

    protected readonly onNavMeshChangedEmitter = new Emitter<any>();
    readonly onNavMeshChanged: Event<any> = this.onNavMeshChangedEmitter.event;

    protected readonly onSceneMapChangedEmitter = new Emitter<SceneMapData>();
    readonly onSceneMapChanged: Event<SceneMapData> = this.onSceneMapChangedEmitter.event;

    protected readonly onPathPlanResultEmitter = new Emitter<any>();
    readonly onPathPlanResult: Event<any> = this.onPathPlanResultEmitter.event;

    protected readonly onPlanningRequestedEmitter = new Emitter<string>();
    readonly onPlanningRequested: Event<string> = this.onPlanningRequestedEmitter.event;

    protected readonly onExecutePathResultEmitter = new Emitter<any>();
    readonly onExecutePathResult: Event<any> = this.onExecutePathResultEmitter.event;

    protected readonly onEntityEventEmitter = new Emitter<any>();
    readonly onEntityEvent: Event<any> = this.onEntityEventEmitter.event;

    protected readonly onRewindChangedEmitter = new Emitter<{ timestamp?: number; snapshot?: any } | null>();
    readonly onRewindChanged: Event<{ timestamp?: number; snapshot?: any } | null> = this.onRewindChangedEmitter.event;

    protected readonly onWorkflowListEmitter = new Emitter<any[]>();
    readonly onWorkflowList: Event<any[]> = this.onWorkflowListEmitter.event;

    protected readonly onWorkflowStatusEmitter = new Emitter<any>();
    readonly onWorkflowStatus: Event<any> = this.onWorkflowStatusEmitter.event;

    protected readonly onWorkflowAutomationEventEmitter = new Emitter<any>();
    readonly onWorkflowAutomationEvent: Event<any> = this.onWorkflowAutomationEventEmitter.event;

    protected readonly onWorkflowNodeEmitter = new Emitter<any>();
    readonly onWorkflowNode: Event<any> = this.onWorkflowNodeEmitter.event;

    protected readonly onWorkflowInterruptEmitter = new Emitter<any>();
    readonly onWorkflowInterrupt: Event<any> = this.onWorkflowInterruptEmitter.event;

    protected readonly onWorkflowCompleteEmitter = new Emitter<any>();
    readonly onWorkflowComplete: Event<any> = this.onWorkflowCompleteEmitter.event;

    protected readonly onHumanActionEmitter = new Emitter<{ action: string; entityId?: string; detail?: string }>();
    readonly onHumanAction: Event<{ action: string; entityId?: string; detail?: string }> = this.onHumanActionEmitter.event;

    protected readonly onTaskContextEventEmitter = new Emitter<TaskContextEvent>();
    readonly onTaskContextEvent: Event<TaskContextEvent> = this.onTaskContextEventEmitter.event;

    protected readonly onTaskResetEmitter = new Emitter<void>();
    readonly onTaskReset: Event<void> = this.onTaskResetEmitter.event;

    protected readonly onWorkflowDefinitionEmitter = new Emitter<any>();
    readonly onWorkflowDefinition: Event<any> = this.onWorkflowDefinitionEmitter.event;

    protected readonly onPublishResultEmitter = new Emitter<{ success: boolean; workflowId?: string; error?: string }>();
    readonly onPublishResult: Event<{ success: boolean; workflowId?: string; error?: string }> = this.onPublishResultEmitter.event;

    protected readonly onWorkflowCatalogEmitter = new Emitter<{ workflows: any[]; zenohConnected: boolean }>();
    readonly onWorkflowCatalog: Event<{ workflows: any[]; zenohConnected: boolean }> = this.onWorkflowCatalogEmitter.event;

    protected readonly onAgentWorkflowSelectedEmitter = new Emitter<any>();
    readonly onAgentWorkflowSelected: Event<any> = this.onAgentWorkflowSelectedEmitter.event;

    protected readonly onAgentExecutionEventEmitter = new Emitter<any>();
    readonly onAgentExecutionEvent: Event<any> = this.onAgentExecutionEventEmitter.event;

    protected readonly onAgentExecutionCompleteEmitter = new Emitter<any>();
    readonly onAgentExecutionComplete: Event<any> = this.onAgentExecutionCompleteEmitter.event;

    // Legacy Gantt emitters (still fire for backward compatibility)
    protected readonly onGanttPlanResultEmitter = new Emitter<any>();
    readonly onGanttPlanResult: Event<any> = this.onGanttPlanResultEmitter.event;

    protected readonly onGanttPlanApprovedEmitter = new Emitter<any>();
    readonly onGanttPlanApproved: Event<any> = this.onGanttPlanApprovedEmitter.event;

    protected readonly onGanttTaskStatusUpdateEmitter = new Emitter<any>();
    readonly onGanttTaskStatusUpdate: Event<any> = this.onGanttTaskStatusUpdateEmitter.event;

    protected readonly onGanttHumanTaskTriggeredEmitter = new Emitter<any>();
    readonly onGanttHumanTaskTriggered: Event<any> = this.onGanttHumanTaskTriggeredEmitter.event;

    protected readonly onGanttContextPreviewEmitter = new Emitter<any>();
    readonly onGanttContextPreview: Event<any> = this.onGanttContextPreviewEmitter.event;

    // BT emitters
    protected readonly onBTPlanResultEmitter = new Emitter<any>();
    readonly onBTPlanResult: Event<any> = this.onBTPlanResultEmitter.event;

    protected readonly onBTApprovedEmitter = new Emitter<any>();
    readonly onBTApproved: Event<any> = this.onBTApprovedEmitter.event;

    protected readonly onBTNodeStatusUpdateEmitter = new Emitter<any>();
    readonly onBTNodeStatusUpdate: Event<any> = this.onBTNodeStatusUpdateEmitter.event;

    protected readonly onBTHumanGateReachedEmitter = new Emitter<any>();
    readonly onBTHumanGateReached: Event<any> = this.onBTHumanGateReachedEmitter.event;

    protected readonly onBTContextPreviewEmitter = new Emitter<any>();
    readonly onBTContextPreview: Event<any> = this.onBTContextPreviewEmitter.event;

    protected readonly onBTCompletedEmitter = new Emitter<any>();
    readonly onBTCompleted: Event<any> = this.onBTCompletedEmitter.event;

    protected readonly onPhaseCompletedEmitter = new Emitter<any>();
    readonly onPhaseCompleted: Event<any> = this.onPhaseCompletedEmitter.event;

    protected readonly onZoneCoverageChangedEmitter = new Emitter<any>();
    readonly onZoneCoverageChanged: Event<any> = this.onZoneCoverageChangedEmitter.event;

    protected readonly onScanGridChangedEmitter = new Emitter<any>();
    readonly onScanGridChanged: Event<any> = this.onScanGridChangedEmitter.event;

    protected readonly onTaskQueueUpdateEmitter = new Emitter<any>();
    readonly onTaskQueueUpdate: Event<any> = this.onTaskQueueUpdateEmitter.event;

    protected readonly onBTParamRequestEmitter = new Emitter<any>();
    readonly onBTParamRequest: Event<any> = this.onBTParamRequestEmitter.event;

    // ── HMTA Service new message types ────────────────────────────────────────

    // LangGraph multi-agent step progress (Zenoh: zho/bt/generate/{id}/progress)
    protected readonly onGenerationProgressEmitter = new Emitter<any>();
    readonly onGenerationProgress: Event<any> = this.onGenerationProgressEmitter.event;

    // py_trees per-tick node status snapshot (Zenoh: zho/bt/execution/tick)
    protected readonly onBTTickSnapshotEmitter = new Emitter<any>();
    readonly onBTTickSnapshot: Event<any> = this.onBTTickSnapshotEmitter.event;

    // Human Directive card from HMTA Service (Zenoh: zho/directive/{id})
    protected readonly onHumanDirectiveEmitter = new Emitter<any>();
    readonly onHumanDirective: Event<any> = this.onHumanDirectiveEmitter.event;

    // Profiler gantt data (Zenoh: zho/bt/profiler/gantt)
    protected readonly onProfilerGanttEmitter = new Emitter<any>();
    readonly onProfilerGantt: Event<any> = this.onProfilerGanttEmitter.event;

    // Profiler bottleneck analysis (Zenoh: zho/bt/profiler/bottlenecks)
    protected readonly onProfilerBottlenecksEmitter = new Emitter<any>();
    readonly onProfilerBottlenecks: Event<any> = this.onProfilerBottlenecksEmitter.event;

    // Proficiency proposals (Zenoh: zho/bt/profiler/capability_proposals)
    protected readonly onProficiencyProposalsEmitter = new Emitter<any>();
    readonly onProficiencyProposals: Event<any> = this.onProficiencyProposalsEmitter.event;

    // Proficiency log history (Zenoh: zho/bt/profiler/proficiency_history)
    protected readonly onProficiencyHistoryEmitter = new Emitter<any[]>();
    readonly onProficiencyHistory: Event<any[]> = this.onProficiencyHistoryEmitter.event;

    // Bottleneck history (Zenoh: zho/bt/profiler/bottleneck_history)
    protected readonly onBottleneckHistoryEmitter = new Emitter<any[]>();
    readonly onBottleneckHistory: Event<any[]> = this.onBottleneckHistoryEmitter.event;

    // Mission lifecycle events (Zenoh: zho/bt/mission_started + zho/bt/mission_summary)
    protected readonly onMissionStartedEmitter = new Emitter<any>();
    readonly onMissionStarted: Event<any> = this.onMissionStartedEmitter.event;

    /** Call from task-panel when user sends an intent — starts the mission timer immediately. */
    signalMissionStarted(objective?: string): void {
        this.onMissionStartedEmitter.fire({
            mission_started_at: Date.now(),
            task_id: 'frontend',
            objective,
        });
    }

    protected readonly onMissionSummaryEmitter = new Emitter<any>();
    readonly onMissionSummary: Event<any> = this.onMissionSummaryEmitter.event;

    // Oracle capability judgments (Zenoh: zho/oracle/capability_judgments)
    protected readonly onOracleJudgmentsEmitter = new Emitter<any>();
    readonly onOracleJudgments: Event<any> = this.onOracleJudgmentsEmitter.event;

    /** 统一消息流转追踪事件 */
    protected readonly onMessageTraceEmitter = new Emitter<{
        channel: 'zenoh' | 'websocket' | 'http' | 'internal';
        direction: 'inbound' | 'outbound';
        source: string;
        msgType: string;
        summary?: string;
        detail?: any;
    }>();
    readonly onMessageTrace: Event<{
        channel: 'zenoh' | 'websocket' | 'http' | 'internal';
        direction: 'inbound' | 'outbound';
        source: string;
        msgType: string;
        summary?: string;
        detail?: any;
    }> = this.onMessageTraceEmitter.event;

    protected readonly onPatrolPointPickingEmitter = new Emitter<{ active: boolean; points?: { x: number; y: number; z: number }[] }>();
    readonly onPatrolPointPicking: Event<{ active: boolean; points?: { x: number; y: number; z: number }[] }> = this.onPatrolPointPickingEmitter.event;

    protected readonly onPatrolPointsSelectedEmitter = new Emitter<{ x: number; y: number; z: number }[]>();
    readonly onPatrolPointsSelected: Event<{ x: number; y: number; z: number }[]> = this.onPatrolPointsSelectedEmitter.event;

    protected readonly onPatrolPointCountChangedEmitter = new Emitter<number>();
    readonly onPatrolPointCountChanged: Event<number> = this.onPatrolPointCountChangedEmitter.event;

    protected readonly onRequestPatrolSubmitEmitter = new Emitter<void>();
    readonly onRequestPatrolSubmit: Event<void> = this.onRequestPatrolSubmitEmitter.event;

    protected readonly onGanttWaypointsChangedEmitter = new Emitter<GanttLaneWaypoints[]>();
    readonly onGanttWaypointsChanged: Event<GanttLaneWaypoints[]> = this.onGanttWaypointsChangedEmitter.event;

    protected readonly onTaskFeedbackRequestEmitter = new Emitter<any>();
    readonly onTaskFeedbackRequest: Event<any> = this.onTaskFeedbackRequestEmitter.event;

    protected readonly onCapabilityUpdatedEmitter = new Emitter<any>();
    readonly onCapabilityUpdated: Event<any> = this.onCapabilityUpdatedEmitter.event;

    protected readonly onCapabilityStatusEmitter = new Emitter<any>();
    readonly onCapabilityStatus: Event<any> = this.onCapabilityStatusEmitter.event;

    protected readonly onPlanExpectationEmitter = new Emitter<any>();
    readonly onPlanExpectation: Event<any> = this.onPlanExpectationEmitter.event;

    protected readonly onSessionResetEmitter = new Emitter<SessionResetEvent>();
    readonly onSessionReset: Event<SessionResetEvent> = this.onSessionResetEmitter.event;

    // ── Hypergraph / Build / Runtime message types ────────────────────────────
    protected readonly onAllocationTraceEmitter = new Emitter<any>();
    readonly onAllocationTrace: Event<any> = this.onAllocationTraceEmitter.event;

    protected readonly onCapabilityGraphSnapshotEmitter = new Emitter<any>();
    readonly onCapabilityGraphSnapshot: Event<any> = this.onCapabilityGraphSnapshotEmitter.event;

    protected readonly onPipelineConfigEmitter = new Emitter<any>();
    readonly onPipelineConfig: Event<any> = this.onPipelineConfigEmitter.event;

    protected readonly onBuildProgressEmitter = new Emitter<any>();
    readonly onBuildProgress: Event<any> = this.onBuildProgressEmitter.event;

    protected readonly onBuildResultEmitter = new Emitter<any>();
    readonly onBuildResult: Event<any> = this.onBuildResultEmitter.event;

    protected readonly onRuntimeStatusEmitter = new Emitter<any>();
    readonly onRuntimeStatus: Event<any> = this.onRuntimeStatusEmitter.event;

    protected readonly onRuntimeAlertEmitter = new Emitter<any>();
    readonly onRuntimeAlert: Event<any> = this.onRuntimeAlertEmitter.event;

    protected readonly onInterventionAckEmitter = new Emitter<any>();
    readonly onInterventionAck: Event<any> = this.onInterventionAckEmitter.event;

    protected readonly onEditAckEmitter = new Emitter<any>();
    readonly onEditAck: Event<any> = this.onEditAckEmitter.event;

    // 实体选择事件（供 left-metadata 等面板订阅，显示实体能力详情）
    protected readonly onEntitySelectedEmitter = new Emitter<{ entityId: string; node: NodeInfo } | null>();
    readonly onEntitySelected: Event<{ entityId: string; node: NodeInfo } | null> = this.onEntitySelectedEmitter.event;

    // 能力筛选状态（供 swimlane-view / minimap 联动）
    protected _capabilityFilter: string | null = null;
    protected readonly onCapabilityFilterChangedEmitter = new Emitter<string | null>();
    readonly onCapabilityFilterChanged: Event<string | null> = this.onCapabilityFilterChangedEmitter.event;

    get capabilityFilter(): string | null { return this._capabilityFilter; }

    setCapabilityFilter(capId: string | null): void {
        this._capabilityFilter = capId;
        this.onCapabilityFilterChangedEmitter.fire(capId);
    }

    selectEntity(entityId: string | null): void {
        if (!entityId) {
            this.onEntitySelectedEmitter.fire(null);
            return;
        }
        const node = this.nodes.get(entityId);
        if (node) {
            this.onEntitySelectedEmitter.fire({ entityId, node });
        }
    }

    getAllCapabilityIds(): string[] {
        const capSet = new Set<string>();
        for (const node of this.nodes.values()) {
            if (!node.online) continue;
            if (node.structuredCapabilities) {
                for (const c of node.structuredCapabilities) {
                    capSet.add(c.id || c.name || 'unknown');
                }
            }
            if (node.capabilities) {
                for (const c of node.capabilities) {
                    capSet.add(c);
                }
            }
        }
        return Array.from(capSet).sort();
    }

    protected currentTaskContext: TaskContext | undefined;

    protected _pendingPathPlan: {
        entityId: string;
        displayName: string;
        waypoints: { x: number; y: number; z: number }[];
        taskContextId?: string;
    } | undefined;

    protected readonly onPendingPathPlanChangedEmitter = new Emitter<NodePanelService['_pendingPathPlan']>();
    readonly onPendingPathPlanChanged: Event<NodePanelService['_pendingPathPlan']> = this.onPendingPathPlanChangedEmitter.event;

    get pendingPathPlan() { return this._pendingPathPlan; }

    setPendingPathPlan(plan: NodePanelService['_pendingPathPlan']): void {
        this._pendingPathPlan = plan;
        this.onPendingPathPlanChangedEmitter.fire(plan);
    }

    confirmPendingPathPlan(): void {
        const plan = this._pendingPathPlan;
        if (!plan) return;
        this.executePath(plan.entityId, plan.waypoints, { taskContextId: plan.taskContextId });
        this._pendingPathPlan = undefined;
        this.onPendingPathPlanChangedEmitter.fire(undefined);
    }

    dismissPendingPathPlan(): void {
        this._pendingPathPlan = undefined;
        this.onPendingPathPlanChangedEmitter.fire(undefined);
    }

    protected _workflowCatalog: any[] = [];

    readonly historyStore = new HistoryStore();

    constructor() {
        // 启动心跳超时检测
        this.checkInterval = setInterval(() => {
            this.checkHeartbeatTimeouts();
            // 模拟数据持续更新心跳
            if (this.enableMockData) {
                this.updateMockHeartbeats();
            }
        }, 5000);

        // 添加模拟数据用于测试 UI（可通过 enableMockData 开关控制）
        if (this.enableMockData) {
            this.addMockData();
        }
    }

    @postConstruct()
    protected init(): void {
        console.log('[NodePanelService] Initialized');
    }

    /**
     * FrontendApplicationContribution 接口实现
     * 在应用启动时调用
     */
    onStart(): void {
        console.log('[NodePanelService] Application started, connecting to backend...');
        // 连接后端 WebSocket
        this.connectToBackend();
    }

    /**
     * 连接到后端 WebSocket 服务
     */
    protected connectToBackend(): void {
        try {
            console.log('[NodePanelService] Connecting to backend:', this.wsUrl);
            this.ws = new WebSocket(this.wsUrl);

            this.ws.onopen = () => {
                console.log('[NodePanelService] Connected to backend');
                this.ws?.send(JSON.stringify({ type: 'get_nodes' }));
                this.ws?.send(JSON.stringify({ type: 'get_entities' }));
                this.ws?.send(JSON.stringify({ type: 'get_navmesh' }));
                this.ws?.send(JSON.stringify({ type: 'get_scene_map' }));
                this.ws?.send(JSON.stringify({ type: 'get_workflows' }));
                this.ws?.send(JSON.stringify({ type: 'get_workflow_catalog' }));
                this.ws?.send(JSON.stringify({ type: 'get_capability_status' }));
            };

            this.ws.onmessage = (event) => {
                try {
                    const message = JSON.parse(event.data);
                    this.handleBackendMessage(message);
                } catch (error) {
                    console.error('[NodePanelService] Failed to parse message:', error);
                }
            };

            this.ws.onclose = () => {
                console.log('[NodePanelService] Disconnected from backend, reconnecting...');
                this.scheduleReconnect();
            };

            this.ws.onerror = (error) => {
                console.error('[NodePanelService] WebSocket error:', error);
            };
        } catch (error) {
            console.error('[NodePanelService] Failed to connect:', error);
            this.scheduleReconnect();
        }
    }

    /**
     * 处理后端消息
     */
    protected handleBackendMessage(message: { type: string; data: any }): void {
        switch (message.type) {
            case 'node_list':
                // 完整节点列表
                this.nodes.clear();
                if (Array.isArray(message.data)) {
                    message.data.forEach((node: NodeInfo) => {
                        this.nodes.set(node.nodeId, node);
                    });
                }
                this.fireNodesChanged();
                console.log('[NodePanelService] Received node list:', this.nodes.size, 'nodes');
                break;

            case 'node_registered':
            case 'node_online':
                // 节点注册/上线
                if (message.data && message.data.nodeId) {
                    this.nodes.set(message.data.nodeId, {
                        ...message.data,
                        online: true,
                        lastHeartbeat: Date.now()
                    });
                    this.fireNodesChanged();
                    console.log('[NodePanelService] Node online:', message.data.nodeId);
                }
                break;

            case 'node_offline':
                // 节点离线
                if (message.data && message.data.nodeId) {
                    const node = this.nodes.get(message.data.nodeId);
                    if (node) {
                        node.online = false;
                        this.fireNodesChanged();
                        console.log('[NodePanelService] Node offline:', message.data.nodeId);
                    }
                }
                break;

            case 'entity_update':
                if (message.data && message.data.entityId) {
                    this.mergeEntityUpdate(message.data);
                }
                break;

            case 'entity_list':
                // 完整实体列表（初始连接时）
                if (Array.isArray(message.data)) {
                    message.data.forEach((entity: any) => this.mergeEntityUpdate(entity));
                }
                break;

            case 'navmesh':
                this.navMeshData = message.data;
                this.onNavMeshChangedEmitter.fire(message.data);
                this.extractObstacleEntities(message.data);
                console.log('[NodePanelService] Received NavMesh data');
                break;

            case 'scene_map':
                this.sceneMapData = message.data as SceneMapData;
                this.onSceneMapChangedEmitter.fire(this.sceneMapData);
                console.log(`[NodePanelService] Received Scene Map: ${this.sceneMapData?.zones?.length ?? 0} zones, ${this.sceneMapData?.floors?.length ?? 0} floors`);
                break;

            case 'scene_map_poi': {
                const poiMsg = message.data;
                if (this.sceneMapData && poiMsg?.poi) {
                    if (!this.sceneMapData.pois) {
                        this.sceneMapData.pois = [];
                    }
                    const action = poiMsg.action || 'ADD';
                    if (action === 'ADD') {
                        this.sceneMapData.pois = this.sceneMapData.pois.filter(p => p.id !== poiMsg.poi.id);
                        this.sceneMapData.pois.push(poiMsg.poi as SceneMapPOI);
                    } else if (action === 'REMOVE') {
                        this.sceneMapData.pois = this.sceneMapData.pois.filter(p => p.id !== poiMsg.poi.id);
                    } else if (action === 'CONFIRM') {
                        const existing = this.sceneMapData.pois.find(p => p.id === poiMsg.poi.id);
                        if (existing) { existing.confirmed = true; }
                    } else if (action === 'UPDATE') {
                        const idx = this.sceneMapData.pois.findIndex(p => p.id === poiMsg.poi.id);
                        if (idx >= 0) { Object.assign(this.sceneMapData.pois[idx], poiMsg.poi); }
                    }
                    this.onSceneMapChangedEmitter.fire(this.sceneMapData);
                }
                break;
            }

            case 'path_plan_result':
                this.onPathPlanResultEmitter.fire(message.data);
                console.log('[NodePanelService] Path plan result:', message.data?.status);
                break;

            case 'execute_path_result':
                console.log('[NodePanelService] Execute path result:', message.data?.status);
                this.onExecutePathResultEmitter.fire(message.data);
                break;

            case 'entity_register':
                if (message.data?.entityId) {
                    this.mergeEntityUpdate({
                        entityId: message.data.entityId,
                        entityType: message.data.category,
                        category: message.data.category,
                        displayName: message.data.displayName,
                        capabilities: message.data.capabilities,
                        owner: message.data.owner,
                        deviceType: message.data.deviceType,
                        state: 'IDLE',
                    });
                    console.log('[NodePanelService] Entity registered:', message.data.entityId);
                }
                break;

            case 'entity_unregister':
                if (message.data?.entityId) {
                    this.nodes.delete(message.data.entityId);
                    this.fireNodesChanged();
                    console.log('[NodePanelService] Entity unregistered:', message.data.entityId);
                }
                break;

            case 'entity_event':
                if (message.data) {
                    const ev = message.data;
                    // 威胁/炸弹事件：注册「物」节点，供泳道物列与世界模型（与 HMTA 演示闭环对齐）
                    const THREAT_EVENTS = new Set([
                        'bomb_detected', 'threat_detected', 'suspicious_object',
                        'explosive_found', 'scan_positive', 'threat_confirmed',
                    ]);
                    const et = ev.eventType || ev.event_type;
                    if (et && THREAT_EVENTS.has(String(et))) {
                        const tid = ev.threatEntityId || ev.objectId || ev.targetId
                            || `threat-${ev.entityId}-${Date.now()}`;
                        this.mergeEntityUpdate({
                            entityId: tid,
                            category: 'object',
                            entityType: 'object',
                            displayName: ev.threatLabel || ev.label || ev.description || '可疑威胁物',
                            state: 'DETECTED',
                            pose: ev.position || ev.pose,
                            objectMeta: {
                                objectType: ev.threatType || 'bomb',
                                confidence: ev.confidence,
                                reportedBy: ev.entityId,
                            },
                        });
                    }
                    this.onEntityEventEmitter.fire(ev);
                    console.log('[NodePanelService] Entity event:', ev.entityId, et);
                }
                break;

            case 'workflow_list':
                if (Array.isArray(message.data)) {
                    this._workflowCatalog = message.data;
                    this.onWorkflowListEmitter.fire(message.data);
                    console.log('[NodePanelService] Workflow list:', message.data.length, 'workflows');
                }
                break;

            case 'workflow_status':
                if (message.data) {
                    this.onWorkflowStatusEmitter.fire(message.data);
                    console.log('[NodePanelService] Workflow status:', message.data.executionId, message.data.status);
                }
                break;

            case 'workflow_automation_event':
                if (message.data) {
                    this.onWorkflowAutomationEventEmitter.fire(message.data);
                    console.log('[NodePanelService] Automation event:', message.data.type, message.data.workflowName);
                }
                break;

            case 'workflow_node':
                if (message.data) {
                    this.onWorkflowNodeEmitter.fire(message.data);
                    console.log('[NodePanelService] Workflow node:', message.data.nodeName, message.data.status);
                }
                break;

            case 'workflow_interrupt':
                if (message.data) {
                    this.onWorkflowInterruptEmitter.fire(message.data);
                    console.log('[NodePanelService] Workflow interrupt:', message.data.executionId);
                }
                break;

            case 'workflow_complete':
                if (message.data) {
                    this.onWorkflowCompleteEmitter.fire(message.data);
                    console.log('[NodePanelService] Workflow complete:', message.data.executionId, message.data.status);
                }
                break;

            case 'task_context_event':
                if (message.data) {
                    const tcEvent = message.data as TaskContextEvent;
                    this.currentTaskContext = tcEvent.taskContext;
                    this.onTaskContextEventEmitter.fire(tcEvent);
                    console.log(`[NodePanelService] TaskContext event: ${tcEvent.eventType} [${tcEvent.taskContextId}] phase=${tcEvent.taskContext.phase}`);
                }
                break;

            case 'workflow_definition':
                if (message.data) {
                    this.onWorkflowDefinitionEmitter.fire(message.data);
                    console.log('[NodePanelService] Workflow definition received:', message.data.name || message.data.id);
                }
                break;

            case 'publish_workflow_result':
                if (message.data) {
                    this.onPublishResultEmitter.fire(message.data);
                    console.log('[NodePanelService] Publish result:', message.data.success ? 'success' : 'failed');
                }
                break;

            case 'register_workflow_result':
                if (message.data) {
                    console.log('[NodePanelService] Register workflow result:', message.data.success ? 'success' : 'failed');
                }
                break;

            case 'workflow_catalog':
                if (message.data) {
                    this._workflowCatalog = message.data.workflows || [];
                    this.onWorkflowCatalogEmitter.fire(message.data);
                    console.log(`[NodePanelService] Workflow catalog: ${this._workflowCatalog.length} workflows (zenoh: ${message.data.zenohConnected})`);
                }
                break;

            case 'agent_workflow_selected':
                if (message.data) {
                    this.onAgentWorkflowSelectedEmitter.fire(message.data);
                    console.log(`[NodePanelService] Agent selected workflow: ${message.data.workflowName}`);
                }
                break;

            case 'agent_execution_event':
                if (message.data) {
                    this.onAgentExecutionEventEmitter.fire(message.data);
                }
                break;

            case 'agent_execution_complete':
                if (message.data) {
                    this.onAgentExecutionCompleteEmitter.fire(message.data);
                    console.log(`[NodePanelService] Agent execution complete: ${message.data.status}`);
                }
                break;

            case 'generation_progress':
                if (message.data) {
                    this.onGenerationProgressEmitter.fire(message.data);
                }
                break;

            case 'bt_tick_snapshot':
                if (message.data) {
                    this.onBTTickSnapshotEmitter.fire(message.data);
                }
                break;

            case 'human_directive':
                if (message.data) {
                    this.onHumanDirectiveEmitter.fire(message.data);
                    console.log('[NodePanelService] Human directive:', message.data.directive_id);
                }
                break;

            case 'profiler_gantt':
                if (message.data) {
                    this.onProfilerGanttEmitter.fire(message.data);
                }
                break;

            case 'profiler_bottlenecks':
                if (message.data) {
                    this.onProfilerBottlenecksEmitter.fire(message.data);
                }
                break;

            case 'proficiency_proposals':
                if (message.data) {
                    this.onProficiencyProposalsEmitter.fire(message.data);
                }
                break;

            case 'proficiency_history':
                if (Array.isArray(message.data)) {
                    this.onProficiencyHistoryEmitter.fire(message.data);
                }
                break;

            case 'bottleneck_history':
                if (Array.isArray(message.data)) {
                    this.onBottleneckHistoryEmitter.fire(message.data);
                }
                break;

            case 'mission_started':
                if (message.data) {
                    this.onMissionStartedEmitter.fire(message.data);
                }
                break;

            case 'oracle_judgments':
                if (message.data) {
                    this.onOracleJudgmentsEmitter.fire(message.data);
                }
                break;

            case 'mission_summary':
                if (message.data) {
                    this.onMissionSummaryEmitter.fire(message.data);
                }
                break;

            case 'gantt_plan_result':
            case 'bt_plan_result':
                if (message.data) {
                    this.onGanttPlanResultEmitter.fire(message.data);
                    this.onBTPlanResultEmitter.fire(message.data);
                    console.log('[NodePanelService] BT plan result:', message.data.success ? 'success' : 'failed');
                    if (message.data.success && message.data.tree) {
                        this._pendingReviewTree = message.data.tree;
                        this._emitBTPlanReviewDirective(message.data.tree);
                    }
                }
                break;

            case 'gantt_plan_approved':
            case 'bt_approved':
                if (message.data) {
                    this.onGanttPlanApprovedEmitter.fire(message.data);
                    this.onBTApprovedEmitter.fire(message.data);
                }
                break;

            case 'gantt_task_status_update':
            case 'bt_node_status_update':
                if (message.data) {
                    this.onGanttTaskStatusUpdateEmitter.fire(message.data);
                    this.onBTNodeStatusUpdateEmitter.fire(message.data);
                }
                break;

            case 'gantt_human_task_triggered':
            case 'bt_human_gate_reached':
                if (message.data) {
                    this.onGanttHumanTaskTriggeredEmitter.fire(message.data);
                    this.onBTHumanGateReachedEmitter.fire(message.data);
                    console.log(`[NodePanelService] BT HumanGate: ${message.data.gateDescription || message.data.taskName}`);
                }
                break;

            case 'gantt_context_preview':
            case 'bt_context_preview':
                if (message.data) {
                    this.onGanttContextPreviewEmitter.fire(message.data);
                    this.onBTContextPreviewEmitter.fire(message.data);
                    console.log(`[NodePanelService] BT context preview: ready=${message.data.ready}`);
                }
                break;

            case 'bt_param_request':
                if (message.data) {
                    this.onBTParamRequestEmitter.fire(message.data);
                    console.log(`[NodePanelService] BT param request: node=${message.data.node_id}, intent=${message.data.intent}, missing=${(message.data.missing_params || []).map((p: any) => p.name)}`);
                }
                break;

            case 'bt_completed':
                if (message.data) {
                    this.onBTCompletedEmitter.fire(message.data);
                    console.log(`[NodePanelService] BT completed: ${message.data.treeId}`);
                }
                break;

            case 'phase_completed':
                if (message.data) {
                    this.onPhaseCompletedEmitter.fire(message.data);
                    console.log(`[NodePanelService] Phase completed: ${message.data.phase_id} status=${message.data.status}`);
                }
                break;

            case 'zone_coverage_update':
                if (message.data) {
                    this.onZoneCoverageChangedEmitter.fire(message.data);
                }
                break;

            case 'scan_grid_update':
                if (message.data) {
                    this.onScanGridChangedEmitter.fire(message.data);
                }
                break;

            case 'task_queue_update':
                if (message.data) {
                    this.onTaskQueueUpdateEmitter.fire(message.data);
                }
                break;

            case 'message_trace':
                if (message.data) {
                    this.onMessageTraceEmitter.fire(message.data);
                }
                break;

            case 'task_feedback_request':
                if (message.data) {
                    this.onTaskFeedbackRequestEmitter.fire(message.data);
                    console.log(`[NodePanelService] Feedback request for task: ${message.data.taskContextId}`);
                }
                break;

            case 'capability_updated':
                if (message.data) {
                    this.onCapabilityUpdatedEmitter.fire(message.data);
                    console.log(`[NodePanelService] Capability updated: ${message.data.entityId}`);
                }
                break;

            case 'capability_status':
                if (message.data) {
                    this.onCapabilityStatusEmitter.fire(message.data);
                    console.log(`[NodePanelService] Capability status: ${message.data.entities?.length ?? 0} entities`);
                }
                break;

            case 'plan_expectation':
                if (message.data) {
                    this.onPlanExpectationEmitter.fire(message.data);
                    console.log(`[NodePanelService] Plan expectation: phase=${message.data.phase}, risk=${message.data.overallRiskScore}`);
                }
                break;

            case 'session_reset':
                if (message.data) {
                    this.nodes.clear();
                    this.navMeshData = null;
                    this.sceneMapData = null;
                    this.historyStore.clear();
                    this.currentTaskContext = undefined;
                    this._pendingPathPlan = undefined;
                    this.fireNodesChanged();
                    this.onSessionResetEmitter.fire(message.data as SessionResetEvent);
                    console.log(`[NodePanelService] Session reset: reason=${message.data.reason}, new=${message.data.newSession?.sessionId}`);
                }
                break;

            // ── Hypergraph / Build / Runtime messages ────────────────────────
            case 'allocation_trace':
                if (message.data) {
                    this.onAllocationTraceEmitter.fire(message.data);
                }
                break;

            case 'capability_graph_snapshot':
                if (message.data) {
                    this.onCapabilityGraphSnapshotEmitter.fire(message.data);
                }
                break;

            case 'pipeline_config':
                if (message.data) {
                    this.onPipelineConfigEmitter.fire(message.data);
                }
                break;

            case 'build_progress':
                if (message.data) {
                    this.onBuildProgressEmitter.fire(message.data);
                }
                break;

            case 'build_result':
                if (message.data) {
                    this.onBuildResultEmitter.fire(message.data);
                }
                break;

            case 'runtime_status':
                if (message.data) {
                    this.onRuntimeStatusEmitter.fire(message.data);
                }
                break;

            case 'runtime_alert':
                if (message.data) {
                    this.onRuntimeAlertEmitter.fire(message.data);
                }
                break;

            case 'intervention_ack':
                if (message.data) {
                    this.onInterventionAckEmitter.fire(message.data);
                }
                break;

            case 'edit_ack':
                if (message.data) {
                    this.onEditAckEmitter.fire(message.data);
                }
                break;

            case 'pong':
                break;

            default:
                console.log('[NodePanelService] Unknown message type:', message.type);
        }
    }

    /**
     * 安排重连
     */
    protected scheduleReconnect(): void {
        if (this.reconnectTimer) {
            clearTimeout(this.reconnectTimer);
        }
        this.reconnectTimer = setTimeout(() => {
            this.connectToBackend();
        }, 5000);
    }

    /**
     * 添加模拟数据（开发阶段使用）
     */
    protected addMockData(): void {
        const now = Date.now();
        const mockNodes: NodeInfo[] = [
            {
                nodeId: 'ue5-main-001',
                nodeType: 'unreal',
                online: true,
                lastHeartbeat: now,
                capabilities: ['render', 'physics']
            },
            {
                nodeId: 'python-worker-001',
                nodeType: 'python',
                online: true,
                lastHeartbeat: now,
                capabilities: ['ai', 'compute']
            },
            {
                nodeId: 'cli-dev-001',
                nodeType: 'cli',
                online: true,
                lastHeartbeat: now,
                capabilities: ['admin']
            }
        ];

        mockNodes.forEach(node => {
            this.nodes.set(node.nodeId, node);
        });
        
        // 初始触发一次更新
        setTimeout(() => this.fireNodesChanged(), 100);
    }

    /**
     * 更新模拟数据心跳（保持在线）
     */
    protected updateMockHeartbeats(): void {
        const mockIds = ['ue5-main-001', 'python-worker-001', 'cli-dev-001'];
        const now = Date.now();
        for (const id of mockIds) {
            const node = this.nodes.get(id);
            if (node) {
                node.lastHeartbeat = now;
                node.online = true;
            }
        }
    }

    /**
     * 注册新节点
     */
    registerNode(node: NodeInfo): void {
        this.nodes.set(node.nodeId, {
            ...node,
            online: true,
            lastHeartbeat: Date.now()
        });
        this.fireNodesChanged();
    }

    /**
     * 注销节点
     */
    unregisterNode(nodeId: string): void {
        if (this.nodes.delete(nodeId)) {
            this.fireNodesChanged();
        }
    }

    /**
     * 更新节点心跳
     */
    updateHeartbeat(nodeId: string): void {
        const node = this.nodes.get(nodeId);
        if (node) {
            node.lastHeartbeat = Date.now();
            if (!node.online) {
                node.online = true;
                this.fireNodesChanged();
            }
        }
    }

    /**
     * 获取所有节点
     */
    async getAllNodes(): Promise<NodeInfo[]> {
        return Array.from(this.nodes.values());
    }

    /**
     * 获取指定节点
     */
    getNode(nodeId: string): NodeInfo | undefined {
        return this.nodes.get(nodeId);
    }

    /**
     * 合并实体状态更新到节点列表
     */
    private static readonly TERMINAL_ENTITY_STATES = new Set(['DEAD', 'DESTROYED', 'DISCONNECTED']);

    private _mergeLogIds = new Set<string>();
    protected mergeEntityUpdate(entity: any): void {
        const entityId = entity.entityId;
        if (!entityId) return;

        if (!this._mergeLogIds.has(entityId) && !entityId.startsWith('Baked')) {
            this._mergeLogIds.add(entityId);
            console.log(`[mergeEntity] ${entityId} raw: category=${entity.category} entityType=${entity.entityType} state=${entity.state}`);
        }

        const stateUpper = (entity.state || '').toUpperCase();
        if (NodePanelService.TERMINAL_ENTITY_STATES.has(stateUpper)) {
            const existing = this.nodes.get(entityId);
            if (existing) {
                existing.online = false;
                existing.entityState = stateUpper;
                this.fireNodesChanged();
            }
            return;
        }

        const rawType = entity.category || entity.entityType;
        const resolvedCategory: EntityCategory | undefined =
            toEntityCategory(rawType) || toEntityCategory(entity.entityType) || undefined;
        if (!this._mergeLogIds.has(entityId + '_resolved')) {
            this._mergeLogIds.add(entityId + '_resolved');
            if (!entityId.startsWith('Baked')) {
                console.log(`[mergeEntity] ${entityId} resolved: rawType=${rawType} → category=${resolvedCategory}`);
            }
        }

        const existing = this.nodes.get(entityId);
        if (existing) {
            if (entity.pose) existing.pose = entity.pose;
            if (entity.state) existing.entityState = entity.state;
            if (entity.battery !== undefined) existing.battery = entity.battery;
            if (resolvedCategory) {
                existing.category = resolvedCategory;
                existing.nodeType = resolvedCategory;
            } else if (rawType) {
                existing.nodeType = rawType;
            }
            if (entity.displayName) {
                existing.displayName = entity.displayName;
            }
            if (entity.structuredCapabilities) existing.structuredCapabilities = entity.structuredCapabilities;
            if (entity.extent) existing.extent = entity.extent;
            if (entity.objectMeta) {
                existing.objectMeta = { ...existing.objectMeta, ...entity.objectMeta };
            }
            if (entity.owner) existing.owner = entity.owner;
            if (entity.deviceType) existing.deviceType = entity.deviceType;
            existing.online = true;
            existing.lastHeartbeat = entity.lastUpdated || Date.now();
        } else {
            this.nodes.set(entityId, {
                nodeId: entityId,
                nodeType: resolvedCategory || rawType || 'unknown',
                online: true,
                lastHeartbeat: entity.lastUpdated || Date.now(),
                capabilities: entity.capabilities || [],
                structuredCapabilities: entity.structuredCapabilities,
                pose: entity.pose,
                entityState: entity.state,
                battery: entity.battery,
                category: resolvedCategory,
                displayName: entity.displayName || entityId,
                extent: entity.extent,
                objectMeta: entity.objectMeta,
                owner: entity.owner,
                deviceType: entity.deviceType,
            });
        }
        this.fireNodesChanged();
    }

    /**
     * 从 NavMesh 数据中提取障碍物/物体，注册为"物"类节点
     */
    protected extractObstacleEntities(navMeshData: any): void {
        if (!navMeshData?.obstacles || !Array.isArray(navMeshData.obstacles)) return;

        let count = 0;
        for (const obs of navMeshData.obstacles) {
            if (!obs.id || !obs.position) continue;
            const nodeId = obs.id;
            const existing = this.nodes.get(nodeId);
            const objMeta = {
                objectType: obs.type || 'obstacle',
                extent: obs.extent || obs.size || undefined,
                vertices: obs.vertices,
                isStatic: obs.isStatic ?? true,
                traversable: obs.traversable ?? false,
                material: obs.material,
                ueClass: obs.ueClass || obs.class,
            };
            if (!existing) {
                this.nodes.set(nodeId, {
                    nodeId,
                    nodeType: obs.type || 'object',
                    online: true,
                    lastHeartbeat: Date.now(),
                    capabilities: [],
                    category: 'object',
                    displayName: obs.name || nodeId,
                    pose: { x: obs.position.x, y: obs.position.y, z: obs.position.z },
                    extent: obs.extent || obs.size || undefined,
                    objectMeta: objMeta,
                });
                count++;
            } else {
                existing.pose = { x: obs.position.x, y: obs.position.y, z: obs.position.z };
                existing.online = true;
                if (obs.extent || obs.size) existing.extent = obs.extent || obs.size;
                existing.objectMeta = { ...existing.objectMeta, ...objMeta };
            }
        }
        if (count > 0) {
            console.log(`[NodePanelService] Registered ${count} obstacle entities from NavMesh`);
            this.fireNodesChanged();
        }
    }

    /**
     * 请求开始路径规划（通知 MinimapWidget 进入 planning 模式）
     */
    requestStartPlanning(entityId: string): void {
        this.onPlanningRequestedEmitter.fire(entityId);
    }

    /**
     * 发送任意消息到后端 WebSocket
     */
    sendMessage(message: { type: string; data?: any }): void {
        if (this.ws && this.ws.readyState === WebSocket.OPEN) {
            this.ws.send(JSON.stringify(message));
        }
        this._trackHumanAction(message);
    }

    private _trackHumanAction(message: { type: string; data?: any }): void {
        const data = message.data;
        if (!data) return;

        if (message.type === 'human_response') {
            const decision: string = data.decision || '';
            const wpCount = data.waypoints?.length || 0;
            const ACTION_DESC: Record<string, string> = {
                approve: '已审批执行',
                reject: '已拒绝执行',
                submit_waypoints: `已规划路径 (${wpCount} 个点)`,
                replan: '已请求重新规划',
            };
            const desc = ACTION_DESC[decision] || `已响应: ${decision}`;
            this.onHumanActionEmitter.fire({ action: 'directive_response', detail: desc });
        }
    }

    /**
     * 请求 UE5 相机聚焦到指定实体
     */
    focusEntity(entityId: string): void {
        if (this.ws && this.ws.readyState === WebSocket.OPEN) {
            this.ws.send(JSON.stringify({ type: 'focus_entity', data: { entityId } }));
            console.log('[NodePanelService] Focus entity:', entityId);
        }
    }

    /**
     * 请求路径规划
     */
    requestPathPlan(entityId: string, startPos: { x: number; y: number; z: number }, endPos: { x: number; y: number; z: number }): void {
        if (this.ws && this.ws.readyState === WebSocket.OPEN) {
            this.ws.send(JSON.stringify({
                type: 'plan_path',
                data: { entityId, startPos, endPos }
            }));
            console.log('[NodePanelService] Requesting path plan:', entityId);
            this.onHumanActionEmitter.fire({
                action: 'request_path_plan',
                entityId,
                detail: `下发路径规划 → (${endPos.x?.toFixed(0)}, ${endPos.y?.toFixed(0)})`,
            });
        }
    }

    /**
     * 执行路径：将 waypoints 通过后端发布到 Zenoh，驱动 UE Actor 移动
     */
    executePath(
        entityId: string,
        waypoints: { x: number; y: number; z: number }[],
        options?: { mode?: number; speed?: number; taskContextId?: string; estimatedSeconds?: number }
    ): void {
        if (this.ws && this.ws.readyState === WebSocket.OPEN) {
            this.ws.send(JSON.stringify({
                type: 'execute_path',
                data: {
                    entityId,
                    waypoints,
                    mode: options?.mode ?? 0,
                    speed: options?.speed ?? 200.0,
                    replace: true,
                    tolerance: 50.0,
                    taskContextId: options?.taskContextId,
                    estimatedSeconds: options?.estimatedSeconds,
                }
            }));
            console.log(`[NodePanelService] Execute path: ${entityId}, ${waypoints.length} waypoints`);
        } else {
            console.error(`[NodePanelService] Cannot execute path: WebSocket not open (state=${this.ws?.readyState})`);
        }
    }

    getCurrentTaskContext(): TaskContext | undefined {
        return this.currentTaskContext;
    }

    resetCurrentTask(): void {
        this.currentTaskContext = undefined;
        this.onTaskResetEmitter.fire();
        console.log('[NodePanelService] Current task reset');
    }

    registerAgentWorkflow(wf: any): void {
        if (this.ws && this.ws.readyState === WebSocket.OPEN) {
            this.ws.send(JSON.stringify({
                type: 'register_agent_workflow',
                data: wf,
            }));
            console.log(`[NodePanelService] Register agent workflow: ${wf.name || wf.id}`);
        }
    }

    /**
     * 下发遥控指令给指定实体（直接通过 Zenoh 发布到 UE）
     */
    dispatchEntityCommand(entityId: string, intent: string, params: Record<string, unknown> = {}): void {
        if (this.ws && this.ws.readyState === WebSocket.OPEN) {
            this.ws.send(JSON.stringify({
                type: 'entity_command',
                data: { entityId, intent, params },
            }));
            console.log(`[NodePanelService] Entity command: ${entityId} → ${intent}`, params);
            this.onHumanActionEmitter.fire({
                action: 'entity_command',
                entityId,
                detail: `遥控指令 ${intent}`,
            });
        }
    }

    /**
     * 回溯同步到UE：将一组实体传送到指定位置
     */
    executeTeleport(entities: { entityId: string; pose: { x: number; y: number; z: number; yaw?: number } }[]): void {
        if (this.ws && this.ws.readyState === WebSocket.OPEN) {
            this.ws.send(JSON.stringify({
                type: 'execute_teleport',
                data: { entities }
            }));
            console.log(`[NodePanelService] Execute teleport for ${entities.length} entities`);
        }
    }

    /**
     * 通知所有订阅者进入/退出回溯模式
     */
    setRewindState(state: { timestamp?: number; snapshot?: any } | null): void {
        this.onRewindChangedEmitter.fire(state);
    }

    /**
     * Request workflows filtered by entity category
     */
    requestWorkflows(entityCategory?: string): void {
        if (this.ws && this.ws.readyState === WebSocket.OPEN) {
            this.ws.send(JSON.stringify({
                type: 'get_workflows',
                data: { entityCategory }
            }));
        }
    }

    /**
     * Run a workflow for a given entity
     */
    runWorkflow(workflowId: string, entityId: string, entityCategory: string, input: Record<string, unknown>): void {
        if (this.ws && this.ws.readyState === WebSocket.OPEN) {
            this.ws.send(JSON.stringify({
                type: 'run_workflow',
                data: { workflowId, entityId, entityCategory, input }
            }));
            console.log(`[NodePanelService] Run workflow: ${workflowId} for ${entityId}`);
        }
    }

    /**
     * Send workflow decision (approve/modify/reject) for a pending interrupt
     */
    sendWorkflowDecision(executionId: string, decision: 'APPROVE' | 'MODIFY' | 'REJECT', reason?: string): void {
        if (this.ws && this.ws.readyState === WebSocket.OPEN) {
            this.ws.send(JSON.stringify({
                type: 'workflow_decision',
                data: { executionId, decision, reason }
            }));
            console.log(`[NodePanelService] Workflow decision: ${decision} for ${executionId}`);

            const labels: Record<string, string> = { APPROVE: '批准', REJECT: '拒绝', MODIFY: '修改' };
            this.onHumanActionEmitter.fire({
                action: 'workflow_decision',
                detail: `${labels[decision] || decision}${reason ? ` (${reason})` : ''}`,
            });
        }
    }

    /**
     * 手动触发场景会话重置
     */
    sendResetSession(scenarioName?: string): void {
        this.sendMessage({ type: 'reset_session', data: { scenarioName } });
    }

    // ===== Gantt Plan Methods =====

    previewGanttContext(objective: string): void {
        if (this.ws && this.ws.readyState === WebSocket.OPEN) {
            this.ws.send(JSON.stringify({
                type: 'preview_gantt_context',
                data: { objective },
            }));
            console.log(`[NodePanelService] Requesting gantt context preview: "${objective}"`);
        }
    }

    confirmGanttPlan(objective: string, contextOverrides?: any): void {
        if (this.ws && this.ws.readyState === WebSocket.OPEN) {
            this.ws.send(JSON.stringify({
                type: 'confirm_gantt_plan',
                data: { objective, contextOverrides },
            }));
            console.log(`[NodePanelService] Confirming gantt plan: "${objective}"`);
        }
    }

    startPatrolPointPicking(): void {
        this.onPatrolPointPickingEmitter.fire({ active: true });
        console.log('[NodePanelService] Started patrol point picking mode');
    }

    protected _lastSelectedPatrolPoints: { x: number; y: number; z: number }[] = [];

    get lastSelectedPatrolPoints(): { x: number; y: number; z: number }[] {
        return this._lastSelectedPatrolPoints;
    }

    finishPatrolPointPicking(points: { x: number; y: number; z: number }[]): void {
        this._lastSelectedPatrolPoints = points;
        this.onPatrolPointPickingEmitter.fire({ active: false, points });
        this.onPatrolPointsSelectedEmitter.fire(points);
        this.sendMessage({
            type: 'patrol_points_selected',
            data: { points },
        });
        console.log(`[NodePanelService] Finished patrol point picking: ${points.length} points (stored + emitter + WS)`);
    }

    notifyPatrolPointCountChanged(count: number): void {
        this.onPatrolPointCountChangedEmitter.fire(count);
    }

    requestPatrolSubmit(): void {
        this.onRequestPatrolSubmitEmitter.fire();
    }

    cancelPatrolPointPicking(): void {
        this.onPatrolPointPickingEmitter.fire({ active: false });
        console.log('[NodePanelService] Cancelled patrol point picking');
    }

    setGanttWaypoints(lanes: GanttLaneWaypoints[]): void {
        this.onGanttWaypointsChangedEmitter.fire(lanes);
    }

    clearGanttWaypoints(): void {
        this.onGanttWaypointsChangedEmitter.fire([]);
    }

    requestGanttPlan(objective: string): void {
        if (this.ws && this.ws.readyState === WebSocket.OPEN) {
            this.ws.send(JSON.stringify({
                type: 'request_gantt_plan',
                data: { objective },
            }));
            console.log(`[NodePanelService] Requesting gantt plan: "${objective}"`);
        }
    }

    approveGanttPlan(planId: string): void {
        if (this.ws && this.ws.readyState === WebSocket.OPEN) {
            this.ws.send(JSON.stringify({
                type: 'gantt_plan_approve',
                data: { planId },
            }));
        }
    }

    replanGantt(planId: string, currentPlan?: any, objective?: string): void {
        if (this.ws && this.ws.readyState === WebSocket.OPEN) {
            this.ws.send(JSON.stringify({
                type: 'gantt_plan_replan',
                data: { planId, currentPlan, objective },
            }));
        }
    }

    sendGanttTaskDecision(planId: string, taskId: string, decision: 'APPROVE' | 'REJECT', reason?: string): void {
        if (this.ws && this.ws.readyState === WebSocket.OPEN) {
            this.ws.send(JSON.stringify({
                type: 'gantt_task_decision',
                data: { planId, taskId, decision, reason },
            }));
            this.onHumanActionEmitter.fire({
                action: 'gantt_task_decision',
                detail: `${decision} task ${taskId}${reason ? ` (${reason})` : ''}`,
            });
        }
    }

    // ===== BT Plan Review Directive =========================================

    protected _pendingReviewTree: any = null;

    get pendingReviewTree(): any { return this._pendingReviewTree; }

    protected _emitBTPlanReviewDirective(tree: any): void {
        const nodes: Record<string, any> = tree.nodes || {};
        const assignments: {
            entity_id: string; task: string; action: string;
            executor_type: 'human' | 'machine'; node_id: string;
            params?: Record<string, any>;
        }[] = [];

        for (const [key, node] of Object.entries(nodes)) {
            const n = node as any;
            const nodeType: string = n.type || '';
            if (nodeType !== 'action' && nodeType !== 'humanGate') continue;
            const entityId = n.executorId || n.executor_id || n.entity_id || n.entity || '';
            const action = n.action || n.intent || n.gateDescription || n.gate_description || nodeType;
            const execType: 'human' | 'machine' = (n.executorType || n.executor_type) === 'human' ? 'human' : 'machine';
            assignments.push({
                entity_id: entityId || '(unassigned)',
                task: n.name || key,
                action,
                executor_type: nodeType === 'humanGate' ? 'human' : execType,
                node_id: n.id || n.node_id || key,
                params: n.params,
            });
        }

        const treeId = tree.id || tree.tree_id || '';
        const treeName = tree.name || 'BehaviorTree';
        const nodeCount = Object.keys(nodes).length;

        const directive = {
            directive_id: `bt_review_${treeId}_${Date.now()}`,
            directive_type: 'bt_plan_review',
            entity_id: 'operator',
            urgency: 'normal',
            task_description: '',
            situation_briefing: {
                tree_id: treeId,
                tree_name: treeName,
                node_count: nodeCount,
                assignments,
            },
            decision_options: [
                { option_id: 'approve', label: '批准执行' },
                { option_id: 'replan', label: '重新规划' },
                { option_id: 'reject', label: '拒绝' },
            ],
            issued_at: Date.now(),
        };

        console.log(`[NodePanelService] Emitting bt_plan_review directive: ${treeId} (${assignments.length} assignments)`);
        this.onHumanDirectiveEmitter.fire(directive);
    }

    // ===== Behavior Tree Methods =====

    previewBTContext(objective: string): void {
        this.sendMessage({ type: 'preview_bt_context', data: { objective } });
    }

    confirmBTPlan(objective: string, contextOverrides?: any): void {
        this.sendMessage({ type: 'confirm_bt_plan', data: { objective, contextOverrides } });
    }

    requestBTPlan(objective: string): void {
        this.sendMessage({ type: 'request_bt_plan', data: { objective } });
    }

    approveBT(treeId: string, tree?: any): void {
        this.sendMessage({ type: 'bt_approve', data: { treeId, tree } });
    }

    replanBT(treeId: string, currentTree?: any, objective?: string): void {
        this.sendMessage({ type: 'bt_replan', data: { treeId, currentTree, objective } });
    }

    loadLastBT(): void {
        this.sendMessage({ type: 'load_last_bt', data: {} });
    }

    sendBTParamResponse(nodeId: string, treeId: string, params: Record<string, any>): void {
        this.sendMessage({ type: 'bt_param_response', data: { node_id: nodeId, tree_id: treeId, params } });
        this.onHumanActionEmitter.fire({
            action: 'bt_param_response',
            detail: `params for node ${nodeId}: ${Object.keys(params).join(', ')}`,
        });
    }

    sendBTHumanDecision(treeId: string, nodeId: string, decision: 'APPROVE' | 'REJECT'): void {
        this.sendMessage({ type: 'bt_human_decision', data: { treeId, nodeId, decision } });
        this.onHumanActionEmitter.fire({
            action: 'bt_human_decision',
            detail: `${decision} node ${nodeId}`,
        });
    }

    getWorkflowCatalog(): any[] {
        return this._workflowCatalog;
    }

    getOnlineNodes(): NodeInfo[] {
        return Array.from(this.nodes.values()).filter(n => n.online);
    }

    getNavMeshData(): any {
        return this.navMeshData;
    }

    getSceneMapData(): SceneMapData | null {
        return this.sceneMapData;
    }

    /**
     * 检查心跳超时
     */
    protected checkHeartbeatTimeouts(): void {
        const now = Date.now();
        let changed = false;

        for (const node of this.nodes.values()) {
            if (node.category === 'object') continue;
            if (node.online && (now - node.lastHeartbeat > this.heartbeatTimeout)) {
                node.online = false;
                changed = true;
            }
        }

        if (changed) {
            this.fireNodesChanged();
        }
    }

    protected fireNodesChanged(): void {
        this.onNodesChangedEmitter.fire(Array.from(this.nodes.values()));
    }

    dispose(): void {
        if (this.checkInterval) {
            clearInterval(this.checkInterval);
        }
        if (this.reconnectTimer) {
            clearTimeout(this.reconnectTimer);
        }
        if (this.ws) {
            this.ws.close();
        }
        this.onNodesChangedEmitter.dispose();
        this.onNavMeshChangedEmitter.dispose();
        this.onSceneMapChangedEmitter.dispose();
        this.onPathPlanResultEmitter.dispose();
        this.onPlanningRequestedEmitter.dispose();
        this.onExecutePathResultEmitter.dispose();
        this.onEntityEventEmitter.dispose();
        this.onRewindChangedEmitter.dispose();
        this.onWorkflowListEmitter.dispose();
        this.onWorkflowStatusEmitter.dispose();
        this.onWorkflowAutomationEventEmitter.dispose();
        this.onWorkflowNodeEmitter.dispose();
        this.onWorkflowInterruptEmitter.dispose();
        this.onHumanActionEmitter.dispose();
        this.onWorkflowCompleteEmitter.dispose();
        this.onTaskContextEventEmitter.dispose();
        this.onTaskResetEmitter.dispose();
        this.onWorkflowDefinitionEmitter.dispose();
        this.onPublishResultEmitter.dispose();
        this.onWorkflowCatalogEmitter.dispose();
        this.onAgentWorkflowSelectedEmitter.dispose();
        this.onAgentExecutionEventEmitter.dispose();
        this.onAgentExecutionCompleteEmitter.dispose();
        this.onPendingPathPlanChangedEmitter.dispose();
        this.onGanttContextPreviewEmitter.dispose();
        this.onBTPlanResultEmitter.dispose();
        this.onBTApprovedEmitter.dispose();
        this.onBTNodeStatusUpdateEmitter.dispose();
        this.onBTHumanGateReachedEmitter.dispose();
        this.onBTContextPreviewEmitter.dispose();
        this.onBTParamRequestEmitter.dispose();
        this.onBTCompletedEmitter.dispose();
        this.onGenerationProgressEmitter.dispose();
        this.onBTTickSnapshotEmitter.dispose();
        this.onZoneCoverageChangedEmitter.dispose();
        this.onScanGridChangedEmitter.dispose();
        this.onTaskQueueUpdateEmitter.dispose();
        this.onHumanDirectiveEmitter.dispose();
        this.onProfilerGanttEmitter.dispose();
        this.onProfilerBottlenecksEmitter.dispose();
        this.onProficiencyProposalsEmitter.dispose();
        this.onProficiencyHistoryEmitter.dispose();
        this.onBottleneckHistoryEmitter.dispose();
        this.onOracleJudgmentsEmitter.dispose();
        this.onMessageTraceEmitter.dispose();
        this.onPatrolPointPickingEmitter.dispose();
        this.onPatrolPointsSelectedEmitter.dispose();
        this.onPatrolPointCountChangedEmitter.dispose();
        this.onRequestPatrolSubmitEmitter.dispose();
        this.onGanttWaypointsChangedEmitter.dispose();
        this.onTaskFeedbackRequestEmitter.dispose();
        this.onCapabilityUpdatedEmitter.dispose();
        this.onCapabilityStatusEmitter.dispose();
        this.onPlanExpectationEmitter.dispose();
    }
}
