import * as React from 'react';
import { injectable, inject, optional, postConstruct } from '@theia/core/shared/inversify';
import { ReactWidget } from '@theia/core/lib/browser/widgets/react-widget';
import { ExtractableWidget } from '@theia/core/lib/browser/widgets';
import { Message } from '@theia/core/lib/browser/widgets/widget';
import { OutputChannelManager } from '@theia/output/lib/browser/output-channel';
import {
    TASK_PANEL_ID,
    TASK_PANEL_LABEL,
    ChatMessage,
    TaskInfo,
    TaskStatus
} from '../common/protocol';
import { PlanReviewPanel } from './plan-review/plan-review-widget';
import { PlanService, PlanServiceClient } from 'zho-ai/lib/common/plan-service';
import { ProposedPlan, MissionGoal, DecisionType } from 'zho-ai/lib/common/plan-protocol';
import { NodePanelService } from 'zho-node-panel/lib/browser/node-panel-service';
import { MINIMAP_ID } from 'zho-node-panel/lib/common/protocol';
import { ApplicationShell } from '@theia/core/lib/browser/shell/application-shell';
import { WidgetManager } from '@theia/core/lib/browser/widget-manager';
import { DisposableCollection } from '@theia/core';

import './style.css';

interface AgentEventItem {
    id: string;
    eventType: string;
    message: string;
    nodeId?: string;
    timestamp: number;
}

type AgentState = 'idle' | 'thinking' | 'executing' | 'waiting' | 'completed' | 'failed';

function formatTime(timestamp: number): string {
    const date = new Date(timestamp);
    return date.toLocaleTimeString('zh-CN', {
        hour: '2-digit',
        minute: '2-digit'
    });
}

function getStatusIcon(status: TaskStatus): string {
    switch (status) {
        case 'pending': return '○';
        case 'running': return '';
        case 'completed': return '✓';
        case 'failed': return '✗';
        case 'cancelled': return '⊘';
        default: return '○';
    }
}

type ViewMode = 'chat' | 'plan-review' | 'gantt-action' | 'bt-action';

type BTPlanningState = 'idle' | 'context_loading' | 'context_preview' | 'generating' | 'plan_received';
/** @deprecated alias for backward compatibility */
type GanttPlanningState = BTPlanningState;

interface BTHumanGateAction {
    treeId: string;
    nodeId: string;
    gateDescription?: string;
    canModifySubtree?: boolean;
    executorId?: string;
    // Legacy compat fields
    planId?: string;
    taskId?: string;
    taskName?: string;
    action?: string;
    params?: Record<string, any>;
}
/** @deprecated alias */
type GanttHumanAction = BTHumanGateAction;

interface ParamRequestItem {
    name: string;
    type: string;
    input_mode?: string;
    description: string;
    enum?: string[];
}

interface BTParamRequest {
    node_id: string;
    tree_id: string;
    intent: string;
    entity_id: string;
    missing_params: ParamRequestItem[];
}

interface ZoneSummary {
    id: string;
    display_name: string;
    type: string;
    floor: number;
    shape: string;
    center: { x: number; y: number; z?: number };
    radius?: number;
    navigable: boolean;
    tags?: string[];
}

interface TopologyEdge {
    from: string;
    to: string;
    type?: string;
    connects_floors?: boolean;
}

interface ContextCheckResult {
    ready: boolean;
    context: {
        scene: {
            bounds: { minX: number; minY: number; maxX: number; maxY: number };
            patrolPoints: any[];
            obstacles: any[];
            hasNavMesh?: boolean;
            navMeshSummary?: string;
            zones?: ZoneSummary[];
            topology?: TopologyEdge[];
            floors?: { floor: number; name: string; z_range?: [number, number] }[];
            sceneName?: string;
        };
        executors: {
            machines: any[];
            humans: any[];
        };
        taskObjective: string;
    } | null;
    warnings: string[];
    errors: string[];
}

@injectable()
export class TaskPanelWidget extends ReactWidget implements PlanServiceClient, ExtractableWidget {
    static readonly ID = TASK_PANEL_ID;
    static readonly LABEL = TASK_PANEL_LABEL;

    isExtractable: boolean = true;
    secondaryWindow: Window | undefined = undefined;

    protected messages: ChatMessage[] = [];
    protected tasks: TaskInfo[] = [];
    protected inputValue: string = '';
    protected isProcessing: boolean = false;

    // Plan Mode 状态
    protected viewMode: ViewMode = 'chat';
    protected pendingPlan: ProposedPlan | null = null;
    protected pendingGoal: MissionGoal | null = null;
    protected orchestratorState: string = 'IDLE';

    // Agent 状态
    protected agentState: AgentState = 'idle';
    protected agentEvents: AgentEventItem[] = [];
    protected agentReasoningExpanded: boolean = false;
    protected wsClient: WebSocket | null = null;

    // 工作流选择器
    protected availableWorkflows: any[] = [];
    protected showWorkflowSelector = false;
    protected workflowEntitySelectingId: string | null = null;

    // Zenoh 工作流目录
    protected catalogWorkflows: any[] = [];
    protected zenohConnected = false;
    protected agentMetaSteps: Array<{ id: string; name: string; status: 'idle' | 'active' | 'done' }> = [
        { id: 'start_0', name: '接收任务', status: 'idle' },
        { id: 'llm_select', name: 'LLM 选择工作流', status: 'idle' },
        { id: 'execute', name: '执行工作流', status: 'idle' },
        { id: 'end_0', name: '返回结果', status: 'idle' },
    ];

    protected lastSelectionReasoning: string = '';

    // 行为树联动
    protected ganttHumanAction: BTHumanGateAction | null = null;
    protected ganttPlanReceived = false;

    // 参数请求（Skill Model: waiting_params state）
    protected pendingParamRequest: BTParamRequest | null = null;
    protected paramFormValues: Record<string, any> = {};

    // 行为树规划上下文流程
    protected ganttPlanningState: GanttPlanningState = 'idle';
    protected ganttContextResult: ContextCheckResult | null = null;
    protected ganttObjective: string = '';
    protected ganttContextCollapsed: boolean = false;
    protected ganttContextOverrides: any = null;

    // 实体内联编辑状态
    protected editingEntityId: string | null = null;
    protected editingEntityType: 'machine' | 'human' | null = null;
    protected editingEntityData: any = null;

    // HMTA LangGraph 多 Agent 生成进度
    protected generationSteps: Array<{
        id: string;
        name: string;
        status: 'idle' | 'active' | 'done' | 'error';
        durationMs?: number;
        startedAt?: number;
        message?: string;
    }> = [
        { id: 'task_planner', name: '任务分解 (Task Planner)', status: 'idle' },
        { id: 'allocator',    name: '量化分配 (Allocator)',     status: 'idle' },
        { id: 'bt_builder',   name: '行为树构建 (BT Builder)',  status: 'idle' },
        { id: 'validator',    name: '约束校验 (Validator)',      status: 'idle' },
        { id: 'fsm_bb_init',  name: '状态初始化 (FSM/BB Init)', status: 'idle' },
        { id: 'bt_loaded',    name: '行为树加载 (BT Loaded)',    status: 'idle' },
    ];

    // 回溯分析进度 (Feedback LangGraph)
    protected feedbackSteps: Array<{
        id: string;
        name: string;
        status: 'idle' | 'active' | 'done' | 'error';
        durationMs?: number;
        startedAt?: number;
        message?: string;
    }> = [
        { id: 'metrics_aggregator',   name: '指标聚合 (Metrics)',       status: 'idle' },
        { id: 'bottleneck_analyzer',  name: '瓶颈分析 (Bottleneck)',    status: 'idle' },
        { id: 'proficiency_proposer', name: '能力评估 (Proficiency)',   status: 'idle' },
        { id: 'human_confirm',        name: '人工确认 (Confirmation)',  status: 'idle' },
    ];
    protected feedbackProgressExpanded: boolean = true;

    // Allocator 分配结果
    protected allocationTrace: Array<{
        subtask_id: string;
        candidates: string[];
        scores: Array<{ entity_id: string; total: number; breakdown: Record<string, number> }>;
        assigned: string[];
    }> = [];
    protected allocationExpanded: boolean = false;

    // Build 状态
    protected buildState: 'idle' | 'building' | 'done' | 'error' = 'idle';
    protected buildProgress: number = 0;
    protected buildProgressMessage: string = '';
    protected buildResult: { scenario_name?: string; version?: string; output_dir?: string; error?: string } | null = null;
    protected generationIteration: number = 0;
    protected generationMaxIterations: number = 3;
    protected generationProgressExpanded: boolean = false;

    // 规划阶段时间统计
    protected planningStartedAt?: number;
    protected planningTotalMs?: number;

    // 路径规划待确认
    protected pendingPathPlan: {
        entityId: string;
        displayName: string;
        waypoints: { x: number; y: number; z: number }[];
        taskContextId?: string;
    } | undefined;

    @inject(PlanService) @optional()
    protected readonly planService: PlanService | undefined;

    @inject(OutputChannelManager) @optional()
    protected readonly outputChannelManager: OutputChannelManager | undefined;

    @inject(NodePanelService) @optional()
    protected readonly nodePanelService: NodePanelService | undefined;

    @inject(WidgetManager) @optional()
    protected readonly widgetManager: WidgetManager | undefined;

    @inject(ApplicationShell) @optional()
    protected readonly shell: ApplicationShell | undefined;

    protected readonly taskMonitorDisposables = new DisposableCollection();

    @postConstruct()
    protected init(): void {
        this.id = TaskPanelWidget.ID;
        this.title.label = TaskPanelWidget.LABEL;
        this.title.caption = TaskPanelWidget.LABEL;
        this.title.closable = true;
        this.title.iconClass = 'codicon codicon-tasklist';

        this.messages.push({
            id: 'welcome',
            role: 'system',
            content: 'Zho Agent 已就绪。输入自然语言指令，Agent 将自动推理、选择工作流并执行。',
            timestamp: Date.now()
        });

        this.tasks = [];

        if (this.planService) {
            this.planService.setClient(this);
        }

        this.initOutputChannel();
        this.subscribeTaskMonitorEvents();
        this.subscribeWorkflowCatalog();
        this.connectAgentWebSocket();
        this.update();
    }

    // ===== PlanServiceClient 回调 =====

    onStateChanged(state: string, message: string, _planId?: string): void {
        this.orchestratorState = state;
        this.addSystemMessage(`[${state}] ${message}`);
        const ts = new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
        this.logToOutput(`[${ts}] 🔄 [${state}] ${message}`);
    }

    onPlanProposed(plan: ProposedPlan, _goal: MissionGoal): void {
        this.pendingPlan = plan;
        this.pendingGoal = _goal;
        this.viewMode = 'plan-review';
        this.addSystemMessage(`📋 计划已生成（${plan.steps.length} 步），请审批。`);
    }

    onExecutionProgress(planId: string, stepSeq: number, totalSteps: number, message: string): void {
        const taskId = `plan-exec-${planId}`;
        const existing = this.tasks.find(t => t.id === taskId);
        if (existing) {
            existing.progress = Math.round((stepSeq / totalSteps) * 100);
            existing.name = message;
        }
        this.update();
    }

    onExecutionCompleted(planId: string, success: boolean, message: string): void {
        const taskId = `plan-exec-${planId}`;
        const existing = this.tasks.find(t => t.id === taskId);
        if (existing) {
            existing.status = success ? 'completed' : 'failed';
            existing.completedAt = Date.now();
            existing.progress = success ? 100 : undefined;
        }
        this.addSystemMessage(success ? `✅ ${message}` : `❌ ${message}`);
    }

    // ===== UI 交互 =====

    dispose(): void {
        this.taskMonitorDisposables.dispose();
        if (this.patrolPollingTimer) {
            clearInterval(this.patrolPollingTimer);
        }
        if (this.wsClient) {
            this.wsClient.close();
        }
        super.dispose();
    }

    protected onActivateRequest(msg: Message): void {
        super.onActivateRequest(msg);
        this.node.focus();
    }

    protected handleInputChange = (e: React.ChangeEvent<HTMLInputElement>): void => {
        this.inputValue = e.target.value;
        this.update();
    };

