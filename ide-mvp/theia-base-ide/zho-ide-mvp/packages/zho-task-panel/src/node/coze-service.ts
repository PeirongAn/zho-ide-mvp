/**
 * Coze AI 服务 - 对接 Coze API
 */

import { injectable } from '@theia/core/shared/inversify';

export interface CozeConfig {
    apiKey: string;
    botId: string;
    baseUrl: string;
}

export interface CozeMessage {
    role: 'user' | 'assistant';
    content: string;
    type?: string;
}

export interface CozeResponse {
    messages: CozeMessage[];
    conversationId: string;
    code?: number;
    msg?: string;
}

export interface ParsedIntent {
    action: string;
    target?: string;
    parameters?: Record<string, unknown>;
    rawText: string;
}

@injectable()
export class CozeService {
    private config: CozeConfig | null = null;
    private conversationId: string | null = null;

    /**
     * 初始化配置
     */
    initialize(config: CozeConfig): void {
        this.config = config;
        console.log('[CozeService] Initialized with bot:', config.botId);
    }

    /**
     * 发送消息给 Coze
     */
    async chat(message: string): Promise<CozeResponse> {
        if (!this.config) {
            throw new Error('CozeService not initialized');
        }

        const url = `${this.config.baseUrl}/chat`;
        
        const body = {
            bot_id: this.config.botId,
            user_id: 'zho-ide-user',
            stream: false,
            auto_save_history: true,
            additional_messages: [
                {
                    role: 'user',
                    content: message,
                    content_type: 'text'
                }
            ]
        };

        if (this.conversationId) {
            (body as any).conversation_id = this.conversationId;
        }

        try {
            // 动态导入 node-fetch
            const fetch = await this.getFetch();
            
            const response = await fetch(url, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${this.config.apiKey}`
                },
                body: JSON.stringify(body)
            });

            const data = await response.json() as any;

            if (data.code !== 0) {
                console.error('[CozeService] API error:', data.msg);
                return {
                    messages: [{
                        role: 'assistant',
                        content: `API 错误: ${data.msg || '未知错误'}`
                    }],
                    conversationId: this.conversationId || '',
                    code: data.code,
                    msg: data.msg
                };
            }

            // 保存会话 ID
            if (data.data?.conversation_id) {
                this.conversationId = data.data.conversation_id;
            }

            // 提取助手回复
            const messages: CozeMessage[] = [];
            if (data.data?.messages) {
                for (const msg of data.data.messages) {
                    if (msg.role === 'assistant' && msg.type === 'answer') {
                        messages.push({
                            role: 'assistant',
                            content: msg.content,
                            type: msg.type
                        });
                    }
                }
            }

            return {
                messages,
                conversationId: this.conversationId || ''
            };
        } catch (error) {
            console.error('[CozeService] Request failed:', error);
            return {
                messages: [{
                    role: 'assistant',
                    content: `请求失败: ${error instanceof Error ? error.message : '网络错误'}`
                }],
                conversationId: this.conversationId || ''
            };
        }
    }

    /**
     * 解析意图
     */
    parseIntent(response: string): ParsedIntent | null {
        // 尝试解析 JSON 格式的意图
        try {
            const jsonMatch = response.match(/```json\s*([\s\S]*?)\s*```/);
            if (jsonMatch) {
                const parsed = JSON.parse(jsonMatch[1]);
                return {
                    action: parsed.action || 'unknown',
                    target: parsed.target,
                    parameters: parsed.parameters,
                    rawText: response
                };
            }
        } catch {
            // 不是 JSON 格式
        }

        // 关键词匹配
        const lowerResponse = response.toLowerCase();
        
        if (lowerResponse.includes('起飞') || lowerResponse.includes('takeoff')) {
            return { action: 'takeoff', rawText: response };
        }
        if (lowerResponse.includes('降落') || lowerResponse.includes('land')) {
            return { action: 'land', rawText: response };
        }
        if (lowerResponse.includes('移动') || lowerResponse.includes('move')) {
            const coordMatch = response.match(/(\d+)[,\s]+(\d+)[,\s]+(\d+)/);
            if (coordMatch) {
                return {
                    action: 'move_to',
                    parameters: {
                        x: parseFloat(coordMatch[1]),
                        y: parseFloat(coordMatch[2]),
                        z: parseFloat(coordMatch[3])
                    },
                    rawText: response
                };
            }
        }
        if (lowerResponse.includes('编译') || lowerResponse.includes('build')) {
            return { action: 'build', rawText: response };
        }
        if (lowerResponse.includes('测试') || lowerResponse.includes('test')) {
            return { action: 'test', rawText: response };
        }

        return null;
    }

    /**
     * 重置会话
     */
    resetConversation(): void {
        this.conversationId = null;
        console.log('[CozeService] Conversation reset');
    }

    private async getFetch(): Promise<typeof fetch> {
        // 在 Node.js 环境中使用 node-fetch
        if (typeof fetch === 'undefined') {
            const nodeFetch = await import('node-fetch');
            return nodeFetch.default as unknown as typeof fetch;
        }
        return fetch;
    }
}
