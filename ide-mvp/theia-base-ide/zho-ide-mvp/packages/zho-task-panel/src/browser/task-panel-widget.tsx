import * as React from 'react';
import { injectable, inject, optional, postConstruct } from '@theia/core/shared/inversify';
import { ReactWidget } from '@theia/core/lib/browser/widgets/react-widget';
import { Message } from '@theia/core/lib/browser/widgets/widget';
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

import './style.css';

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

type ViewMode = 'chat' | 'plan-review';

@injectable()
export class TaskPanelWidget extends ReactWidget implements PlanServiceClient {
    static readonly ID = TASK_PANEL_ID;
    static readonly LABEL = TASK_PANEL_LABEL;

    protected messages: ChatMessage[] = [];
    protected tasks: TaskInfo[] = [];
    protected inputValue: string = '';
    protected isProcessing: boolean = false;

    // Plan Mode 状态
    protected viewMode: ViewMode = 'chat';
    protected pendingPlan: ProposedPlan | null = null;
    protected pendingGoal: MissionGoal | null = null;
    protected orchestratorState: string = 'IDLE';

    @inject(PlanService) @optional()
    protected readonly planService: PlanService | undefined;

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
            content: this.planService
                ? '欢迎使用 Zho AI 助手（Plan Mode 已连接）。输入任务指令，系统将自动进行意图解析和规划。'
                : '欢迎使用 Zho AI 助手（本地模式）。输入任务指令开始工作。',
            timestamp: Date.now()
        });

        this.tasks = [];

        // 注册为 PlanService 的客户端回调
        if (this.planService) {
            this.planService.setClient(this);
        }

        this.update();
    }

    // ===== PlanServiceClient 回调 =====

    onStateChanged(state: string, message: string, _planId?: string): void {
        this.orchestratorState = state;
        this.addSystemMessage(`[${state}] ${message}`);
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

        if (this.planService) {
            await this.handlePlanModeInput(input);
        } else {
            this.handleLocalInput(input);
        }
    };

    // ===== Plan Mode 处理（通过 RPC） =====

    protected async handlePlanModeInput(input: string): Promise<void> {
        try {
            const result = await this.planService!.processInput(input);

            if (result.type === 'IMMEDIATE') {
                this.addAssistantMessage(
                    `✅ 即时指令已执行: **${result.goal?.action}**\n\n${result.message}`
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

    protected render(): React.ReactNode {
        return (
            <div className="task-panel">
                {this.renderStateBar()}
                {this.renderViewModeToggle()}

                {this.viewMode === 'chat' ? (
                    <div className="chat-section">
                        <h4>
                            AI 助手
                            {this.planService && <span className="connected-badge">Plan Mode</span>}
                        </h4>
                        {this.renderMessages()}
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
                    </div>
                ) : (
                    this.renderPlanReview()
                )}

                {this.renderTaskList()}
            </div>
        );
    }
}
