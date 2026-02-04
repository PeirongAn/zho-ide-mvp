/**
 * AI 控制器 - 协调 Coze 服务和任务分发
 */

import { injectable } from '@theia/core/shared/inversify';
import { CozeService, CozeConfig, ParsedIntent } from './coze-service';
import { TaskDispatcher, TaskResult, NodeInfo } from './task-dispatcher';
import * as fs from 'fs';
import * as path from 'path';

export interface ChatMessage {
    id: string;
    role: 'user' | 'assistant' | 'system';
    content: string;
    timestamp: number;
    intent?: ParsedIntent;
    taskResult?: TaskResult;
}

export interface AIControllerState {
    isConnected: boolean;
    messages: ChatMessage[];
    onlineNodes: number;
}

@injectable()
export class AIController {
    private cozeService: CozeService;
    private taskDispatcher: TaskDispatcher;
    private messages: ChatMessage[] = [];
    private messageCounter = 0;
    private isInitialized = false;

    constructor() {
        this.cozeService = new CozeService();
        this.taskDispatcher = new TaskDispatcher();
    }

    /**
     * 初始化
     */
    async initialize(configPath?: string): Promise<boolean> {
        try {
            const config = await this.loadConfig(configPath);
            if (config) {
                this.cozeService.initialize(config);
                this.isInitialized = true;
                this.addSystemMessage('AI 助手已连接，可以开始对话');
                return true;
            }
        } catch (error) {
            console.error('[AIController] Init failed:', error);
        }

        // 使用模拟模式
        this.isInitialized = true;
        this.addSystemMessage('AI 助手已启动（模拟模式）');
        return true;
    }

    /**
     * 处理用户消息
     */
    async processMessage(userInput: string): Promise<ChatMessage> {
        // 添加用户消息
        this.addMessage('user', userInput);

        // 调用 Coze API
        let responseText: string;
        let intent: ParsedIntent | null = null;

        try {
            const response = await this.cozeService.chat(userInput);
            responseText = response.messages[0]?.content || '抱歉，我没有理解您的意思';
            intent = this.cozeService.parseIntent(responseText);
        } catch {
            // 模拟模式
            const result = this.simulateResponse(userInput);
            responseText = result.text;
            intent = result.intent;
        }

        // 如果解析出意图，执行任务
        let taskResult: TaskResult | undefined;
        if (intent) {
            this.addSystemMessage(`识别到意图: ${intent.action}`);
            taskResult = await this.taskDispatcher.dispatch(intent);
            
            if (taskResult.success) {
                responseText += `\n\n✅ ${taskResult.message}`;
            } else {
                responseText += `\n\n❌ ${taskResult.message}`;
            }
        }

        // 添加助手回复
        return this.addMessage('assistant', responseText, intent, taskResult);
    }

    /**
     * 注册节点
     */
    registerNode(node: NodeInfo): void {
        this.taskDispatcher.registerNode(node);
    }

    /**
     * 移除节点
     */
    unregisterNode(nodeId: string): void {
        this.taskDispatcher.unregisterNode(nodeId);
    }

    /**
     * 获取状态
     */
    getState(): AIControllerState {
        return {
            isConnected: this.isInitialized,
            messages: [...this.messages],
            onlineNodes: this.taskDispatcher.getOnlineNodeCount()
        };
    }

    /**
     * 清空消息历史
     */
    clearHistory(): void {
        this.messages = [];
        this.cozeService.resetConversation();
        this.addSystemMessage('对话历史已清空');
    }

    private addMessage(
        role: 'user' | 'assistant' | 'system',
        content: string,
        intent?: ParsedIntent | null,
        taskResult?: TaskResult
    ): ChatMessage {
        const message: ChatMessage = {
            id: `msg-${++this.messageCounter}`,
            role,
            content,
            timestamp: Date.now(),
            intent: intent || undefined,
            taskResult
        };
        this.messages.push(message);
        return message;
    }

    private addSystemMessage(content: string): void {
        this.addMessage('system', content);
    }

    private async loadConfig(configPath?: string): Promise<CozeConfig | null> {
        const paths = [
            configPath,
            path.join(process.cwd(), 'configs', 'coze-config.json'),
            path.join(__dirname, '..', '..', '..', 'configs', 'coze-config.json')
        ].filter(Boolean) as string[];

        for (const p of paths) {
            try {
                if (fs.existsSync(p)) {
                    const content = fs.readFileSync(p, 'utf-8');
                    const config = JSON.parse(content) as CozeConfig;
                    if (config.apiKey && config.apiKey !== 'YOUR_COZE_API_KEY') {
                        console.log('[AIController] Loaded config from:', p);
                        return config;
                    }
                }
            } catch {
                continue;
            }
        }
        return null;
    }

    private simulateResponse(input: string): { text: string; intent: ParsedIntent | null } {
        const lower = input.toLowerCase();

        if (lower.includes('起飞') || lower.includes('takeoff')) {
            return {
                text: '好的，我将命令无人机起飞。',
                intent: { action: 'takeoff', rawText: input }
            };
        }
        if (lower.includes('降落') || lower.includes('land')) {
            return {
                text: '收到，正在命令无人机降落。',
                intent: { action: 'land', rawText: input }
            };
        }
        if (lower.includes('移动') || lower.includes('飞到') || lower.includes('move')) {
            const coordMatch = input.match(/(\d+)[,\s，]+(\d+)[,\s，]+(\d+)/);
            if (coordMatch) {
                return {
                    text: `好的，正在移动到坐标 (${coordMatch[1]}, ${coordMatch[2]}, ${coordMatch[3]})`,
                    intent: {
                        action: 'move_to',
                        parameters: {
                            x: parseFloat(coordMatch[1]),
                            y: parseFloat(coordMatch[2]),
                            z: parseFloat(coordMatch[3])
                        },
                        rawText: input
                    }
                };
            }
        }
        if (lower.includes('编译') || lower.includes('build')) {
            return {
                text: '开始编译项目...',
                intent: { action: 'build', rawText: input }
            };
        }
        if (lower.includes('测试') || lower.includes('test')) {
            return {
                text: '开始运行测试...',
                intent: { action: 'test', rawText: input }
            };
        }
        if (lower.includes('节点') || lower.includes('状态')) {
            const nodes = this.taskDispatcher.getNodes();
            if (nodes.length === 0) {
                return {
                    text: '当前没有在线节点。',
                    intent: null
                };
            }
            const nodeList = nodes.map(n => `- ${n.nodeId} (${n.nodeType}): ${n.status}`).join('\n');
            return {
                text: `当前节点状态:\n${nodeList}`,
                intent: null
            };
        }

        return {
            text: '我是 Zho IDE 的 AI 助手。你可以让我控制无人机（起飞、降落、移动）或执行开发任务（编译、测试）。',
            intent: null
        };
    }
}