    protected handleKeyPress = (e: React.KeyboardEvent<HTMLInputElement>): void => {
        if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            this.handleSend();
        }
    };

    protected handleConfirmPath = (): void => {
        if (!this.pendingPathPlan || !this.nodePanelService) return;
        const plan = this.pendingPathPlan;
        this.addSystemMessage(`[执行] 路径下发: ${plan.displayName}，${plan.waypoints.length} 个路径点`);
        this.logToOutput(`[任务面板] 确认下发路径: ${plan.entityId}, ${plan.waypoints.length} 个点`);
        this.nodePanelService.confirmPendingPathPlan();
        this.pendingPathPlan = undefined;
        this.update();
    };

    protected handleDismissPath = (): void => {
        if (!this.nodePanelService) return;
        this.addSystemMessage('[路径规划] 已取消路径规划');
        this.nodePanelService.dismissPendingPathPlan();
        this.pendingPathPlan = undefined;
        this.update();
    };

    protected handleSend = async (): Promise<void> => {
        if (!this.inputValue.trim() || this.isProcessing) {
            return;
        }

        const input = this.inputValue.trim();

        this.messages.push({
            id: `msg-${Date.now()}`,
            role: 'user',
            content: input,
            timestamp: Date.now()
        });
        this.inputValue = '';
        this.isProcessing = true;
        this.update();

        if (this.nodePanelService) {
            await this.handleGanttPlanRequest(input);
        } else if (this.wsClient && this.wsClient.readyState === WebSocket.OPEN) {
            await this.handleAgentInput(input);
        } else if (this.planService) {
            await this.handlePlanModeInput(input);
        } else {
            this.handleLocalInput(input);
        }
    };

    // ===== 行为树规划（人机任务分配） =====

    protected isBTPlanIntent(input: string): boolean {
        const lower = input.toLowerCase();
        const btKeywords = [
            '巡逻', '任务分配', '行为树', '人机协同', '人机分配',
            '分配任务', '巡逻方案', '任务规划', '编排任务',
            'BT', '甘特图',
            'patrol', 'behavior tree', 'task allocation', 'mission plan',
        ];
        return btKeywords.some(kw => lower.includes(kw));
    }

    protected async handleGanttPlanRequest(input: string): Promise<void> {
        if (!this.nodePanelService) {
            this.addAssistantMessage('无法生成行为树方案：NodePanelService 未连接');
            this.isProcessing = false;
            this.update();
            return;
        }

        this.ganttObjective = input;
        this.ganttPlanningState = 'context_loading';
        this.ganttContextResult = null;
        this.ganttContextOverrides = null;
        this.agentState = 'thinking';

        if (this.nodePanelService.signalMissionStarted) {
            this.nodePanelService.signalMissionStarted(input);
        }

        this.addAssistantMessage(
            `正在收集规划上下文...\n\n` +
            `目标: 「${input}」`
        );
        this.logToOutput(`[行为树] 收集上下文: "${input}"`);
        this.update();

        this.updateMetaStep('start_0', 'done');
        this.updateMetaStep('llm_select', 'active');

        this.nodePanelService.previewBTContext(input);
    }

    protected handleConfirmGanttPlan = (): void => {
        if (!this.nodePanelService || !this.ganttObjective) return;

        this.ganttPlanningState = 'generating';
        this.agentState = 'executing';
        this.addAssistantMessage(
            `正在调用 AI 生成行为树方案...\n\n` +
            `目标: 「${this.ganttObjective}」\n` +
            `方案将在右侧「任务」Tab 中以行为树展示。`
        );
        this.logToOutput(`[行为树] 确认生成: "${this.ganttObjective}"`);
        this.update();

        this.updateMetaStep('llm_select', 'done');
        this.updateMetaStep('execute', 'active');

        this.nodePanelService.confirmBTPlan(this.ganttObjective, this.ganttContextOverrides);
    };

    protected handleLoadLastBT = (): void => {
        if (!this.nodePanelService) {
            this.addAssistantMessage('无法加载：NodePanelService 未连接');
            return;
        }
        this.addAssistantMessage('正在加载上次生成的行为树方案...');
        this.isProcessing = true;
        this.agentState = 'thinking';
        this.update();
        this.nodePanelService.loadLastBT();
    };

    protected handleCancelGanttPlan = (): void => {
        this.ganttPlanningState = 'idle';
        this.ganttContextResult = null;
        this.ganttObjective = '';
        this.ganttContextOverrides = null;
        this.agentState = 'idle';
        this.isProcessing = false;
        this.addSystemMessage('[行为树] 已取消规划');
        this.resetMetaSteps();
        this.update();
    };

    // 机器/人员内联编辑
    protected handleStartEditEntity = (id: string, type: 'machine' | 'human'): void => {
        const list = type === 'machine'
            ? (this.ganttContextResult?.context?.executors?.machines ?? [])
            : (this.ganttContextResult?.context?.executors?.humans ?? []);
        const entity = list.find((e: any) => e.entityId === id || e.entity_id === id);
        if (!entity) return;
        this.editingEntityId = id;
        this.editingEntityType = type;
        this.editingEntityData = JSON.parse(JSON.stringify(entity)); // deep copy
        this.update();
    };

    protected handleSaveEditEntity = (): void => {
        if (!this.editingEntityId || !this.editingEntityType || !this.editingEntityData) return;
        const ctx = this.ganttContextResult?.context;
        if (!ctx) return;
        const list: any[] = this.editingEntityType === 'machine'
            ? ctx.executors.machines
            : ctx.executors.humans;
        const idx = list.findIndex(
            (e: any) => (e.entityId ?? e.entity_id) === this.editingEntityId
        );
        if (idx !== -1) {
            list[idx] = this.editingEntityData;
        }
        // 同步到 overrides
        this.ganttContextOverrides = {
            ...this.ganttContextOverrides,
            executors: {
                machines: ctx.executors.machines,
                humans: ctx.executors.humans,
            },
        };
        this.editingEntityId = null;
        this.editingEntityType = null;
        this.editingEntityData = null;
        this.update();
    };

    protected handleCancelEditEntity = (): void => {
        this.editingEntityId = null;
        this.editingEntityType = null;
        this.editingEntityData = null;
        this.update();
    };

    protected patrolPollingTimer?: ReturnType<typeof setInterval>;

    protected handleStartPatrolPicking = (): void => {
        if (!this.nodePanelService) return;
        this.nodePanelService.startPatrolPointPicking();
        this.addSystemMessage('[行为树] 请在地图中点击选择巡逻点，完成后点击「确认」');

        if (this.patrolPollingTimer) clearInterval(this.patrolPollingTimer);
        this.patrolPollingTimer = setInterval(() => {
            if (!this.nodePanelService) return;
            const points = this.nodePanelService.lastSelectedPatrolPoints;
            if (points && points.length > 0 && this.ganttPlanningState === 'context_preview') {
                this.applyPatrolPoints(points);
                clearInterval(this.patrolPollingTimer!);
                this.patrolPollingTimer = undefined;
            }
        }, 500);
    };

    protected applyPatrolPoints(points: { x: number; y: number; z: number }[]): void {
        const patrolPoints = points.map((p, i) => ({
            id: `patrol_${i}`,
            name: `巡逻点-${i + 1}`,
            position: { x: p.x, y: p.y, z: p.z },
        }));
        this.ganttContextOverrides = {
            ...this.ganttContextOverrides,
            patrolPoints,
        };
        if (this.ganttContextResult) {
            if (this.ganttContextResult.context?.scene) {
                this.ganttContextResult.context.scene.patrolPoints = patrolPoints;
            }
            this.ganttContextResult = {
                ...this.ganttContextResult,
                warnings: (this.ganttContextResult.warnings || []).filter(
                    (w: string) => !w.includes('巡逻点') && !w.includes('patrol')
                ),
            };
        }
        console.log(`[TaskPanel] applyPatrolPoints: ${points.length} points applied via polling`);
        this.addSystemMessage(`[行为树] 已选择 ${points.length} 个巡逻点，上下文已更新`);
        this.update();
    }

    // ===== 行为树人工门控决策 =====

    protected handleGanttApproveTask = (): void => {
        if (!this.ganttHumanAction || !this.nodePanelService) return;
        const action = this.ganttHumanAction;
        const treeId = action.treeId || action.planId || '';
        const nodeId = action.nodeId || action.taskId || '';
        this.nodePanelService.sendBTHumanDecision(treeId, nodeId, 'APPROVE');
        this.addSystemMessage(`[人机协同] 已批准: ${action.taskName || action.gateDescription || nodeId}`);
        this.logToOutput(`[行为树] 人工门控批准: ${nodeId}`);
        this.ganttHumanAction = null;
        this.update();
    };

    protected handleGanttRejectTask = (): void => {
        if (!this.ganttHumanAction || !this.nodePanelService) return;
        const action = this.ganttHumanAction;
        const treeId = action.treeId || action.planId || '';
        const nodeId = action.nodeId || action.taskId || '';
        this.nodePanelService.sendBTHumanDecision(treeId, nodeId, 'REJECT');
        this.addSystemMessage(`[人机协同] 已拒绝: ${action.taskName || action.gateDescription || nodeId}`);
        this.logToOutput(`[行为树] 人工门控拒绝: ${nodeId}`);
        this.ganttHumanAction = null;
        this.update();
    };

    // ===== 参数请求处理 =====

    protected handleParamFormChange = (paramName: string, value: any): void => {
        this.paramFormValues = { ...this.paramFormValues, [paramName]: value };
        this.update();
    };

    /** 单个参数是否应在辅助地图上选路径点（与 HMTA capability input_mode 对齐） */
    protected isMinimapWaypointParam(p: ParamRequestItem): boolean {
        const mode = (p.input_mode || 'text_input').toLowerCase();
        if (mode === 'path_draw' || mode === 'region_select' || mode === 'point_pick') return true;
        if (p.name === 'waypoints' || p.name === 'end' || p.name === 'goal' || p.name === 'target' || p.name === 'destination') return true;
        const t = (p.type || '').toLowerCase();
        return (t.includes('array') && t.includes('vec3')) || t === 'vec3';
    }

    /** follow_by_path / patrol 等：waypoints 需在「辅助地图」上选点，不在此面板手输 JSON */
    protected paramRequestNeedsMinimapWaypoints(req: BTParamRequest | null): boolean {
        if (!req?.missing_params?.length) return false;
        return req.missing_params.some(p => this.isMinimapWaypointParam(p));
    }

    protected async revealMinimapForParams(): Promise<void> {
        if (!this.widgetManager || !this.shell) return;
        try {
            const w = await this.widgetManager.getOrCreateWidget(MINIMAP_ID);
            this.shell.revealWidget(w.id);
        } catch (e) {
            console.warn('[TaskPanel] 无法打开辅助地图面板:', e);
        }
    }

    protected handleParamMinimapPickAgain = (): void => {
        if (!this.nodePanelService || !this.pendingParamRequest) return;
        if (!this.paramRequestNeedsMinimapWaypoints(this.pendingParamRequest)) return;
        this.nodePanelService.startPatrolPointPicking();
        void this.revealMinimapForParams();
        this.addSystemMessage('[参数] 请在「辅助地图」上依次点击添加路径点，完成后点击地图工具栏的「确认」。');
        this.update();
    };

    private static readonly SINGLE_POINT_PARAMS = new Set(['end', 'goal', 'target', 'destination', 'start', 'point']);

    protected handleParamSubmit = (): void => {
        if (!this.pendingParamRequest || !this.nodePanelService) return;
        const req = this.pendingParamRequest;
        if (this.paramRequestNeedsMinimapWaypoints(req)) {
            const wps = this.paramFormValues.waypoints;
            if (!Array.isArray(wps) || wps.length === 0) {
                this.addSystemMessage('[参数] 请先在「辅助地图」上选择至少一个路径点，或点击「在地图上选点」。');
                this.update();
                return;
            }
        }

        const finalParams = { ...this.paramFormValues };
        const wps = finalParams.waypoints;
        if (Array.isArray(wps) && wps.length > 0) {
            for (const mp of (req.missing_params || [])) {
                if (TaskPanelWidget.SINGLE_POINT_PARAMS.has(mp.name)) {
                    const pt = wps[0];
                    if (pt && typeof pt === 'object' && 'x' in pt) {
                        finalParams[mp.name] = { x: pt.x, y: pt.y, z: pt.z ?? 0 };
                    }
                }
            }
            const hasArrayParam = (req.missing_params || []).some(
                p => p.name === 'waypoints' || ((p.type || '').toLowerCase().includes('array'))
            );
            if (!hasArrayParam) {
                delete finalParams.waypoints;
            }
        }

        this.nodePanelService.sendBTParamResponse(req.node_id, req.tree_id, finalParams);
        this.addSystemMessage(
            `[参数提交] 已提交参数: ${Object.keys(finalParams).join(', ')}`
        );
        this.logToOutput(`[行为树] 参数提交: node=${req.node_id}, params=${JSON.stringify(finalParams)}`);
        this.pendingParamRequest = null;
        this.paramFormValues = {};
        this.update();
    };

    protected handleParamCancel = (): void => {
        if (this.pendingParamRequest && this.paramRequestNeedsMinimapWaypoints(this.pendingParamRequest)) {
            this.nodePanelService?.cancelPatrolPointPicking();
        }
        this.pendingParamRequest = null;
        this.paramFormValues = {};
        this.update();
    };

    // ===== Plan Mode 处理（通过 RPC） =====

    protected async handlePlanModeInput(input: string): Promise<void> {
        const ts = new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
        this.logToOutput(`\n════════════════════════════════════════`);
        this.logToOutput(`[${ts}] 📨 PlanService Request (RPC)`);
        this.logToOutput(`  input: "${input}"`);
        this.logToOutput(`────────────────────────────────────────`);

        try {
            const result = await this.planService!.processInput(input);

            const ts2 = new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
            this.logToOutput(`[${ts2}] ── PlanService Result ──`);
            this.logToOutput(`  type: ${result.type}`);
            this.logToOutput(`  message: ${result.message}`);
            if (result.agentAction) this.logToOutput(`  agentAction: ${result.agentAction}`);
            if (result.agentReasoning) this.logToOutput(`  agentReasoning: ${result.agentReasoning}`);
            if (result.agentWorkflowId) this.logToOutput(`  agentWorkflowId: ${result.agentWorkflowId}`);
            if (result.goal) this.logToOutput(`  goal: ${JSON.stringify(result.goal)}`);
            this.logToOutput('');

            if (result.type === 'IMMEDIATE') {
                const action = result.agentAction || result.goal?.action || '完成';
                const reasoning = result.agentReasoning ? `\n\n🧠 ${result.agentReasoning}` : '';
                this.addAssistantMessage(
                    `✅ **${action}**\n\n${result.message}${reasoning}`
                );
                if (result.goal) {
                    this.addTask({
                        id: `task-${Date.now()}`,
                        name: result.goal.action,
                        status: 'completed',
                        createdAt: Date.now(),
                        completedAt: Date.now(),
                        targetNode: result.goal.targets[0]?.id
                    });
                }
            } else if (result.type === 'PLANNING') {
                if (result.plan) {
                    this.pendingPlan = result.plan;
                    this.pendingGoal = result.goal || null;
                    this.viewMode = 'plan-review';
                    this.addAssistantMessage(
                        `📋 已识别复杂任务: **${result.goal?.action}**\n\n${result.message}\n\n请在下方审批面板查看并决定。`
                    );
                    this.addTask({
                        id: `plan-exec-${result.plan.id}`,
                        name: `规划: ${result.goal?.action || '未知'}`,
                        status: 'pending',
                        createdAt: Date.now(),
                        targetNode: result.goal?.targets[0]?.id
                    });
                } else {
                    this.addAssistantMessage(`⚠️ ${result.message}`);
                }
            } else {
                this.addAssistantMessage(result.message);
            }
        } catch (error) {
            this.addAssistantMessage(`❌ 服务调用失败: ${error}`);
        }

        this.isProcessing = false;
        this.update();
    }

    // ===== 计划审批操作 =====

    protected handleApprove = async (planId: string): Promise<void> => {
        if (!this.planService) return;
        this.isProcessing = true;
        this.update();

        try {
            const result = await this.planService.submitDecision(planId, 'APPROVE' as DecisionType);
            this.addAssistantMessage(`✅ ${result.message}`);

            const task = this.tasks.find(t => t.id === `plan-exec-${planId}`);
            if (task) {
                task.status = 'running';
                task.startedAt = Date.now();
            }

            this.viewMode = 'chat';
            this.pendingPlan = null;
        } catch (error) {
            this.addAssistantMessage(`❌ 审批失败: ${error}`);
        }

        this.isProcessing = false;
        this.update();
    };

    protected handleModify = async (planId: string, params: Record<string, any>): Promise<void> => {
        if (!this.planService) return;
        this.isProcessing = true;
        this.update();

        try {
            const result = await this.planService.submitDecision(planId, 'MODIFY' as DecisionType, undefined, params);
            this.addAssistantMessage(`🔄 ${result.message}`);
            if (result.plan) {
                this.pendingPlan = result.plan;
            }
        } catch (error) {
            this.addAssistantMessage(`❌ 修改失败: ${error}`);
        }

        this.isProcessing = false;
        this.update();
    };

    protected handleReject = async (planId: string, reason: string): Promise<void> => {
        if (!this.planService) return;
        this.isProcessing = true;
        this.update();

        try {
            const result = await this.planService.submitDecision(planId, 'REJECT' as DecisionType, reason);
            this.addAssistantMessage(`🚫 ${result.message}`);

            const task = this.tasks.find(t => t.id === `plan-exec-${planId}`);
            if (task) {
                task.status = 'cancelled';
            }

            this.viewMode = 'chat';
            this.pendingPlan = null;
        } catch (error) {
            this.addAssistantMessage(`❌ 拒绝失败: ${error}`);
        }

        this.isProcessing = false;
        this.update();
    };

    // ===== Agent 模式 =====

    protected connectAgentWebSocket(): void {
        try {
            this.wsClient = new WebSocket('ws://localhost:8081');
            this.wsClient.onopen = () => {
                console.log('[AgentPanel] WebSocket connected');
                this.update();
            };
            this.wsClient.onmessage = (event) => {
                try {
                    const msg = JSON.parse(event.data);
                    this.handleAgentWsMessage(msg);
                } catch { /* ignore parse errors */ }
            };
            this.wsClient.onclose = () => {
                console.log('[AgentPanel] WebSocket disconnected, reconnecting in 3s...');
                setTimeout(() => this.connectAgentWebSocket(), 3000);
            };
            this.wsClient.onerror = () => {
                /* will trigger onclose */
            };
        } catch {
            console.warn('[AgentPanel] WebSocket connection failed');
        }
    }

    protected initOutputChannel(): void {
        if (this.outputChannelManager) {
            const ch = this.outputChannelManager.getChannel('Agent Core');
            ch.appendLine(`[Agent Core] 初始化完成 — ${new Date().toLocaleString('zh-CN')}`);
            ch.appendLine(`  PlanService: ${this.planService ? '已连接' : '未连接'}`);
            ch.appendLine(`  WebSocket: ws://localhost:8081`);
            ch.appendLine('  在任务面板中输入指令，日志将显示在此处。');
            ch.appendLine('');
        } else {
            console.warn('[TaskPanel] OutputChannelManager 未注入，日志功能不可用');
        }
    }

    /**
     * 订阅 NodePanelService 事件，监控 minimap 意图、路径执行和实体状态
     */
    protected subscribeTaskMonitorEvents(): void {
        if (!this.nodePanelService) {
            console.warn('[TaskPanel] NodePanelService 未注入，任务监控不可用');
            return;
        }

        this.taskMonitorDisposables.push(
            this.nodePanelService.onPathPlanResult(result => {
                if (result.status === 'success' && result.waypoints?.length) {
                    this.addSystemMessage(
                        `[Minimap] 路径规划完成: ${result.waypoints.length} 个路径点 → ${result.entityId || '未知实体'}`
                    );
                    this.logToOutput(`[任务监控] 路径规划结果: entityId=${result.entityId}, waypoints=${result.waypoints.length}`);
                } else if (result.status === 'failed') {
                    this.addSystemMessage(`[Minimap] 路径规划失败: ${result.message || '未知原因'}`);
                }
            })
        );
        this.taskMonitorDisposables.push(
            this.nodePanelService.onExecutePathResult(result => {
                if (result.status === 'success') {
                    this.addSystemMessage(`[执行] 路径已下发: ${result.entityId || '实体'}，${result.waypointCount || '?'} 个点`);
                    this.logToOutput(`[任务监控] 路径执行下发: entityId=${result.entityId}`);
                } else {
                    this.addSystemMessage(`[执行] 路径下发失败: ${result.message || ''}`);
                }
            })
        );
        this.taskMonitorDisposables.push(
            this.nodePanelService.onEntityEvent(event => {
                if (event.eventType === 'path_complete') {
                    this.addSystemMessage(`[完成] ${event.entityId} 已到达目标位置`);
                    this.logToOutput(`[任务监控] 实体到达: ${event.entityId}`);
                }
            })
        );
        this.taskMonitorDisposables.push(
            this.nodePanelService.onTaskContextEvent(event => {
                const tc = event.taskContext;
                const phaseLabels: Record<string, string> = {
                    created: '已创建',
                    planning: '规划中',
                    awaiting_approval: '等待审批',
                    approved: '已批准',
                    executing: '执行中',
                    completed: '已完成',
                    failed: '失败',
                    rejected: '已拒绝',
                };
                const label = phaseLabels[tc.phase] || tc.phase;
                this.logToOutput(`[任务上下文] ${tc.taskName} → ${label} (${event.eventType})`);

                if (event.eventType === 'completed') {
                    const duration = tc.execution?.actualDurationSec;
                    const durationStr = duration ? ` (耗时 ${duration.toFixed(1)}s)` : '';
                    this.addSystemMessage(`[任务] ${tc.taskName} 已完成${durationStr}`);
                }
            })
        );

        this.taskMonitorDisposables.push(
            this.nodePanelService.onPendingPathPlanChanged(plan => {
                this.pendingPathPlan = plan ?? undefined;
                if (plan) {
                    this.addSystemMessage(
                        `[路径规划] ${plan.displayName}: ${plan.waypoints.length} 个路径点，请确认下发`
                    );
                }
                this.update();
            })
        );
        this.taskMonitorDisposables.push(
            (this.nodePanelService as any).onSessionReset((event: any) => {
                this.messages = [{
                    id: 'session-reset',
                    role: 'system',
                    content: `场景会话已重置 (${event.reason})，新会话: ${event.newSession.sessionId.slice(0, 16)}...`,
                    timestamp: Date.now(),
                }];
                this.tasks = [];
                this.agentEvents = [];
                this.agentState = 'idle';
                this.pendingPlan = null;
                this.pendingGoal = null;
                this.viewMode = 'chat';
                this.ganttPlanningState = 'idle';
                this.ganttContextResult = null;
                this.ganttHumanAction = null;
                this.ganttPlanReceived = false;
                this.pendingPathPlan = undefined;
                this.resetMetaSteps();
                console.log(`[TaskPanel] Session reset: ${event.reason}`);
                this.update();
            })
        );

    }

    protected subscribeWorkflowCatalog(): void {
        if (!this.nodePanelService) return;

        this.taskMonitorDisposables.push(
            this.nodePanelService.onWorkflowList(list => {
                this.availableWorkflows = list;
                this.update();
            })
        );
        this.taskMonitorDisposables.push(
            this.nodePanelService.onWorkflowStatus(status => {
                this.handleWorkflowStatusUpdate(status);
            })
        );
        this.taskMonitorDisposables.push(
            this.nodePanelService.onWorkflowInterrupt(event => {
                this.addSystemMessage(
                    `[审批] 工作流 "${event.workflowName || '未命名'}" 需要人工审批，请在右侧「任务编排」面板操作`
                );
                this.logToOutput(`[工作流] 等待审批: ${event.workflowName} (${event.executionId})`);
            })
        );
        this.taskMonitorDisposables.push(
            this.nodePanelService.onWorkflowComplete(event => {
                const success = event.status === 'completed';
                this.addSystemMessage(
                    success
                        ? `[工作流] "${event.workflowName || ''}" 已完成`
                        : `[工作流] "${event.workflowName || ''}" 执行失败`
                );
                this.logToOutput(`[工作流] ${success ? '完成' : '失败'}: ${event.workflowName}`);
            })
        );

        // Zenoh 工作流目录
        if ((this.nodePanelService as any).onWorkflowCatalog) {
            this.taskMonitorDisposables.push(
                (this.nodePanelService as any).onWorkflowCatalog((data: { workflows: any[]; zenohConnected: boolean }) => {
                    this.catalogWorkflows = data.workflows || [];
                    this.zenohConnected = data.zenohConnected;
                    this.update();
                    this.logToOutput(`[Zenoh 目录] ${this.catalogWorkflows.length} 个工作流 (Zenoh: ${this.zenohConnected ? '已连接' : '未连接'})`);
                })
            );
        }
        if ((this.nodePanelService as any).onAgentWorkflowSelected) {
            this.taskMonitorDisposables.push(
                (this.nodePanelService as any).onAgentWorkflowSelected((data: { workflowName: string; reason: string }) => {
                    this.addSystemMessage(
                        `[Agent] 选择工作流: **${data.workflowName}** (${data.reason})`
                    );
                    this.logToOutput(`[Agent] 工作流选择: ${data.workflowName}`);
                    this.updateMetaStep('llm_select', 'done');
                    this.updateMetaStep('execute', 'active');
                })
            );
        }
        if ((this.nodePanelService as any).onAgentExecutionComplete) {
            this.taskMonitorDisposables.push(
                (this.nodePanelService as any).onAgentExecutionComplete((_data: any) => {
                    this.updateMetaStep('execute', 'done');
                    this.updateMetaStep('end_0', 'done');
                    setTimeout(() => this.resetMetaSteps(), 3000);
                })
            );
        }

        // 实体上下线时刷新工作流实体选择器
        if (this.nodePanelService.onNodesChanged) {
            this.taskMonitorDisposables.push(
                this.nodePanelService.onNodesChanged(() => {
                    this.update();
                })
            );
        }

        this.availableWorkflows = this.nodePanelService.getWorkflowCatalog();
        this.nodePanelService.requestWorkflows();

        this.subscribeGanttEvents();
    }

    protected subscribeGanttEvents(): void {
        if (!this.nodePanelService) {
            console.warn('[TaskPanel] subscribeBTEvents: nodePanelService is undefined, skipping');
            return;
        }
        console.log('[TaskPanel] subscribeBTEvents: registering BT event listeners');

        this.taskMonitorDisposables.push(
            this.nodePanelService.onBTContextPreview((data: ContextCheckResult) => {
                console.log(`[TaskPanel] onBTContextPreview: overrides=${JSON.stringify(this.ganttContextOverrides)}, patrolFromBackend=${data.context?.scene?.patrolPoints?.length ?? 0}`);
                if (this.ganttContextOverrides?.patrolPoints && data.context?.scene) {
                    data.context.scene.patrolPoints = this.ganttContextOverrides.patrolPoints;
                    data.warnings = (data.warnings || []).filter(
                        w => !w.includes('巡逻点') && !w.includes('patrol')
                    );
                }
                this.ganttContextResult = data;
                this.ganttPlanningState = 'context_preview';
                this.agentState = 'waiting';

                const ctx = data.context;
                const machineCount = ctx?.executors?.machines?.length ?? 0;
                const humanCount = ctx?.executors?.humans?.length ?? 0;
                const patrolCount = ctx?.scene?.patrolPoints?.length ?? 0;

                let summary = `[行为树] 上下文预检完成:\n`;
                summary += `  执行者: ${machineCount} 台机器, ${humanCount} 名人员\n`;
                summary += `  巡逻点: ${patrolCount} 个\n`;
                if (data.errors.length > 0) {
                    summary += `  错误: ${data.errors.join('; ')}\n`;
                }
                if (data.warnings.length > 0) {
                    summary += `  警告: ${data.warnings.join('; ')}`;
                }
                this.addSystemMessage(summary);
                this.logToOutput(summary);
                this.update();
            })
        );

        this.taskMonitorDisposables.push(
            this.nodePanelService.onPatrolPointsSelected((points: { x: number; y: number; z: number }[]) => {
                console.log(`[TaskPanel] onPatrolPointsSelected: ${points.length} points, state=${this.ganttPlanningState}, hasContext=${!!this.ganttContextResult}`);
                // BT 参数请求：follow_by_path 等 waypoints 由辅助地图选点写入
                if (this.pendingParamRequest && this.paramRequestNeedsMinimapWaypoints(this.pendingParamRequest) && points.length > 0) {
                    this.paramFormValues = { ...this.paramFormValues, waypoints: points };
                    this.addSystemMessage(
                        `[参数] 已在地图上选择 ${points.length} 个路径点，请在本卡片点击「提交参数」。`
                    );
                    this.logToOutput(`[行为树] 参数 waypoints: ${points.length} 点（来自辅助地图）`);
                    this.update();
                    return;
                }
                if (this.ganttPlanningState === 'context_preview') {
                    const patrolPoints = points.map((p, i) => ({
                        id: `patrol_${i}`,
                        name: `巡逻点-${i + 1}`,
                        position: p,
                    }));
                    this.ganttContextOverrides = {
                        ...this.ganttContextOverrides,
                        patrolPoints,
                    };
                    if (this.ganttContextResult) {
                        if (this.ganttContextResult.context?.scene) {
                            this.ganttContextResult.context.scene.patrolPoints = patrolPoints;
                        }
                        this.ganttContextResult = {
                            ...this.ganttContextResult,
                            warnings: (this.ganttContextResult.warnings || []).filter(
                                w => !w.includes('巡逻点') && !w.includes('patrol')
                            ),
                        };
                    }
                    this.addSystemMessage(`[行为树] 已选择 ${points.length} 个巡逻点，上下文已更新`);
                    console.log(`[TaskPanel] patrolPoints updated: ${patrolPoints.length}, calling update()`);
                    this.update();
                }
            })
        );

        this.taskMonitorDisposables.push(
            this.nodePanelService.onBTPlanResult((data: any) => {
                const plan = data.plan || data.tree;
                if (data.success && plan) {
                    if (this.planningStartedAt) {
                        this.planningTotalMs = Date.now() - this.planningStartedAt;
                    }
                    this.ganttPlanReceived = true;
                    this.ganttPlanningState = 'plan_received';
                    const nodeCount = Object.keys(plan.nodes || {}).length;
                    const source = data.fromCache ? '(从缓存加载)' : '';
                    const timingStr = this.planningTotalMs !== undefined
                        ? ` · 规划耗时 ${(this.planningTotalMs / 1000).toFixed(1)}s` : '';
                    this.addSystemMessage(
                        `[行为树] 方案已生成${source}${timingStr}: 「${plan.name || '任务分配方案'}」\n` +
                        `  ${nodeCount} 个节点\n` +
                        `  → 请在右侧「任务」Tab 查看和编辑`
                    );
                    this.logToOutput(`[行为树] 方案${source}: ${plan.name}, ${nodeCount} nodes${timingStr}`);
                } else {
                    this.ganttPlanningState = 'idle';
                    this.addSystemMessage(`[行为树] 方案生成失败: ${data.error || '未知错误'}`);
                }
                this.isProcessing = false;
                this.agentState = 'idle';
                this.resetMetaSteps();
                this.update();
            })
        );

        this.taskMonitorDisposables.push(
            this.nodePanelService.onBTHumanGateReached((data: GanttHumanAction) => {
                this.ganttHumanAction = data;
                this.addSystemMessage(
                    `[人机协同] 节点「${data.taskName}」需要人工决策\n` +
                    `  动作: ${data.action} · 执行者: ${data.executorId}`
                );
                this.logToOutput(`[行为树] 人工门控触发: ${data.taskName} (${data.action})`);
                this.update();
            })
        );

        this.taskMonitorDisposables.push(
            this.nodePanelService.onBTParamRequest((data: BTParamRequest) => {
                this.pendingParamRequest = data;
                this.paramFormValues = {};
                const paramNames = (data.missing_params || []).map(p => p.name).join(', ');
                this.addSystemMessage(
                    `[参数请求] 技能「${data.intent}」(${data.entity_id}) 需要参数输入:\n` +
                    `  ${paramNames}`
                );
                this.logToOutput(`[行为树] 参数请求: ${data.intent} (node=${data.node_id}), missing: ${paramNames}`);
                if (this.paramRequestNeedsMinimapWaypoints(data) && this.nodePanelService) {
                    this.nodePanelService.startPatrolPointPicking();
                    void this.revealMinimapForParams();
                    this.addSystemMessage(
                        `[参数] 路径点请在右侧「辅助地图」中用鼠标依次点击添加，完成后在地图工具栏点击「确认」，再回此处提交。`
                    );
                }
                this.update();
            })
        );

        this.taskMonitorDisposables.push(
            this.nodePanelService.onBTNodeStatusUpdate((data: any) => {
                if (data.status === 'completed') {
                    this.logToOutput(`[行为树] 节点完成: ${data.nodeId}`);
                } else if (data.status === 'failed') {
                    this.logToOutput(`[行为树] 节点失败: ${data.nodeId}`);
                }
            })
        );

        this.taskMonitorDisposables.push(
            this.nodePanelService.onBTApproved((data: any) => {
                this.addSystemMessage(`[行为树] 方案已审批激活: ${data.planId}`);
                this.logToOutput(`[行为树] 方案激活: ${data.planId}`);
            })
        );

        // HMTA LangGraph 多 Agent 生成进度
        this.taskMonitorDisposables.push(
            (this.nodePanelService as any).onGenerationProgress((data: any) => {
                if (!data) return;
                const { node, step: stepField, status, iteration, max_iterations, duration_ms, message } = data;
                const stepId = node || stepField;
                if (iteration !== undefined) this.generationIteration = iteration;
                if (max_iterations !== undefined) this.generationMaxIterations = max_iterations;

                // HMTA Service 超时或整体错误（stepId = 'pipeline'）
                if (status === 'error' && (!stepId || stepId === 'pipeline')) {
                    this.ganttPlanningState = 'idle';
                    this.addSystemMessage(`[HMTA] ${message || 'HMTA Service 无响应，请检查服务是否已启动。'}`);
                    this.logToOutput(`[HMTA 错误] ${message || '服务超时'}`);
                    this.resetGenerationSteps();
                    this.update();
                    return;
                }

                const foundStep = this.generationSteps.find(s => s.id === stepId);
                const foundFeedbackStep = this.feedbackSteps.find(s => s.id === stepId);

                if (foundStep) {
                    foundStep.status = status === 'started' ? 'active'
                        : status === 'completed' ? 'done'
                        : status === 'error' ? 'error'
                        : foundStep.status;
                    if (status === 'started') foundStep.startedAt = Date.now();
                    if (duration_ms !== undefined) foundStep.durationMs = duration_ms;
                    if (message) foundStep.message = message;
                }

                if (foundFeedbackStep) {
                    foundFeedbackStep.status = status === 'started' ? 'active'
                        : status === 'completed' ? 'done'
                        : status === 'error' ? 'error'
                        : foundFeedbackStep.status;
                    if (status === 'started') foundFeedbackStep.startedAt = Date.now();
                    if (duration_ms !== undefined) foundFeedbackStep.durationMs = duration_ms;
                    if (message) foundFeedbackStep.message = message;
                }

                // 只有已知规划步骤才切换状态和打点（过滤 goal_confirmation 等外部步骤）
                if (status === 'started' && foundStep) {
                    this.ganttPlanningState = 'generating';
                    if (!this.planningStartedAt) {
                        this.planningStartedAt = Date.now();
                    }
                }
                this.update();
            })
        );

        this.taskMonitorDisposables.push(
            (this.nodePanelService as any).onAllocationTrace((data: any) => {
                if (Array.isArray(data)) {
                    this.allocationTrace = data;
                    this.update();
                }
            })
        );

        this.taskMonitorDisposables.push(
            (this.nodePanelService as any).onBuildProgress((data: any) => {
                if (data) {
                    this.buildState = 'building';
                    this.buildProgress = data.progress ?? 0;
                    this.buildProgressMessage = data.message ?? '';
                    this.update();
                }
            })
        );

        this.taskMonitorDisposables.push(
            (this.nodePanelService as any).onBuildResult((data: any) => {
                if (data) {
                    this.buildState = data.error ? 'error' : 'done';
                    this.buildResult = data;
                    this.update();
                }
            })
        );

        if ((this.nodePanelService as any).onMissionSummary) {
            this.taskMonitorDisposables.push(
                (this.nodePanelService as any).onMissionSummary((_data: any) => {
                    this.ganttPlanningState = 'idle';
                    this.ganttContextResult = null;
                    this.ganttHumanAction = null;
                    this.ganttPlanReceived = false;
                    this.ganttObjective = '';
                    this.ganttContextOverrides = null;
                    this.pendingParamRequest = null;
                    this.isProcessing = false;
                    this.agentState = 'idle';
                    this.resetGenerationSteps();
                    this.addSystemMessage('[任务] 任务已结束');
                    this.update();
                })
            );
        }

        this.taskMonitorDisposables.push(
            this.nodePanelService.onBTCompleted((_data: any) => {
                this.ganttPlanningState = 'idle';
                this.ganttHumanAction = null;
                this.pendingParamRequest = null;
                this.isProcessing = false;
                this.agentState = 'idle';
                this.update();
            })
        );

        // 反馈管道: proficiency proposals -> human_confirm step becomes active
        if ((this.nodePanelService as any).onProficiencyProposals) {
            this.taskMonitorDisposables.push(
                (this.nodePanelService as any).onProficiencyProposals((data: any) => {
                    if (data?.proposals?.length > 0) {
                        const step = this.feedbackSteps.find(s => s.id === 'human_confirm');
                        if (step) {
                            step.status = 'active';
                            step.startedAt = Date.now();
                            step.message = `${data.proposals.length} 项待确认`;
                        }
                        this.update();
                    }
                })
            );
        }
    }

    protected updateMetaStep(stepId: string, status: 'idle' | 'active' | 'done'): void {
        const step = this.agentMetaSteps.find(s => s.id === stepId);
        if (step) {
            step.status = status;
            this.update();
        }
    }

    protected resetMetaSteps(): void {
        for (const step of this.agentMetaSteps) {
            step.status = 'idle';
        }
        this.resetGenerationSteps();
        this.update();
    }

    protected resetGenerationSteps(): void {
        for (const step of this.generationSteps) {
            step.status = 'idle';
            delete step.durationMs;
            delete step.startedAt;
            delete step.message;
        }
        for (const step of this.feedbackSteps) {
            step.status = 'idle';
            delete step.durationMs;
            delete step.startedAt;
            delete step.message;
        }
        this.generationIteration = 0;
        this.planningStartedAt = undefined;
        this.planningTotalMs = undefined;
    }

    protected handleWorkflowStatusUpdate(status: any): void {
        if (!status) return;

        const wfName = status.workflowName || status.workflowId || '未命名';
        const taskId = `wf-${status.executionId || Date.now()}`;

        switch (status.status) {
            case 'executing':
                if (!this.tasks.find(t => t.id === taskId)) {
                    this.addTask({
                        id: taskId,
                        name: `工作流: ${wfName}`,
                        status: 'running',
                        createdAt: Date.now(),
                        startedAt: Date.now(),
                        targetNode: status.entityId,
                    });
                }
                break;
            case 'completed':
            case 'success': {
                const existing = this.tasks.find(t => t.id === taskId);
                if (existing) {
                    existing.status = 'completed';
                    existing.completedAt = Date.now();
                    existing.progress = 100;
                    this.update();
                }
                break;
            }
            case 'failed': {
                const existing = this.tasks.find(t => t.id === taskId);
                if (existing) {
                    existing.status = 'failed';
                    existing.completedAt = Date.now();
                    this.update();
                }
                break;
            }
        }
    }

    protected handleRunWorkflow = (workflowId: string): void => {
        this.workflowEntitySelectingId = workflowId;
        this.update();
    };

    protected handleEntitySelected = (workflowId: string, entityId: string, entityCategory: string): void => {
        if (!this.nodePanelService) return;

        const wf = this.availableWorkflows.find((w: any) => w.id === workflowId);
        const wfName = wf?.name || workflowId;

        this.nodePanelService.runWorkflow(workflowId, entityId, entityCategory, {});
        this.addSystemMessage(`[工作流] 已触发 "${wfName}" → 实体: ${entityId}`);
        this.logToOutput(`[工作流] 触发工作流: ${wfName} (${workflowId}) → 实体: ${entityId}`);

        this.workflowEntitySelectingId = null;
        this.showWorkflowSelector = false;
        this.update();
    };

    protected handleCancelEntitySelect = (): void => {
        this.workflowEntitySelectingId = null;
        this.update();
    };

    protected logToOutput(line: string): void {
        if (!this.outputChannelManager) return;
        const ch = this.outputChannelManager.getChannel('Agent Core');
        ch.appendLine(line);
    }

    protected logAgentEvent(event: AgentEventItem & { data?: Record<string, unknown> }): void {
        const ts = new Date(event.timestamp).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
        const icon = this.getAgentEventIcon(event.eventType);
        this.logToOutput(`[${ts}] ${icon} [${event.eventType}] ${event.message || ''}`);
        if (event.data) {
            for (const [key, val] of Object.entries(event.data)) {
                const valStr = typeof val === 'object' ? JSON.stringify(val, null, 2) : String(val);
                this.logToOutput(`         ${key}: ${valStr}`);
            }
        }
    }

    protected handleAgentWsMessage(msg: { type: string; data: any }): void {
        if (msg.type === 'agent_event') {
            const event = msg.data as AgentEventItem & { data?: Record<string, unknown> };
            this.agentEvents.push(event);
            this.logAgentEvent(event);

            // 元工作流节点事件：后端发出的 node_started/node_completed 携带 metaWorkflowNode 标记
            const metaNodeId = event.data?.metaWorkflowNode ? event.nodeId : undefined;
            if (metaNodeId) {
                if (event.eventType === 'node_started') {
                    this.updateMetaStep(metaNodeId, 'active');
                } else if (event.eventType === 'node_completed') {
                    this.updateMetaStep(metaNodeId, 'done');
                }
            }

            switch (event.eventType) {
                case 'thinking':
                    this.agentState = 'thinking';
                    this.updateMetaStep('start_0', 'done');
                    this.updateMetaStep('llm_select', 'active');
                    break;
                case 'workflow_selected':
                    this.agentState = 'executing';
                    this.lastSelectionReasoning = (event as any).data?.reasoning as string || '';
                    this.updateMetaStep('llm_select', 'done');
                    this.updateMetaStep('execute', 'active');
                    break;
                case 'workflow_generated':
                    this.agentState = 'executing';
                    this.updateMetaStep('llm_select', 'done');
                    this.updateMetaStep('execute', 'active');
                    break;
                case 'node_started':
                    this.agentState = 'executing';
                    break;
                case 'approval_needed':
                    this.agentState = 'waiting';
                    break;
                case 'completed':
                    this.agentState = 'completed';
                    this.updateMetaStep('execute', 'done');
                    this.updateMetaStep('end_0', 'done');
                    setTimeout(() => { this.agentState = 'idle'; this.resetMetaSteps(); this.lastSelectionReasoning = ''; }, 3000);
                    break;
                case 'failed':
                    this.agentState = 'failed';
                    this.updateMetaStep('execute', 'done');
                    this.updateMetaStep('end_0', 'done');
                    setTimeout(() => { this.agentState = 'idle'; this.resetMetaSteps(); this.lastSelectionReasoning = ''; }, 5000);
                    break;
            }
            this.update();
        } else if (msg.type === 'agent_result') {
            const result = msg.data;
            const ts = new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
            this.logToOutput(`[${ts}] ── Agent Result ──`);
            this.logToOutput(`  type: ${result.type}`);
            if (result.message) this.logToOutput(`  message: ${result.message}`);
            if (result.reasoning) this.logToOutput(`  reasoning: ${result.reasoning}`);
            if (result.workflowId) this.logToOutput(`  workflowId: ${result.workflowId}`);
            if (result.toolCall) this.logToOutput(`  toolCall: ${JSON.stringify(result.toolCall)}`);
            this.logToOutput('');

            if (result.type === 'ask_user') {
                this.addAssistantMessage(result.message || 'Agent 需要更多信息。');
            } else if (result.type === 'error') {
                this.addAssistantMessage(`Agent 错误: ${result.message}`);
            } else if (result.type === 'use_workflow') {
                const reasoning = result.reasoning ? `\n\n推理: ${result.reasoning}` : '';
                this.addAssistantMessage(`${result.message || result.workflowId}${reasoning}`);
            } else if (result.type === 'direct_tool') {
                this.addAssistantMessage(`Agent 已执行: ${result.message}`);
            } else if (result.type === 'generate_workflow') {
                this.addAssistantMessage(`Agent 已生成并执行新工作流: ${result.message}`);
            } else if (result.type === 'gantt_plan' || result.type === 'bt_plan') {
                this.addAssistantMessage(result.message || '已触发行为树方案生成');
                this.agentState = 'executing';
                this.updateMetaStep('llm_select', 'done');
                this.updateMetaStep('execute', 'active');
            } else if (result.type === 'gantt_context_preview' || result.type === 'bt_context_preview') {
                this.addAssistantMessage(result.message || '已收集规划上下文，请在下方确认执行者与参数后点击「确认并生成方案」');
            }
            if (result.type !== 'gantt_plan' && result.type !== 'bt_plan') {
                this.isProcessing = false;
            }
            this.update();
        } else if (msg.type === 'bt_context_preview' || msg.type === 'gantt_context_preview') {
            const data = msg.data as ContextCheckResult;
            if (data) {
                console.log(`[TaskPanel] WS bt_context_preview (fallback): ready=${data.ready}`);
                if (this.ganttContextOverrides?.patrolPoints && data.context?.scene) {
                    data.context.scene.patrolPoints = this.ganttContextOverrides.patrolPoints;
                    data.warnings = (data.warnings || []).filter(
                        (w: string) => !w.includes('巡逻点') && !w.includes('patrol')
                    );
                }
                this.ganttContextResult = data;
                this.ganttPlanningState = 'context_preview';
                this.agentState = 'waiting';
                this.isProcessing = false;
                this.update();
            }
        } else if (msg.type === 'patrol_points_selected') {
            const points: { x: number; y: number; z: number }[] = msg.data?.points || [];
            console.log(`[TaskPanel] WS patrol_points_selected: ${points.length} points, state=${this.ganttPlanningState}`);
            if (this.pendingParamRequest && this.paramRequestNeedsMinimapWaypoints(this.pendingParamRequest) && points.length > 0) {
                this.paramFormValues = { ...this.paramFormValues, waypoints: points };
                this.addSystemMessage(
                    `[参数] 已在地图上选择 ${points.length} 个路径点，请在本卡片点击「提交参数」。`
                );
                this.update();
                return;
            }
            if (this.ganttPlanningState === 'context_preview' && points.length > 0) {
                const patrolPoints = points.map((p: any, i: number) => ({
                    id: `patrol_${i}`,
                    name: `巡逻点-${i + 1}`,
                    position: { x: p.x, y: p.y, z: p.z },
                }));
                this.ganttContextOverrides = {
                    ...this.ganttContextOverrides,
                    patrolPoints,
                };
                if (this.ganttContextResult) {
                    if (this.ganttContextResult.context?.scene) {
                        this.ganttContextResult.context.scene.patrolPoints = patrolPoints;
                    }
                    this.ganttContextResult = {
                        ...this.ganttContextResult,
                        warnings: (this.ganttContextResult.warnings || []).filter(
                            (w: string) => !w.includes('巡逻点') && !w.includes('patrol')
                        ),
                    };
                }
                this.addSystemMessage(`[行为树] 已选择 ${points.length} 个巡逻点，上下文已更新`);
                this.update();
            }
        }
    }

    protected async handleAgentInput(input: string): Promise<void> {
        this.agentEvents = [];
        this.agentState = 'thinking';
        this.update();

        const ts = new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
        this.logToOutput(`\n════════════════════════════════════════`);
        this.logToOutput(`[${ts}] 📨 Agent Request`);
        this.logToOutput(`  source: ui`);
        this.logToOutput(`  input: "${input}"`);
        this.logToOutput(`────────────────────────────────────────`);

        try {
            this.wsClient!.send(JSON.stringify({
                type: 'agent_request',
                data: {
                    source: 'ui',
                    naturalLanguage: input,
                },
            }));
        } catch (err) {
            this.addAssistantMessage(`Agent 请求失败: ${err}`);
            this.isProcessing = false;
            this.agentState = 'idle';
            this.update();
        }
    }

    // ===== 本地模式兜底（无后端时） =====

    protected handleLocalInput(input: string): void {
        setTimeout(() => {
            const response = this.localParse(input);
            this.addAssistantMessage(response.text);
            if (response.task) {
                this.addTask(response.task);
            }
            this.isProcessing = false;
            this.update();
        }, 500);
    }

    protected localParse(input: string): { text: string; task?: TaskInfo } {
        const lower = input.toLowerCase();
        const now = Date.now();

        if (lower.includes('起飞') || lower.includes('takeoff')) {
            return {
                text: '✅ [本地] 已识别意图：**起飞**\n\n正在发送起飞命令...',
                task: { id: `task-${now}`, name: '无人机起飞', status: 'running', createdAt: now, startedAt: now, targetNode: 'uav-001' }
            };
        }
        if (lower.includes('降落') || lower.includes('land')) {
            return {
                text: '✅ [本地] 已识别意图：**降落**',
                task: { id: `task-${now}`, name: '无人机降落', status: 'running', createdAt: now, startedAt: now, targetNode: 'uav-001' }
            };
        }
        if (lower.includes('帮助') || lower.includes('help')) {
            return {
                text: '🤖 **Zho AI 助手 (本地模式)**\n\nPlan Mode 后端未连接，当前使用本地关键词匹配。\n\n可用指令：起飞、降落、编译、测试、帮助'
            };
        }
        return {
            text: `收到：「${input}」\n\n（本地模式，输入"帮助"查看可用指令）`
        };
    }

    // ===== 辅助方法 =====

    protected addSystemMessage(content: string): void {
        this.messages.push({
            id: `sys-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            role: 'system',
            content,
            timestamp: Date.now()
        });
        this.update();
    }

    protected addAssistantMessage(content: string): void {
        this.messages.push({
            id: `msg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            role: 'assistant',
            content,
            timestamp: Date.now()
        });
        this.update();
    }

    protected addTask(task: TaskInfo): void {
        this.tasks.unshift(task);
        this.update();
    }

    // ===== 渲染 =====

    protected renderViewModeToggle(): React.ReactNode {
        if (!this.pendingPlan) return null;

        return (
            <div className="view-mode-toggle">
                <button
                    className={this.viewMode === 'chat' ? 'active' : ''}
                    onClick={() => { this.viewMode = 'chat'; this.update(); }}
                >
                    对话
                </button>
                <button
                    className={this.viewMode === 'plan-review' ? 'active' : ''}
                    onClick={() => { this.viewMode = 'plan-review'; this.update(); }}
                >
                    计划审批
                    {this.pendingPlan && <span className="badge">1</span>}
                </button>
            </div>
        );
    }

    protected renderStateBar(): React.ReactNode {
        if (this.ganttPlanningState !== 'idle' && this.ganttPlanningState !== 'plan_received') {
            const ganttLabels: Record<string, string> = {
                context_loading: '收集规划上下文...',
                context_preview: '请确认规划上下文',
                generating: 'AI 生成方案中...',
            };
            const isActive = this.ganttPlanningState === 'context_loading' || this.ganttPlanningState === 'generating';
            return (
                <div className={`state-bar ${isActive ? 'active' : ''} gantt-state-${this.ganttPlanningState}`}>
                    {isActive && <span className="state-spinner" />}
                    {ganttLabels[this.ganttPlanningState] || ''}
                </div>
            );
        }

        if (this.agentState !== 'idle') {
            const agentLabels: Record<AgentState, string> = {
                idle: '',
                thinking: 'Agent 推理中...',
                executing: 'Agent 执行中...',
                waiting: '等待人工审批',
                completed: '任务完成',
                failed: '任务失败',
            };
            const isActive = this.agentState === 'thinking' || this.agentState === 'executing';
            return (
                <div className={`state-bar ${isActive ? 'active' : ''} agent-state-${this.agentState}`}>
                    {isActive && <span className="state-spinner" />}
                    {agentLabels[this.agentState]}
                </div>
            );
        }

        if (this.orchestratorState === 'IDLE') return null;

        const stateLabels: Record<string, string> = {
            'PARSING_INTENT': '解析意图...',
            'GATHERING_CONTEXT': '获取上下文...',
            'PLANNING': '生成计划...',
            'AWAITING_APPROVAL': '等待审批',
            'EXECUTING': '执行中...',
            'REPLANNING': '重新规划...',
            'COMPLETED': '完成',
            'FAILED': '失败',
        };

        const isActive = ['PARSING_INTENT', 'GATHERING_CONTEXT', 'PLANNING', 'EXECUTING', 'REPLANNING'].includes(this.orchestratorState);

        return (
            <div className={`state-bar ${isActive ? 'active' : ''}`}>
                {isActive && <span className="state-spinner" />}
                {stateLabels[this.orchestratorState] || this.orchestratorState}
            </div>
        );
    }

    protected renderAgentReasoning(): React.ReactNode {
        if (this.agentEvents.length === 0) return null;

        return (
            <div className="agent-reasoning">
                <div
                    className="agent-reasoning-toggle"
                    onClick={() => { this.agentReasoningExpanded = !this.agentReasoningExpanded; this.update(); }}
                >
                    <span className={`codicon codicon-chevron-${this.agentReasoningExpanded ? 'down' : 'right'}`} />
                    <span>Agent 推理过程 ({this.agentEvents.length} 步)</span>
                </div>
                {this.agentReasoningExpanded && (
                    <div className="agent-reasoning-steps">
                        {this.agentEvents.map((event, i) => (
                            <div key={event.id || i} className={`agent-step agent-step-${event.eventType}`}>
                                <span className="agent-step-icon">{this.getAgentEventIcon(event.eventType)}</span>
                                <span className="agent-step-text">{event.message}</span>
                            </div>
                        ))}
                    </div>
                )}
            </div>
        );
    }

    private getAgentEventIcon(eventType: string): string {
        switch (eventType) {
            case 'thinking': return '\u{1F914}';
            case 'workflow_selected': return '\u{1F4CB}';
            case 'workflow_generated': return '\u{2699}';
            case 'node_started': return '\u{25B6}';
            case 'node_completed': return '\u{2705}';
            case 'approval_needed': return '\u{1F6E1}';
            case 'completed': return '\u{2728}';
            case 'failed': return '\u{274C}';
            default: return '\u{2022}';
        }
    }

    protected renderAgentMetaWorkflow(): React.ReactNode {
        const isActive = this.agentState !== 'idle';
        if (!isActive && this.catalogWorkflows.length === 0) return null;

        return (
            <div className="agent-meta-workflow">
                <div className="agent-meta-header">
                    <span className="codicon codicon-hubot" />
                    <span>Agent 工作流调度</span>
                    {this.zenohConnected && <span className="agent-zenoh-badge">Zenoh</span>}
                    <span className="agent-catalog-count">{this.catalogWorkflows.length} 个工作流</span>
                </div>
                {isActive && (
                    <div className="agent-meta-pipeline">
                        {this.agentMetaSteps.map((step, i) => (
                            <React.Fragment key={step.id}>
                                <div className={`agent-meta-step agent-meta-step-${step.status}`} title={step.name}>
                                    <span className="agent-meta-dot" />
                                    <span className="agent-meta-label">{step.name}</span>
                                </div>
                                {i < this.agentMetaSteps.length - 1 && (
                                    <span className="agent-meta-arrow">→</span>
                                )}
                            </React.Fragment>
                        ))}
                    </div>
                )}
                {this.lastSelectionReasoning && (
                    <div className="agent-selection-reasoning">
                        <span className="codicon codicon-lightbulb" />
                        <span>{this.lastSelectionReasoning}</span>
                    </div>
                )}
            </div>
        );
    }

    protected renderWorkflowSelector(): React.ReactNode {
        const count = this.availableWorkflows.length;
        if (count === 0 && !this.showWorkflowSelector) return null;

        const onlineNodes = this.nodePanelService?.getOnlineNodes() || [];
        const selectingWf = this.workflowEntitySelectingId;

        return (
            <div className="wf-selector">
                <div
                    className="wf-selector-header"
                    onClick={() => { this.showWorkflowSelector = !this.showWorkflowSelector; this.workflowEntitySelectingId = null; this.update(); }}
                >
                    <span className={`codicon codicon-chevron-${this.showWorkflowSelector ? 'down' : 'right'}`} />
                    <span className="codicon codicon-tasklist" style={{ marginLeft: 4 }} />
                    <span style={{ marginLeft: 4 }}>可用工作流 ({count})</span>
                </div>
                {this.showWorkflowSelector && (
                    <div className="wf-selector-list">
                        {this.availableWorkflows.map((wf: any) => (
                            <div key={wf.id} className="wf-selector-item">
                                <div className="wf-selector-item-info">
                                    <span className="wf-selector-name">{wf.name || wf.id}</span>
                                    {wf.category && <span className="wf-selector-category">{wf.category}</span>}
                                </div>
                                {selectingWf === wf.id ? (
                                    <div className="wf-entity-select">
                                        <select
                                            className="wf-entity-dropdown"
                                            defaultValue=""
                                            onChange={e => {
                                                const node = onlineNodes.find(n => n.nodeId === e.target.value);
                                                if (node) this.handleEntitySelected(wf.id, node.nodeId, node.category || node.nodeType || 'machine');
                                            }}
                                        >
                                            <option value="" disabled>选择实体...</option>
                                            {onlineNodes.filter(n => n.pose).map(n => (
                                                <option key={n.nodeId} value={n.nodeId}>
                                                    {n.displayName || n.nodeId} ({n.category || n.nodeType})
                                                </option>
                                            ))}
                                        </select>
                                        <button className="wf-entity-cancel" onClick={this.handleCancelEntitySelect} title="取消">
                                            <span className="codicon codicon-close" />
                                        </button>
                                    </div>
                                ) : (
                                    <button
                                        className="wf-run-btn"
                                        onClick={() => this.handleRunWorkflow(wf.id)}
                                        disabled={onlineNodes.length === 0}
                                        title={onlineNodes.length === 0 ? '无在线实体' : '执行此工作流'}
                                    >
                                        <span className="codicon codicon-play" /> 执行
                                    </button>
                                )}
                            </div>
                        ))}
                        {count === 0 && (
                            <div className="wf-selector-empty">暂无注册的工作流，在右侧面板设计并注册</div>
                        )}
                    </div>
                )}
            </div>
        );
    }

    protected renderMessages(): React.ReactNode {
        return (
            <div className="chat-messages">
                {this.messages.map(msg => (
                    <div key={msg.id} className={`chat-message ${msg.role}`}>
                        <div className="chat-message-content">{msg.content}</div>
                        {msg.role !== 'system' && (
                            <div className="chat-message-time">{formatTime(msg.timestamp)}</div>
                        )}
                    </div>
                ))}
            </div>
        );
    }

    protected renderTaskList(): React.ReactNode {
        const runningCount = this.tasks.filter(t => t.status === 'running').length;

        return (
            <div className="task-list-section">
                <h4>
                    任务队列
                    <span className="task-count">
                        {runningCount > 0 ? `${runningCount} 个执行中` : `${this.tasks.length} 个任务`}
                    </span>
                </h4>
                <div className="task-list">
                    {this.tasks.length === 0 ? (
                        <div className="task-list-empty">暂无任务</div>
                    ) : (
                        this.tasks.map(task => (
                            <div key={task.id} className="task-item">
                                <span className={`task-status-icon ${task.status}`}>
                                    {getStatusIcon(task.status)}
                                </span>
                                <span className="task-name" title={task.name}>{task.name}</span>
                                {task.progress !== undefined && task.status === 'running' && (
                                    <span className="task-progress">{task.progress}%</span>
                                )}
                            </div>
                        ))
                    )}
                </div>
            </div>
        );
    }

    protected renderPendingPathBanner(): React.ReactNode {
        const plan = this.pendingPathPlan;
        if (!plan) return null;

        const start = plan.waypoints[0];
        const end = plan.waypoints[plan.waypoints.length - 1];
        const coordStr = start && end
            ? ` (${start.x.toFixed(0)},${start.y.toFixed(0)}) → (${end.x.toFixed(0)},${end.y.toFixed(0)})`
            : '';

        return (
            <div className="agent-pending-path">
                <div className="agent-pending-path-info">
                    <span className="codicon codicon-compass" />
                    <span>{plan.displayName}: {plan.waypoints.length} 个路径点{coordStr}</span>
                </div>
                <div className="agent-pending-path-actions">
                    <button className="agent-path-confirm" onClick={this.handleConfirmPath} title="确认下发路径">
                        <span className="codicon codicon-check" /> 确认下发
                    </button>
                    <button className="agent-path-dismiss" onClick={this.handleDismissPath} title="取消路径规划">
                        <span className="codicon codicon-close" /> 取消
                    </button>
                </div>
            </div>
        );
    }

    protected renderPlanReview(): React.ReactNode {
        return (
            <PlanReviewPanel
                plan={this.pendingPlan}
                onApprove={this.handleApprove}
                onModify={this.handleModify}
                onReject={this.handleReject}
            />
        );
    }

    protected renderPlanningContextPreview(): React.ReactNode {
        if (this.ganttPlanningState === 'context_loading') {
            return (
                <div className="gantt-context-panel">
                    <div className="gantt-context-header">
                        <span className="codicon codicon-loading codicon-modifier-spin" />
                        <span>正在收集规划上下文...</span>
                    </div>
                </div>
            );
        }

        if (this.ganttPlanningState === 'generating') {
            const steps = this.generationSteps;
            const iter = this.generationIteration;
            const maxIter = this.generationMaxIterations;
            const expanded = this.generationProgressExpanded;
            const anyActive = steps.some(s => s.status === 'active');

            return (
                <div className="gantt-context-panel" style={{ background: '#ffffff', border: '1px solid #d0d7de', borderRadius: 6 }}>
                    <div
                        className="gantt-context-header"
                        style={{ cursor: 'pointer', background: 'rgba(33, 150, 243, 0.08)', borderBottom: '1px solid #e0e0e0', color: '#24292f' }}
                        onClick={() => { this.generationProgressExpanded = !this.generationProgressExpanded; this.update(); }}
                    >
                        <span className={`codicon ${anyActive ? 'codicon-loading codicon-modifier-spin' : 'codicon-symbol-event'}`} style={{ color: '#1565c0' }} />
                        <span style={{ flex: 1, color: '#24292f' }}>方案生成进度</span>
                        {iter > 0 && (
                            <span style={{ fontSize: 11, color: '#57606a', marginRight: 6 }}>迭代 {iter}/{maxIter}</span>
                        )}
                        <span className={`codicon codicon-chevron-${expanded ? 'up' : 'down'}`} style={{ color: '#57606a' }} />
                    </div>
                    {expanded && (
                        <div style={{ padding: '6px 12px 8px', background: '#f6f8fa', borderRadius: '0 0 6px 6px' }}>
                            {steps.map(step => {
                                const icon = step.status === 'done' ? '✓'
                                    : step.status === 'active' ? '●'
                                    : step.status === 'error' ? '✗'
                                    : '○';
                                const color = step.status === 'done' ? '#1a7f37'
                                    : step.status === 'active' ? '#0969da'
                                    : step.status === 'error' ? '#cf222e'
                                    : '#8c959f';
                                const suffix = step.status === 'active' ? ' 进行中...'
                                    : step.durationMs !== undefined ? ` ${(step.durationMs / 1000).toFixed(1)}s`
                                    : '';
                                return (
                                    <div key={step.id} style={{ marginBottom: 4 }}>
                                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12 }}>
                                            <span style={{ color, width: 12, textAlign: 'center', flexShrink: 0 }}>{icon}</span>
                                            <span style={{ color: step.status === 'idle' ? '#8c959f' : '#24292f', flex: 1 }}>{step.name}</span>
                                            <span style={{ color: '#57606a', fontSize: 11 }}>{suffix}</span>
                                        </div>
                                        {step.message && step.status !== 'idle' && (
                                            <div style={{ marginLeft: 20, fontSize: 11, color: '#57606a', lineHeight: '16px' }}>
                                                {step.message}
                                            </div>
                                        )}
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </div>
            );
        }

        if (this.ganttPlanningState === 'plan_received') {
            const steps = this.generationSteps.filter(s => s.status === 'done' || s.status === 'error');
            const fmtMs = (ms: number) =>
                ms >= 60000 ? `${(ms / 60000).toFixed(1)}m` : ms >= 1000 ? `${(ms / 1000).toFixed(1)}s` : `${ms}ms`;

            return (
                <div className="gantt-context-panel" style={{ background: 'var(--theia-editor-background, #1e1e1e)', border: '1px solid #2ea043', borderRadius: 6 } as any}>
                    <div className="gantt-context-header" style={{ background: 'rgba(46,160,67,0.1)', borderBottom: '1px solid #2ea043', color: 'var(--theia-foreground)' } as any}>
                        <span className="codicon codicon-check" style={{ color: '#2ea043' } as any} />
                        <span style={{ flex: 1 } as any}>方案已生成</span>
                        {this.planningTotalMs !== undefined && (
                            <span style={{ fontSize: 11, color: '#57a757', fontWeight: 600 } as any}>
                                规划总耗时 {fmtMs(this.planningTotalMs)}
                            </span>
                        )}
                    </div>
                    {steps.length > 0 && (
                        <div style={{ padding: '6px 12px 8px' } as any}>
                            {steps.map(step => (
                                <div key={step.id} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 11, marginBottom: 3 } as any}>
                                    <span style={{ color: step.status === 'done' ? '#2ea043' : '#cf222e', width: 12, textAlign: 'center', flexShrink: 0 } as any}>
                                        {step.status === 'done' ? '✓' : '✗'}
                                    </span>
                                    <span style={{ flex: 1, color: 'var(--theia-foreground)' } as any}>{step.name}</span>
                                    {step.durationMs !== undefined && (
                                        <span style={{ color: '#888', fontSize: 10 } as any}>{fmtMs(step.durationMs)}</span>
                                    )}
                                </div>
                            ))}
                        </div>
                    )}
                </div>
            );
        }

        if (this.ganttPlanningState !== 'context_preview' || !this.ganttContextResult) {
            return null;
        }

        const { context, warnings: rawWarnings, errors, ready } = this.ganttContextResult;
        const machines = context?.executors?.machines ?? [];
        const humans = context?.executors?.humans ?? [];
        const scene = context?.scene;

        const patrolCount = scene?.patrolPoints?.length ?? 0;
        const warnings = rawWarnings.filter(w => {
            if (patrolCount > 0 && (w.includes('巡逻点') || w.includes('patrol'))) {
                return false;
            }
            return true;
        });

        const collapsed = this.ganttContextCollapsed;
        const toggleCollapse = () => { this.ganttContextCollapsed = !this.ganttContextCollapsed; this.update(); };
        const zoneCount = scene?.zones?.length ?? 0;
        const summaryText = `${machines.length} 机器 · ${humans.length} 人员 · ${zoneCount} 区域 · ${scene?.obstacles?.length ?? 0} 障碍物`;

        // proto MachineType 枚举映射
        const MACHINE_TYPE_OPTIONS = [
            { value: 'MT_ROBOT', label: '地面机器人 (UGV)' },
            { value: 'MT_UAV', label: '无人机 (UAV)' },
            { value: 'MT_VEHICLE', label: '无人车辆' },
            { value: 'MT_MECH', label: '仿生机甲' },
            { value: 'MT_OTHER', label: '其他' },
        ];
        // proto EntityCapabilityDef.type 枚举
        const CAP_TYPE_OPTIONS = ['sensor', 'actuator', 'locomotion', 'compute'];
        // proto HumanRole 枚举映射
        const HUMAN_ROLE_OPTIONS = [
            { value: 'ROLE_OPERATOR', label: '操作员' },
            { value: 'ROLE_COMMANDER', label: '指挥员' },
            { value: 'ROLE_OBSERVER', label: '观察员' },
            { value: 'ROLE_NPC', label: 'NPC' },
        ];
        // proto SkillLevel 枚举映射
        const SKILL_LEVEL_OPTIONS = [
            { value: 'SKILL_NOVICE', label: '新手' },
            { value: 'SKILL_INTERMEDIATE', label: '中级' },
            { value: 'SKILL_EXPERT', label: '专家' },
        ];

        const editId = this.editingEntityId;
        const editType = this.editingEntityType;
        const editData = this.editingEntityData;

        const renderMachineRow = (m: any) => {
            const id = m.entityId ?? m.entity_id;
            const isEditing = editId === id && editType === 'machine';
            if (isEditing && editData) {
                const caps: any[] = editData.capabilities ?? [];
                return (
                    <div key={id} className="ctx-entity-edit-card">
                        {/* 基本信息行 */}
                        <div className="ctx-entity-edit-row">
                            <span className="ctx-edit-label">名称</span>
                            <span className="ctx-edit-id">{editData.displayName || id}</span>
                            <span className="ctx-edit-label" style={{ marginLeft: 12 }}>类型</span>
                            <select
                                className="ctx-edit-select"
                                value={editData.machineType ?? editData.machine_type ?? 'MT_ROBOT'}
                                onChange={e => { editData.machineType = e.target.value; this.update(); }}
                            >
                                {MACHINE_TYPE_OPTIONS.map(o => (
                                    <option key={o.value} value={o.value}>{o.label}</option>
                                ))}
                            </select>
                        </div>
                        {/* 物理约束 */}
                        <div className="ctx-entity-edit-row" style={{ flexWrap: 'wrap', gap: 8 }}>
                            <span className="ctx-edit-label">最大速度</span>
                            <input className="ctx-edit-input-sm" type="number" min={0} step={0.1}
                                placeholder="m/s"
                                value={editData.constraints?.maxSpeed ?? editData.constraints?.max_speed ?? ''}
                                onChange={e => {
                                    if (!editData.constraints) editData.constraints = {};
                                    editData.constraints.maxSpeed = parseFloat(e.target.value) || 0;
                                    this.update();
                                }}
                            />
                            <span className="ctx-edit-unit">m/s</span>
                            <span className="ctx-edit-label">最大载荷</span>
                            <input className="ctx-edit-input-sm" type="number" min={0} step={0.1}
                                placeholder="kg"
                                value={editData.constraints?.maxPayload ?? editData.constraints?.max_payload ?? ''}
                                onChange={e => {
                                    if (!editData.constraints) editData.constraints = {};
                                    editData.constraints.maxPayload = parseFloat(e.target.value) || 0;
                                    this.update();
                                }}
                            />
                            <span className="ctx-edit-unit">kg</span>
                            <span className="ctx-edit-label">最大航程</span>
                            <input className="ctx-edit-input-sm" type="number" min={0}
                                placeholder="m"
                                value={editData.constraints?.maxRange ?? editData.constraints?.max_range ?? ''}
                                onChange={e => {
                                    if (!editData.constraints) editData.constraints = {};
                                    editData.constraints.maxRange = parseFloat(e.target.value) || 0;
                                    this.update();
                                }}
                            />
                            <span className="ctx-edit-unit">m</span>
                        </div>
                        {/* 能力列表 */}
                        <div className="ctx-edit-section-title">
                            <span>能力列表</span>
                            <button className="ctx-edit-add-btn" onClick={() => {
                                if (!editData.capabilities) editData.capabilities = [];
                                editData.capabilities.push({ id: `cap_${Date.now()}`, type: 'sensor', name: '' });
                                this.update();
                            }}>
                                <span className="codicon codicon-add" /> 添加
                            </button>
                        </div>
                        {caps.length === 0 && (
                            <div className="ctx-edit-empty">暂无能力，点击「添加」</div>
                        )}
                        {caps.map((cap: any, ci: number) => (
                            <div key={ci} className="ctx-cap-row">
                                <select className="ctx-edit-select-sm"
                                    value={cap.type ?? 'sensor'}
                                    onChange={e => { cap.type = e.target.value; this.update(); }}
                                >
                                    {CAP_TYPE_OPTIONS.map(t => <option key={t} value={t}>{t}</option>)}
                                </select>
                                <input className="ctx-edit-input" placeholder="能力名称"
                                    value={cap.name ?? ''}
                                    onChange={e => { cap.name = e.target.value; this.update(); }}
                                />
                                <input className="ctx-edit-input" placeholder="ID (可选)"
                                    value={cap.id ?? ''}
                                    onChange={e => { cap.id = e.target.value; this.update(); }}
                                    style={{ width: 90, color: '#57606a' }}
                                />
                                <button className="ctx-cap-remove" onClick={() => {
                                    editData.capabilities.splice(ci, 1);
                                    this.update();
                                }}>
                                    <span className="codicon codicon-trash" />
                                </button>
                            </div>
                        ))}
                        {/* 保存/取消 */}
                        <div className="ctx-entity-edit-actions">
                            <button className="ctx-save-btn" onClick={this.handleSaveEditEntity}>
                                <span className="codicon codicon-check" /> 保存
                            </button>
                            <button className="ctx-cancel-btn" onClick={this.handleCancelEditEntity}>
                                取消
                            </button>
                        </div>
                    </div>
                );
            }
            // 只读行
            return (
                <div key={id} className="gantt-context-entity ctx-entity-light">
                    <span className="gantt-entity-name ctx-name-dark">{m.displayName || id}</span>
                    <span className="gantt-entity-type ctx-type-light">{m.machineType ?? m.machine_type ?? '—'}</span>
                    <span className="gantt-entity-state ctx-state-light">{m.state ?? ''}</span>
                    {m.capabilities?.length > 0 && (
                        <span className="gantt-entity-caps ctx-caps-light">
                            {m.capabilities.map((c: any) => c.name || c.id).join(', ')}
                        </span>
                    )}
                    <button className="ctx-inline-edit-btn" onClick={() => this.handleStartEditEntity(id, 'machine')}>
                        <span className="codicon codicon-edit" /> 编辑
                    </button>
                </div>
            );
        };

        const renderHumanRow = (h: any) => {
            const id = h.entityId ?? h.entity_id;
            const isEditing = editId === id && editType === 'human';
            if (isEditing && editData) {
                const abilities: string[] = editData.abilities ?? editData.supervised_entities ?? [];
                return (
                    <div key={id} className="ctx-entity-edit-card">
                        <div className="ctx-entity-edit-row">
                            <span className="ctx-edit-label">名称</span>
                            <span className="ctx-edit-id">{editData.displayName || id}</span>
                        </div>
                        <div className="ctx-entity-edit-row" style={{ gap: 16 }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                                <span className="ctx-edit-label">角色</span>
                                <select className="ctx-edit-select"
                                    value={editData.role ?? 'ROLE_OPERATOR'}
                                    onChange={e => { editData.role = e.target.value; this.update(); }}
                                >
                                    {HUMAN_ROLE_OPTIONS.map(o => (
                                        <option key={o.value} value={o.value}>{o.label}</option>
                                    ))}
                                </select>
                            </div>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                                <span className="ctx-edit-label">技能等级</span>
                                <select className="ctx-edit-select"
                                    value={editData.skillLevel ?? editData.skill_level ?? 'SKILL_NOVICE'}
                                    onChange={e => { editData.skillLevel = e.target.value; this.update(); }}
                                >
                                    {SKILL_LEVEL_OPTIONS.map(o => (
                                        <option key={o.value} value={o.value}>{o.label}</option>
                                    ))}
                                </select>
                            </div>
                        </div>
                        <div className="ctx-edit-section-title">
                            <span>能力/技能</span>
                            <button className="ctx-edit-add-btn" onClick={() => {
                                if (!editData.abilities) editData.abilities = [...abilities];
                                editData.abilities.push('');
                                this.update();
                            }}>
                                <span className="codicon codicon-add" /> 添加
                            </button>
                        </div>
                        {abilities.length === 0 && (
                            <div className="ctx-edit-empty">暂无技能，点击「添加」</div>
                        )}
                        {abilities.map((ab: string, ai: number) => (
                            <div key={ai} className="ctx-cap-row">
                                <input className="ctx-edit-input" placeholder="技能描述"
                                    value={ab}
                                    onChange={e => {
                                        const arr = editData.abilities ?? [...abilities];
                                        editData.abilities = arr;
                                        arr[ai] = e.target.value;
                                        this.update();
                                    }}
                                />
                                <button className="ctx-cap-remove" onClick={() => {
                                    const arr = editData.abilities ?? [...abilities];
                                    editData.abilities = arr;
                                    arr.splice(ai, 1);
                                    this.update();
                                }}>
                                    <span className="codicon codicon-trash" />
                                </button>
                            </div>
                        ))}
                        <div className="ctx-entity-edit-actions">
                            <button className="ctx-save-btn" onClick={this.handleSaveEditEntity}>
                                <span className="codicon codicon-check" /> 保存
                            </button>
                            <button className="ctx-cancel-btn" onClick={this.handleCancelEditEntity}>
                                取消
                            </button>
                        </div>
                    </div>
                );
            }
            return (
                <div key={id} className="gantt-context-entity ctx-entity-light">
                    <span className="gantt-entity-name ctx-name-dark">{h.displayName || id}</span>
                    <span className="gantt-entity-type ctx-type-light">{h.role ?? '—'}</span>
                    {(h.abilities || h.supervised_entities || []).length > 0 && (
                        <span className="gantt-entity-caps ctx-caps-light">
                            {(h.abilities ?? h.supervised_entities ?? []).join(', ')}
                        </span>
                    )}
                    <button className="ctx-inline-edit-btn" onClick={() => this.handleStartEditEntity(id, 'human')}>
                        <span className="codicon codicon-edit" /> 编辑
                    </button>
                </div>
            );
        };

        return (
            <div className={`gantt-context-panel ctx-light ${collapsed ? 'collapsed' : ''}`}>
                <div className="gantt-context-header ctx-header-light" onClick={toggleCollapse} style={{ cursor: 'pointer' }}>
                    <span className={`codicon codicon-chevron-${collapsed ? 'right' : 'down'}`} style={{ color: '#57606a' }} />
                    <span className="codicon codicon-preview" style={{ color: '#1565c0' }} />
                    <span style={{ color: '#24292f' }}>规划上下文预览</span>
                    <span className={`gantt-context-status ctx-status-${ready ? 'ready' : 'not-ready'}`}>
                        {ready ? '就绪' : '存在问题'}
                    </span>
                    {collapsed && <span className="gantt-context-summary" style={{ color: '#57606a' }}>{summaryText}</span>}
                </div>

                {!collapsed && (
                    <>
                        <div className="gantt-context-objective ctx-objective-light">
                            <span className="gantt-context-label ctx-label-light">任务目标:</span>
                            <span style={{ color: '#24292f' }}>{this.ganttObjective}</span>
                        </div>

                        {errors.length > 0 && (
                            <div className="gantt-context-errors">
                                {errors.map((err, i) => (
                                    <div key={i} className="gantt-context-error-item ctx-error-light">
                                        <span className="codicon codicon-error" style={{ color: '#cf222e' }} />
                                        <span style={{ color: '#cf222e' }}>{err}</span>
                                    </div>
                                ))}
                            </div>
                        )}

                        {warnings.length > 0 && (
                            <div className="gantt-context-warnings">
                                {warnings.map((warn, i) => (
                                    <div key={i} className="gantt-context-warning-item ctx-warning-light">
                                        <span className="codicon codicon-warning" style={{ color: '#9a6700' }} />
                                        <span style={{ color: '#9a6700' }}>{warn}</span>
                                    </div>
                                ))}
                            </div>
                        )}

                        <div className="gantt-context-section ctx-section-light">
                            <div className="gantt-context-section-title ctx-section-title-light">
                                <span className="codicon codicon-server" style={{ color: '#0969da' }} />
                                <span>机器执行者 ({machines.length})</span>
                            </div>
                            {machines.length === 0 ? (
                                <div className="gantt-context-empty ctx-empty-light">无在线机器</div>
                            ) : (
                                <div className="gantt-context-list">
                                    {machines.map(renderMachineRow)}
                                </div>
                            )}
                        </div>

                        <div className="gantt-context-section ctx-section-light">
                            <div className="gantt-context-section-title ctx-section-title-light">
                                <span className="codicon codicon-person" style={{ color: '#0969da' }} />
                                <span>人员执行者 ({humans.length})</span>
                            </div>
                            <div className="gantt-context-list">
                                {humans.map(renderHumanRow)}
                            </div>
                        </div>

                        <div className="gantt-context-section ctx-section-light">
                            <div className="gantt-context-section-title ctx-section-title-light">
                                <span className="codicon codicon-map" style={{ color: '#0969da' }} />
                                <span>场景信息</span>
                                {scene?.sceneName && (
                                    <span style={{ fontSize: 11, color: '#57606a', marginLeft: 8 }}>({scene.sceneName})</span>
                                )}
                            </div>
                            <div className="gantt-context-scene ctx-scene-light">
                                <div>范围: ({scene?.bounds?.minX}, {scene?.bounds?.minY}) ~ ({scene?.bounds?.maxX}, {scene?.bounds?.maxY})</div>
                                <div>巡逻点: {scene?.patrolPoints?.length ?? 0} 个</div>
                                <div>障碍物: {scene?.obstacles?.length ?? 0} 个</div>
                                {scene?.hasNavMesh && (
                                    <div style={{ color: '#1a7f37', marginTop: '4px' }}>
                                        {scene.navMeshSummary || 'NavMesh 已加载'}
                                    </div>
                                )}
                            </div>
                            <button className="gantt-context-pick-btn ctx-pick-btn-light" onClick={this.handleStartPatrolPicking}>
                                <span className={`codicon codicon-${(scene?.patrolPoints?.length ?? 0) > 0 ? 'edit' : 'add'}`} />
                                {(scene?.patrolPoints?.length ?? 0) > 0 ? ' 重新选择巡逻点' : ' 在地图中选择巡逻点'}
                            </button>
                        </div>

                        {/* 区域 (Zones) */}
                        {(scene?.zones?.length ?? 0) > 0 && (
                            <div className="gantt-context-section ctx-section-light">
                                <div className="gantt-context-section-title ctx-section-title-light">
                                    <span className="codicon codicon-symbol-namespace" style={{ color: '#0969da' }} />
                                    <span>场景区域 ({scene!.zones!.length})</span>
                                    {scene!.floors && scene!.floors.length > 1 && (
                                        <span style={{ fontSize: 11, color: '#57606a', marginLeft: 8 }}>
                                            {scene!.floors.length} 层
                                        </span>
                                    )}
                                </div>
                                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, padding: '4px 8px' }}>
                                    {scene!.zones!.map((zone: ZoneSummary) => (
                                        <div key={zone.id}
                                            style={{
                                                display: 'inline-flex', alignItems: 'center', gap: 4,
                                                padding: '2px 8px', borderRadius: 4,
                                                background: zone.navigable ? '#dafbe1' : '#fff8c5',
                                                border: `1px solid ${zone.navigable ? '#aceebb' : '#ecd670'}`,
                                                fontSize: 11, color: '#24292f',
                                            }}
                                            title={`ID: ${zone.id}\n形状: ${zone.shape}${zone.radius ? ` r=${zone.radius}` : ''}\n中心: (${zone.center.x}, ${zone.center.y}${zone.center.z !== undefined ? `, ${zone.center.z}` : ''})\n楼层: ${zone.floor}\n类型: ${zone.type}`}
                                        >
                                            <span style={{ fontWeight: 500 }}>{zone.display_name}</span>
                                            <span style={{ color: '#57606a', fontSize: 10 }}>
                                                {zone.shape === 'circle' ? `○` : `▭`}
                                                {zone.floor > 0 ? ` F${zone.floor}` : ''}
                                            </span>
                                            {!zone.navigable && (
                                                <span style={{ color: '#9a6700', fontSize: 10 }}>⊘</span>
                                            )}
                                        </div>
                                    ))}
                                </div>
                                {/* Topology summary */}
                                {(scene!.topology?.length ?? 0) > 0 && (
                                    <div style={{ padding: '2px 8px 4px', fontSize: 11, color: '#57606a' }}>
                                        拓扑连接: {scene!.topology!.length} 条
                                        {scene!.topology!.some((e: TopologyEdge) => e.connects_floors) && (
                                            <span style={{ marginLeft: 6, color: '#0969da' }}>
                                                (含跨层连接)
                                            </span>
                                        )}
                                    </div>
                                )}
                            </div>
                        )}

                        {/* No zones warning */}
                        {(scene?.zones?.length ?? 0) === 0 && (
                            <div className="gantt-context-section ctx-section-light">
                                <div className="gantt-context-section-title ctx-section-title-light">
                                    <span className="codicon codicon-symbol-namespace" style={{ color: '#8c959f' }} />
                                    <span style={{ color: '#8c959f' }}>场景区域</span>
                                </div>
                                <div style={{ padding: '4px 8px', fontSize: 12, color: '#8c959f' }}>
                                    未加载场景地图 (scene_map)，导航任务将缺少区域坐标
                                </div>
                            </div>
                        )}
                    </>
                )}

                <div className="gantt-context-actions ctx-actions-light">
                    <button
                        className={`gantt-context-confirm ctx-confirm-light ${!ready ? 'force' : ''}`}
                        onClick={this.handleConfirmGanttPlan}
                        title={!ready ? '存在错误，但仍可强制生成' : '确认并生成方案'}
                    >
                        <span className="codicon codicon-check" />
                        {!ready ? '强制生成' : '确认生成'}
                    </button>
                    <button className="gantt-context-cancel ctx-cancel-light" onClick={this.handleCancelGanttPlan}>
                        <span className="codicon codicon-close" /> 取消
                    </button>
                </div>
            </div>
        );
    }

    protected renderFeedbackProgress(): React.ReactNode {
        const steps = this.feedbackSteps;
        const anyNonIdle = steps.some(s => s.status !== 'idle');
        if (!anyNonIdle) return null;

        const anyActive = steps.some(s => s.status === 'active');
        const expanded = this.feedbackProgressExpanded;

        return (
            <div className="gantt-context-panel" style={{ background: '#0e1620', border: '1px solid #1a4a1a', borderRadius: 6, marginTop: 4 } as any}>
                <div
                    className="gantt-context-header"
                    style={{ cursor: 'pointer', background: 'rgba(0,176,93,0.08)', borderBottom: '1px solid #1a4a1a', color: '#cde' } as any}
                    onClick={() => { this.feedbackProgressExpanded = !this.feedbackProgressExpanded; this.update(); }}
                >
                    <span
                        className={`codicon ${anyActive ? 'codicon-loading codicon-modifier-spin' : 'codicon-graph'}`}
                        style={{ color: '#00B05D' } as any}
                    />
                    <span style={{ flex: 1, color: '#a0cca0' } as any}>回溯分析进度</span>
                    <span className={`codicon codicon-chevron-${expanded ? 'up' : 'down'}`} style={{ color: '#57606a' } as any} />
                </div>
                {expanded && (
                    <div style={{ padding: '6px 12px 8px', background: '#0a1a12', borderRadius: '0 0 6px 6px' } as any}>
                        {steps.map(step => {
                            const icon = step.status === 'done' ? '✓'
                                : step.status === 'active' ? '●'
                                : step.status === 'error' ? '✗'
                                : '○';
                            const color = step.status === 'done' ? '#00B05D'
                                : step.status === 'active' ? '#4caf50'
                                : step.status === 'error' ? '#cf222e'
                                : '#445544';
                            const suffix = step.status === 'active'
                                ? (step.message || ' 进行中...')
                                : step.durationMs !== undefined ? ` ${(step.durationMs / 1000).toFixed(1)}s`
                                : step.message ? ` ${step.message}` : '';
                            return (
                                <div key={step.id} style={{ marginBottom: 4 } as any}>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12 } as any}>
                                        <span style={{ color, width: 12, textAlign: 'center', flexShrink: 0 } as any}>{icon}</span>
                                        <span style={{ color: step.status === 'idle' ? '#445544' : '#9ec49e', flex: 1 } as any}>{step.name}</span>
                                        <span style={{ color: '#57606a', fontSize: 11 } as any}>{suffix}</span>
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                )}
            </div>
        );
    }

    protected renderGanttHumanAction(): React.ReactNode {
        const action = this.ganttHumanAction;
        if (!action) return null;

        return (
            <div className="gantt-human-action-panel">
                <div className="gantt-human-action-header">
                    <span className="codicon codicon-person" />
                    <span>人机协同 — 需要您的操作</span>
                </div>
                <div className="gantt-human-action-body">
                    <div className="gantt-human-task-name">{action.taskName}</div>
                    <div className="gantt-human-task-detail">
                        <span>动作: {action.action}</span>
                        <span>执行者: {action.executorId}</span>
                    </div>
                    {action.params && Object.keys(action.params).length > 0 && (
                        <div className="gantt-human-task-params">
                            {Object.entries(action.params).map(([k, v]) => (
                                <div key={k} className="gantt-human-param">
                                    <span className="gantt-param-key">{k}:</span>
                                    <span className="gantt-param-val">{typeof v === 'object' ? JSON.stringify(v) : String(v)}</span>
                                </div>
                            ))}
                        </div>
                    )}
                </div>
                <div className="gantt-human-action-buttons">
                    <button className="gantt-action-approve" onClick={this.handleGanttApproveTask}>
                        <span className="codicon codicon-check" /> 完成
                    </button>
                    <button className="gantt-action-reject" onClick={this.handleGanttRejectTask}>
                        <span className="codicon codicon-close" /> 拒绝
                    </button>
                </div>
            </div>
        );
    }

    protected renderParamRequestCard(): React.ReactNode {
        const req = this.pendingParamRequest;
        if (!req) return null;

        return (
            <div className="gantt-human-action-panel" style={{ borderColor: '#e65100' } as any}>
                <div className="gantt-human-action-header" style={{ background: '#e65100' } as any}>
                    <span className="codicon codicon-edit" />
                    <span>参数输入 — {req.intent} ({req.entity_id})</span>
                </div>
                <div className="gantt-human-action-body">
                    {(req.missing_params || []).map(param => {
                        if (this.isMinimapWaypointParam(param)) {
                            const wps = this.paramFormValues.waypoints;
                            const n = Array.isArray(wps) ? wps.length : 0;
                            return (
                                <div key={param.name} style={{ marginBottom: '10px' } as any}>
                                    <label style={{ display: 'block', fontSize: '11px', fontWeight: 600, marginBottom: '4px' } as any}>
                                        {param.name}
                                        <span style={{ fontWeight: 400, opacity: 0.7 } as any}> ({param.type})</span>
                                    </label>
                                    {param.description && (
                                        <div style={{ fontSize: '10px', opacity: 0.75, marginBottom: '6px', lineHeight: 1.4 } as any}>
                                            {param.description}
                                        </div>
                                    )}
                                    <div style={{
                                        padding: '8px', borderRadius: '4px', marginBottom: '8px',
                                        background: 'var(--theia-editor-background, #252526)',
                                        border: '1px solid var(--theia-input-border, #444)',
                                        fontSize: '11px', lineHeight: 1.5,
                                    } as any}>
                                        <div style={{ marginBottom: '6px', color: 'var(--theia-descriptionForeground, #aaa)' } as any}>
                                            在右侧<strong>「辅助地图」</strong>中用鼠标依次点击添加路径点；
                                            点错可点工具栏<strong>「撤销」</strong>。选完后点击<strong>「确认」</strong>。
                                        </div>
                                        <div style={{ fontWeight: 600, color: n > 0 ? '#4caf50' : '#ff9800' } as any}>
                                            {n > 0 ? `已记录 ${n} 个路径点（UE 世界坐标 cm）` : '尚未选点 — 请点击下方按钮并开始在小地图上打点'}
                                        </div>
                                    </div>
                                    <button
                                        type="button"
                                        className="gantt-action-approve"
                                        style={{ width: '100%', marginBottom: '4px', justifyContent: 'center' } as any}
                                        onClick={this.handleParamMinimapPickAgain}
                                    >
                                        <span className="codicon codicon-map" /> 在辅助地图上选点 / 重新选点
                                    </button>
                                </div>
                            );
                        }
                        return (
                            <div key={param.name} style={{ marginBottom: '8px' } as any}>
                                <label style={{ display: 'block', fontSize: '11px', fontWeight: 600, marginBottom: '3px' } as any}>
                                    {param.name}
                                    <span style={{ fontWeight: 400, opacity: 0.7 } as any}> ({param.type})</span>
                                </label>
                                {param.description && (
                                    <div style={{ fontSize: '10px', opacity: 0.6, marginBottom: '3px' } as any}>{param.description}</div>
                                )}
                                {param.enum && param.enum.length > 0 ? (
                                    <select
                                        value={this.paramFormValues[param.name] || ''}
                                        onChange={e => this.handleParamFormChange(param.name, e.target.value)}
                                        style={{ width: '100%', padding: '4px', fontSize: '12px', background: 'var(--theia-input-background)', color: 'var(--theia-input-foreground)', border: '1px solid var(--theia-input-border)' } as any}
                                    >
                                        <option value="">-- 请选择 --</option>
                                        {param.enum.map(opt => <option key={opt} value={opt}>{opt}</option>)}
                                    </select>
                                ) : (
                                    <input
                                        type={param.type === 'float' ? 'number' : 'text'}
                                        value={this.paramFormValues[param.name] || ''}
                                        onChange={e => this.handleParamFormChange(param.name, e.target.value)}
                                        placeholder={param.input_mode === 'point_pick' ? '点击地图选点或输入坐标' : `输入 ${param.name}`}
                                        style={{ width: '100%', padding: '4px', fontSize: '12px', background: 'var(--theia-input-background)', color: 'var(--theia-input-foreground)', border: '1px solid var(--theia-input-border)' } as any}
                                    />
                                )}
                            </div>
                        );
                    })}
                </div>
                <div className="gantt-human-action-buttons">
                    <button className="gantt-action-approve" onClick={this.handleParamSubmit}>
                        <span className="codicon codicon-check" /> 提交参数
                    </button>
                    <button className="gantt-action-reject" onClick={this.handleParamCancel}>
                        <span className="codicon codicon-close" /> 取消
                    </button>
                </div>
            </div>
        );
    }

    protected handleBuildScenario = (): void => {
        this.buildState = 'building';
        this.buildProgress = 0;
        this.buildProgressMessage = '正在编译...';
        this.buildResult = null;
        this.update();

        if (this.nodePanelService) {
            this.nodePanelService.sendMessage({
                type: 'build_scenario',
                data: { scenario_name: this.ganttObjective || 'default' },
            });
        }
    };

    protected renderBuildSection(): React.ReactNode {
        if (!this.ganttPlanReceived) return null;
        return (
            <div className="build-section" style={{ padding: '6px 8px', borderBottom: '1px solid var(--theia-panel-border, #444)' } as any}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '4px' } as any}>
                    <span className="codicon codicon-package" style={{ fontSize: 14 } as any} />
                    <span style={{ fontSize: '12px', fontWeight: 600 } as any}>场景编译</span>
                </div>

                {this.buildState === 'idle' && (
                    <button
                        onClick={this.handleBuildScenario}
                        style={{
                            width: '100%', padding: '6px 12px', cursor: 'pointer',
                            border: '1px solid #1976d2', borderRadius: '4px',
                            background: '#1565c0', color: '#fff', fontSize: '12px',
                            fontWeight: 600,
                        } as any}
                    >
                        Build Scenario
                    </button>
                )}

                {this.buildState === 'building' && (
                    <div>
                        <div style={{ fontSize: '11px', color: '#aaa', marginBottom: '4px' } as any}>
                            {this.buildProgressMessage}
                        </div>
                        <div style={{ height: 4, borderRadius: 2, background: '#333', overflow: 'hidden' } as any}>
                            <div style={{
                                height: '100%', width: `${this.buildProgress * 100}%`,
                                background: '#42a5f5', borderRadius: 2,
                                transition: 'width 0.3s ease',
                            } as any} />
                        </div>
                    </div>
                )}

                {this.buildState === 'done' && this.buildResult && (
                    <div style={{ fontSize: '11px' } as any}>
                        <div style={{ color: '#4caf50', marginBottom: '4px' } as any}>
                            ✓ 编译完成: {this.buildResult.scenario_name} v{this.buildResult.version}
                        </div>
                        {this.buildResult.output_dir && (
                            <div style={{ color: '#aaa' } as any}>
                                输出: {this.buildResult.output_dir}
                            </div>
                        )}
                        <button
                            onClick={() => { this.buildState = 'idle'; this.buildResult = null; this.update(); }}
                            style={{
                                marginTop: '4px', padding: '3px 8px', cursor: 'pointer',
                                border: '1px solid #555', borderRadius: '3px',
                                background: '#3a3d41', color: '#ccc', fontSize: '11px',
                            } as any}
                        >
                            重新编译
                        </button>
                    </div>
                )}

                {this.buildState === 'error' && this.buildResult && (
                    <div style={{ fontSize: '11px', color: '#ef5350' } as any}>
                        ✗ 编译失败: {this.buildResult.error}
                        <button
                            onClick={() => { this.buildState = 'idle'; this.buildResult = null; this.update(); }}
                            style={{
                                display: 'block', marginTop: '4px', padding: '3px 8px', cursor: 'pointer',
                                border: '1px solid #555', borderRadius: '3px',
                                background: '#3a3d41', color: '#ccc', fontSize: '11px',
                            } as any}
                        >
                            重试
                        </button>
                    </div>
                )}
            </div>
        );
    }

    protected renderAllocationTrace(): React.ReactNode {
        if (this.allocationTrace.length === 0) return null;
        return (
            <div className="allocation-trace-section" style={{ padding: '6px 8px', borderBottom: '1px solid var(--theia-panel-border, #444)' } as any}>
                <div
                    style={{ display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer', fontSize: '12px', fontWeight: 600, color: 'var(--theia-foreground)' } as any}
                    onClick={() => { this.allocationExpanded = !this.allocationExpanded; this.update(); }}
                >
                    <span className={`codicon codicon-chevron-${this.allocationExpanded ? 'down' : 'right'}`} />
                    <span className="codicon codicon-graph" />
                    分配结果 ({this.allocationTrace.length} 子任务)
                </div>
                {this.allocationExpanded && (
                    <div style={{ marginTop: '6px' } as any}>
                        {this.allocationTrace.map((entry, idx) => (
                            <div key={idx} style={{
                                padding: '4px 8px', marginBottom: '4px',
                                background: 'var(--theia-editor-background, #1e1e1e)',
                                borderRadius: '4px', fontSize: '11px',
                            } as any}>
                                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '2px' } as any}>
                                    <span style={{ fontWeight: 600 } as any}>{entry.subtask_id}</span>
                                    <span style={{ color: 'var(--theia-successBackground, #4caf50)' } as any}>
                                        → {entry.assigned?.join(', ') || '未分配'}
                                    </span>
                                </div>
                                {entry.scores && entry.scores.length > 0 && (
                                    <div style={{ color: 'var(--theia-descriptionForeground, #888)', fontSize: '10px' } as any}>
                                        {entry.scores.slice(0, 3).map((s, si) => (
                                            <span key={si} style={{ marginRight: '8px' } as any}>
                                                {s.entity_id}: {s.total.toFixed(3)}
                                            </span>
                                        ))}
                                        {entry.scores.length > 3 && <span>+{entry.scores.length - 3} more</span>}
                                    </div>
                                )}
                            </div>
                        ))}
                    </div>
                )}
            </div>
        );
    }

    protected render(): React.ReactNode {
        return (
            <div className="task-panel">
                {this.renderStateBar()}
                {this.renderViewModeToggle()}

                {this.renderAllocationTrace()}
                {this.renderBuildSection()}
                {this.renderPlanningContextPreview()}
                {this.renderFeedbackProgress()}
                {this.renderGanttHumanAction()}
                {this.renderParamRequestCard()}

                {this.viewMode === 'chat' ? (
                    <div className="chat-section">
                        <h4>
                            Agent
                            {this.planService && <span className="connected-badge">Agent Mode</span>}
                        </h4>
                        {this.renderAgentMetaWorkflow()}
                        {this.renderAgentReasoning()}
                        {this.renderMessages()}
                        {this.renderWorkflowSelector()}
                        {this.renderPendingPathBanner()}
                        <div className="chat-input">
                            <input
                                type="text"
                                placeholder={this.planService ? '输入自然语言任务...' : '输入任务指令...'}
                                value={this.inputValue}
                                onChange={this.handleInputChange}
                                onKeyPress={this.handleKeyPress}
                                disabled={this.isProcessing}
                            />
                            <button
                                onClick={this.handleSend}
                                disabled={!this.inputValue.trim() || this.isProcessing}
                            >
                                {this.isProcessing ? '处理中...' : '发送'}
                            </button>
                        </div>
                        {this.ganttPlanningState === 'idle' && !this.isProcessing && (
                            <div className="quick-actions" style={{ display: 'flex', gap: '6px', padding: '4px 8px' } as any}>
                                <button
                                    className="quick-action-btn"
                                    onClick={this.handleLoadLastBT}
                                    style={{
                                        fontSize: '11px', padding: '3px 8px', cursor: 'pointer',
                                        border: '1px solid var(--theia-button-border, #555)',
                                        borderRadius: '3px',
                                        background: 'var(--theia-button-secondaryBackground, #3a3d41)',
                                        color: 'var(--theia-button-secondaryForeground, #ccc)',
                                    } as any}
                                    title="加载上次生成的行为树方案（跳过 LLM 调用）"
                                >
                                    载入上次方案
                                </button>
                            </div>
                        )}
                    </div>
                ) : this.viewMode === 'plan-review' ? (
                    this.renderPlanReview()
                ) : null}

                {this.renderTaskList()}
            </div>
        );
    }
}
