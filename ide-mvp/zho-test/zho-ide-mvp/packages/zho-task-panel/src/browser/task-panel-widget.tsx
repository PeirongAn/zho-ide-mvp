import * as React from 'react';
import { injectable, postConstruct } from '@theia/core/shared/inversify';
import { ReactWidget } from '@theia/core/lib/browser/widgets/react-widget';
import { Message } from '@theia/core/lib/browser/widgets/widget';
import { 
    TASK_PANEL_ID, 
    TASK_PANEL_LABEL, 
    ChatMessage, 
    TaskInfo,
    TaskStatus 
} from '../common/protocol';

import './style.css';

/**
 * 格式化时间
 */
function formatTime(timestamp: number): string {
    const date = new Date(timestamp);
    return date.toLocaleTimeString('zh-CN', {
        hour: '2-digit',
        minute: '2-digit'
    });
}

/**
 * 获取状态图标
 */
function getStatusIcon(status: TaskStatus): string {
    switch (status) {
        case 'pending': return '○';
        case 'running': return ''; // CSS 动画处理
        case 'completed': return '✓';
        case 'failed': return '✗';
        case 'cancelled': return '⊘';
        default: return '○';
    }
}

@injectable()
export class TaskPanelWidget extends ReactWidget {
    static readonly ID = TASK_PANEL_ID;
    static readonly LABEL = TASK_PANEL_LABEL;

    protected messages: ChatMessage[] = [];
    protected tasks: TaskInfo[] = [];
    protected inputValue: string = '';
    protected isProcessing: boolean = false;

    @postConstruct()
    protected init(): void {
        this.id = TaskPanelWidget.ID;
        this.title.label = TaskPanelWidget.LABEL;
        this.title.caption = TaskPanelWidget.LABEL;
        this.title.closable = true;
        this.title.iconClass = 'codicon codicon-tasklist';

        // 添加欢迎消息
        this.messages.push({
            id: 'welcome',
            role: 'system',
            content: '欢迎使用 Zho AI 助手，输入任务指令开始工作。',
            timestamp: Date.now()
        });

        // 添加模拟任务
        this.addMockTasks();
        this.update();
    }

