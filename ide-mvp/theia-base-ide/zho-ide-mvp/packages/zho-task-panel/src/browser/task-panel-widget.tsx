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

interface ContextCheckResult {
    ready: boolean;
    context: {
        scene: {
            bounds: { minX: number; minY: number; maxX: number; maxY: number };
            patrolPoints: any[];
            obstacles: any[];
            hasNavMesh?: boolean;
            navMeshSummary?: string;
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

    // 行为树规划上下文流程
    protected ganttPlanningState: GanttPlanningState = 'idle';
    protected ganttContextResult: ContextCheckResult | null = null;
    protected ganttObjective: string = '';
    protected ganttContextCollapsed: boolean = false;
    protected ganttContextOverrides: any = null;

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

        if (this.isBTPlanIntent(input)) {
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
                    this.ganttPlanReceived = true;
                    this.ganttPlanningState = 'plan_received';
                    const nodeCount = Object.keys(plan.nodes || {}).length;
                    const source = data.fromCache ? '(从缓存加载)' : '';
                    this.addSystemMessage(
                        `[行为树] 方案已生成${source}: 「${plan.name || '任务分配方案'}」\n` +
                        `  ${nodeCount} 个节点\n` +
                        `  → 请在右侧「任务」Tab 查看和编辑`
                    );
                    this.logToOutput(`[行为树] 方案${source}: ${plan.name}, ${nodeCount} nodes`);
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
        this.update();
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
                this.addAssistantMessage(result.message || '已收集规划上下文，请确认参数');
            }
            if (result.type !== 'gantt_plan' && result.type !== 'bt_plan') {
                this.isProcessing = false;
            }
            this.update();
        } else if (msg.type === 'patrol_points_selected') {
            const points: { x: number; y: number; z: number }[] = msg.data?.points || [];
            console.log(`[TaskPanel] WS patrol_points_selected: ${points.length} points, state=${this.ganttPlanningState}`);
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
            return (
                <div className="gantt-context-panel">
                    <div className="gantt-context-header">
                        <span className="codicon codicon-loading codicon-modifier-spin" />
                        <span>AI 生成方案中，请稍候...</span>
                    </div>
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
        const summaryText = `${machines.length} 机器 · ${humans.length} 人员 · ${scene?.obstacles?.length ?? 0} 障碍物`;

        return (
            <div className={`gantt-context-panel ${collapsed ? 'collapsed' : ''}`}>
                <div className="gantt-context-header" onClick={toggleCollapse} style={{ cursor: 'pointer' }}>
                    <span className={`codicon codicon-chevron-${collapsed ? 'right' : 'down'}`} />
                    <span className="codicon codicon-preview" />
                    <span>规划上下文预览</span>
                    <span className={`gantt-context-status ${ready ? 'ready' : 'not-ready'}`}>
                        {ready ? '就绪' : '存在问题'}
                    </span>
                    {collapsed && <span className="gantt-context-summary">{summaryText}</span>}
                </div>

                {!collapsed && (
                    <>
                        <div className="gantt-context-objective">
                            <span className="gantt-context-label">任务目标:</span>
                            <span>{this.ganttObjective}</span>
                        </div>

                        {errors.length > 0 && (
                            <div className="gantt-context-errors">
                                {errors.map((err, i) => (
                                    <div key={i} className="gantt-context-error-item">
                                        <span className="codicon codicon-error" />
                                        <span>{err}</span>
                                    </div>
                                ))}
                            </div>
                        )}

                        {warnings.length > 0 && (
                            <div className="gantt-context-warnings">
                                {warnings.map((warn, i) => (
                                    <div key={i} className="gantt-context-warning-item">
                                        <span className="codicon codicon-warning" />
                                        <span>{warn}</span>
                                    </div>
                                ))}
                            </div>
                        )}

                        <div className="gantt-context-section">
                            <div className="gantt-context-section-title">
                                <span className="codicon codicon-server" />
                                <span>机器执行者 ({machines.length})</span>
                            </div>
                            {machines.length === 0 ? (
                                <div className="gantt-context-empty">无在线机器</div>
                            ) : (
                                <div className="gantt-context-list">
                                    {machines.map((m: any) => (
                                        <div key={m.entityId} className="gantt-context-entity">
                                            <span className="gantt-entity-name">{m.displayName || m.entityId}</span>
                                            <span className="gantt-entity-type">{m.machineType}</span>
                                            <span className="gantt-entity-state">{m.state}</span>
                                            {m.capabilities?.length > 0 && (
                                                <span className="gantt-entity-caps">
                                                    {m.capabilities.map((c: any) => c.name || c.id).join(', ')}
                                                </span>
                                            )}
                                        </div>
                                    ))}
                                </div>
                            )}
                        </div>

                        <div className="gantt-context-section">
                            <div className="gantt-context-section-title">
                                <span className="codicon codicon-person" />
                                <span>人员执行者 ({humans.length})</span>
                            </div>
                            <div className="gantt-context-list">
                                {humans.map((h: any) => (
                                    <div key={h.entityId} className="gantt-context-entity">
                                        <span className="gantt-entity-name">{h.displayName || h.entityId}</span>
                                        <span className="gantt-entity-type">{h.role}</span>
                                        <span className="gantt-entity-caps">
                                            {(h.abilities || []).join(', ')}
                                        </span>
                                    </div>
                                ))}
                            </div>
                        </div>

                        <div className="gantt-context-section">
                            <div className="gantt-context-section-title">
                                <span className="codicon codicon-map" />
                                <span>场景信息</span>
                            </div>
                            <div className="gantt-context-scene">
                                <div>范围: ({scene?.bounds?.minX}, {scene?.bounds?.minY}) ~ ({scene?.bounds?.maxX}, {scene?.bounds?.maxY})</div>
                                <div>巡逻点: {scene?.patrolPoints?.length ?? 0} 个</div>
                                <div>障碍物: {scene?.obstacles?.length ?? 0} 个</div>
                                {scene?.hasNavMesh && (
                                    <div style={{ color: 'var(--theia-terminal-ansiGreen)', marginTop: '4px' }}>
                                        {scene.navMeshSummary || 'NavMesh 已加载'}
                                    </div>
                                )}
                            </div>
                            <button className="gantt-context-pick-btn" onClick={this.handleStartPatrolPicking}>
                                <span className={`codicon codicon-${(scene?.patrolPoints?.length ?? 0) > 0 ? 'edit' : 'add'}`} />
                                {(scene?.patrolPoints?.length ?? 0) > 0 ? ' 重新选择巡逻点' : ' 在地图中选择巡逻点'}
                            </button>
                        </div>
                    </>
                )}

                <div className="gantt-context-actions">
                    <button
                        className={`gantt-context-confirm ${!ready ? 'force' : ''}`}
                        onClick={this.handleConfirmGanttPlan}
                        title={!ready ? '存在错误，但仍可强制生成' : '确认并生成方案'}
                    >
                        <span className="codicon codicon-check" />
                        {!ready ? '强制生成' : '确认生成'}
                    </button>
                    <button className="gantt-context-cancel" onClick={this.handleCancelGanttPlan}>
                        <span className="codicon codicon-close" /> 取消
                    </button>
                </div>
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

    protected render(): React.ReactNode {
        return (
            <div className="task-panel">
                {this.renderStateBar()}
                {this.renderViewModeToggle()}

                {this.renderPlanningContextPreview()}
                {this.renderGanttHumanAction()}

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