    protected addMockTasks(): void {
        // Mock 数据已移除
        // 真实任务将通过 AI 对话创建
        this.tasks = [];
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

    protected handleSend = (): void => {
        if (!this.inputValue.trim() || this.isProcessing) {
            return;
        }

        // 添加用户消息
        const userMessage: ChatMessage = {
            id: `msg-${Date.now()}`,
            role: 'user',
            content: this.inputValue.trim(),
            timestamp: Date.now()
        };
        this.messages.push(userMessage);
        this.inputValue = '';
        this.isProcessing = true;
        this.update();

        // 本地意图解析和响应
        setTimeout(() => {
            const response = this.parseAndRespond(userMessage.content);
            const assistantMessage: ChatMessage = {
                id: `msg-${Date.now()}`,
                role: 'assistant',
                content: response.text,
                timestamp: Date.now()
            };
            this.messages.push(assistantMessage);

            // 如果有任务，添加到队列
            if (response.task) {
                this.tasks.unshift(response.task);
            }

            this.isProcessing = false;
            this.update();
        }, 800);
    };

    /**
     * 本地意图解析
     */
    protected parseAndRespond(input: string): { text: string; task?: TaskInfo } {
        const lower = input.toLowerCase();
        const now = Date.now();

        if (lower.includes('起飞') || lower.includes('takeoff')) {
            return {
                text: '✅ 已识别意图：**起飞**\n\n正在向 UAV 节点发送起飞命令...',
                task: {
                    id: `task-${now}`,
                    name: '无人机起飞',
                    status: 'running',
                    createdAt: now,
                    startedAt: now,
                    targetNode: 'uav-001'
                }
            };
        }

        if (lower.includes('降落') || lower.includes('land')) {
            return {
                text: '✅ 已识别意图：**降落**\n\n正在向 UAV 节点发送降落命令...',
                task: {
                    id: `task-${now}`,
                    name: '无人机降落',
                    status: 'running',
                    createdAt: now,
                    startedAt: now,
                    targetNode: 'uav-001'
                }
            };
        }

        const coordMatch = input.match(/(\d+)[,\s，]+(\d+)[,\s，]+(\d+)/);
        if (lower.includes('移动') || lower.includes('飞到') || lower.includes('move') || coordMatch) {
            const coords = coordMatch ? `(${coordMatch[1]}, ${coordMatch[2]}, ${coordMatch[3]})` : '目标位置';
            return {
                text: `✅ 已识别意图：**移动到 ${coords}**\n\n正在向 UAV 节点发送移动命令...`,
                task: {
                    id: `task-${now}`,
                    name: `移动到 ${coords}`,
                    status: 'running',
                    createdAt: now,
                    startedAt: now,
                    targetNode: 'uav-001'
                }
            };
        }

        if (lower.includes('编译') || lower.includes('build')) {
            return {
                text: '✅ 已识别意图：**编译项目**\n\n正在向 C# 节点发送编译命令...',
                task: {
                    id: `task-${now}`,
                    name: '编译项目',
                    status: 'running',
                    createdAt: now,
                    startedAt: now,
                    targetNode: 'csharp-analyzer'
                }
            };
        }

        if (lower.includes('测试') || lower.includes('test')) {
            return {
                text: '✅ 已识别意图：**运行测试**\n\n正在向 C# 节点发送测试命令...',
                task: {
                    id: `task-${now}`,
                    name: '运行测试',
                    status: 'running',
                    createdAt: now,
                    startedAt: now,
                    targetNode: 'csharp-analyzer'
                }
            };
        }

        // UE5 场景控制命令
        if (lower.includes('晴天') || lower.includes('sunny')) {
            return {
                text: '🌤️ 已识别意图：**设置天气为晴天**\n\n正在向 UE5 场景发送命令...',
                task: {
                    id: `task-${now}`,
                    name: '设置天气: 晴天',
                    status: 'running',
                    createdAt: now,
                    startedAt: now,
                    targetNode: 'ue5-scene'
                }
            };
        }

        if (lower.includes('下雨') || lower.includes('雨天') || lower.includes('rainy')) {
            return {
                text: '🌧️ 已识别意图：**设置天气为下雨**\n\n正在向 UE5 场景发送命令...',
                task: {
                    id: `task-${now}`,
                    name: '设置天气: 下雨',
                    status: 'running',
                    createdAt: now,
                    startedAt: now,
                    targetNode: 'ue5-scene'
                }
            };
        }

        if (lower.includes('早晨') || lower.includes('早上') || lower.includes('morning')) {
            return {
                text: '🌅 已识别意图：**设置时间为早晨**\n\n正在向 UE5 场景发送命令...',
                task: {
                    id: `task-${now}`,
                    name: '设置时间: 早晨',
                    status: 'running',
                    createdAt: now,
                    startedAt: now,
                    targetNode: 'ue5-scene'
                }
            };
        }

        if (lower.includes('傍晚') || lower.includes('黄昏') || lower.includes('evening')) {
            return {
                text: '🌆 已识别意图：**设置时间为傍晚**\n\n正在向 UE5 场景发送命令...',
                task: {
                    id: `task-${now}`,
                    name: '设置时间: 傍晚',
                    status: 'running',
                    createdAt: now,
                    startedAt: now,
                    targetNode: 'ue5-scene'
                }
            };
        }

        if (lower.includes('夜晚') || lower.includes('晚上') || lower.includes('night')) {
            return {
                text: '🌙 已识别意图：**设置时间为夜晚**\n\n正在向 UE5 场景发送命令...',
                task: {
                    id: `task-${now}`,
                    name: '设置时间: 夜晚',
                    status: 'running',
                    createdAt: now,
                    startedAt: now,
                    targetNode: 'ue5-scene'
                }
            };
        }

        if (lower.includes('聚焦') || lower.includes('focus')) {
            const targetMatch = input.match(/(?:聚焦|focus)\s*(?:到|to)?\s*(\S+)/i);
            const target = targetMatch ? targetMatch[1] : 'UAV-001';
            return {
                text: `🎯 已识别意图：**聚焦到 ${target}**\n\n正在控制 UE5 摄像机...`,
                task: {
                    id: `task-${now}`,
                    name: `聚焦到 ${target}`,
                    status: 'running',
                    createdAt: now,
                    startedAt: now,
                    targetNode: 'ue5-scene'
                }
            };
        }

        if (lower.includes('节点') || lower.includes('状态') || lower.includes('node')) {
            return {
                text: '📊 **当前节点状态**\n\n请打开「节点监控」面板查看实时节点状态。\n\n使用命令面板: Ctrl+Shift+P → "Node Monitor"'
            };
        }

        if (lower.includes('帮助') || lower.includes('help') || lower.includes('你能')) {
            return {
                text: '🤖 **Zho AI 助手**\n\n我可以帮你：\n\n**无人机控制**\n• 起飞、降落\n• 移动到 x,y,z\n\n**开发任务**\n• 编译项目、运行测试\n\n**UE5 场景控制**\n• 设置天气：晴天、下雨\n• 设置时间：早晨、傍晚、夜晚\n• 聚焦到 [设备ID]\n\n**其他**\n• 查看节点状态\n\n试试说「设置天气为下雨」或「聚焦到 UAV-001」'
            };
        }

        return {
            text: `收到：「${input}」\n\n我是 Zho AI 助手。你可以输入：\n• 起飞/降落/移动\n• 编译/测试\n• 查看节点状态\n• 帮助`
        };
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

    protected render(): React.ReactNode {
        return (
            <div className="task-panel">
                <div className="chat-section">
                    <h4>AI 助手</h4>
                    {this.renderMessages()}
                    <div className="chat-input">
                        <input 
                            type="text"
                            placeholder="输入任务指令..."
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
                {this.renderTaskList()}
            </div>
        );
    }
}
