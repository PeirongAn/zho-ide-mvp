/**
 * Ollama Connector - 本地 LLM 服务连接器
 */

import { injectable } from '@theia/core/shared/inversify';
import { BaseConnector } from './base-connector';
import {
    ConnectorType,
    Capability,
    Task,
    TaskResult,
    HealthCheckResult,
    ConnectorConfig
} from './types';

/**
 * Ollama API 响应类型
 */
interface OllamaModel {
    name: string;
    size: number;
    digest: string;
    modified_at: string;
}

interface OllamaGenerateResponse {
    model: string;
    response: string;
    done: boolean;
    context?: number[];
    total_duration?: number;
    load_duration?: number;
    eval_count?: number;
    eval_duration?: number;
}

interface OllamaChatMessage {
    role: 'system' | 'user' | 'assistant';
    content: string;
}

interface OllamaChatResponse {
    model: string;
    message: OllamaChatMessage;
    done: boolean;
}

/**
 * Ollama 本地 LLM 连接器
 */
@injectable()
export class OllamaConnector extends BaseConnector {
    
    readonly id = 'ollama-local';
    readonly type: ConnectorType = 'ollama';
    readonly name = 'Ollama';
    readonly description = '本地 LLM 推理服务';
    
    readonly capabilities: Capability[] = [
        {
            id: 'text-generation',
            name: '文本生成',
            taskTypes: ['ai.generate', 'ai.complete'],
            priority: 10,
            description: '生成文本内容'
        },
        {
            id: 'chat',
            name: '对话',
            taskTypes: ['ai.chat', 'ai.conversation'],
            priority: 10,
            description: '多轮对话'
        },
        {
            id: 'intent-parse',
            name: '意图解析',
            taskTypes: ['ai.intent', 'ai.parse'],
            priority: 8,
            description: '解析用户意图'
        },
        {
            id: 'embedding',
            name: '文本嵌入',
            taskTypes: ['ai.embedding'],
            priority: 7,
            description: '生成文本向量'
        }
    ];

    // Ollama 配置
    private ollamaHost = 'localhost';
    private ollamaPort = 11434;
    private defaultModel = 'qwen2.5:3b';
    
    // 可用模型缓存
    private availableModels: OllamaModel[] = [];

    constructor(config?: Partial<ConnectorConfig>) {
        super(config);
    }

    /**
     * 配置 Ollama 地址
     */
    setEndpoint(host: string, port: number): void {
        this.ollamaHost = host;
        this.ollamaPort = port;
    }

    /**
     * 设置默认模型
     */
    setDefaultModel(model: string): void {
        this.defaultModel = model;
    }

    /**
     * 获取 Ollama API URL
     */
    getApiUrl(): string {
        return `http://${this.ollamaHost}:${this.ollamaPort}`;
    }

    /**
     * 获取可用模型列表
     */
    getAvailableModels(): OllamaModel[] {
        return this.availableModels;
    }

    // ===== 连接管理 =====
    
    protected async doConnect(): Promise<void> {
        const result = await this.doHealthCheck();
        if (!result.healthy) {
            throw new Error('Failed to connect to Ollama');
        }
        
        // 获取可用模型列表
        await this.refreshModels();
        
        console.log(`[${this.name}] Connected, ${this.availableModels.length} models available`);
    }

    protected async doDisconnect(): Promise<void> {
        this.availableModels = [];
        console.log(`[${this.name}] Disconnected`);
    }

    protected async doHealthCheck(): Promise<HealthCheckResult> {
        try {
            const response = await fetch(`${this.getApiUrl()}/api/tags`, {
                method: 'GET'
            });
            
            if (response.ok) {
                const data = await response.json();
                const models = data.models || [];
                
                return {
                    healthy: true,
                    latencyMs: 0,
                    message: `${models.length} models available`,
                    details: { modelCount: models.length }
                };
            } else {
                return {
                    healthy: false,
                    latencyMs: 0,
                    message: `HTTP ${response.status}: ${response.statusText}`
                };
            }
        } catch (error) {
            return {
                healthy: false,
                latencyMs: 0,
                message: error instanceof Error ? error.message : String(error)
            };
        }
    }

    // ===== 模型管理 =====
    
    private async refreshModels(): Promise<void> {
        try {
            const response = await fetch(`${this.getApiUrl()}/api/tags`);
            if (response.ok) {
                const data = await response.json();
                this.availableModels = data.models || [];
            }
        } catch (error) {
            console.error(`[${this.name}] Failed to refresh models:`, error);
        }
    }

    // ===== 任务执行 =====
    
    protected async doExecute(task: Task): Promise<Omit<TaskResult, 'taskId' | 'startedAt' | 'completedAt' | 'durationMs'>> {
        switch (task.type) {
            case 'ai.generate':
            case 'ai.complete':
                return this.executeGenerate(task);
            case 'ai.chat':
            case 'ai.conversation':
                return this.executeChat(task);
            case 'ai.intent':
            case 'ai.parse':
                return this.executeIntentParse(task);
            case 'ai.embedding':
                return this.executeEmbedding(task);
            default:
                return {
                    status: 'failed',
                    success: false,
                    error: `Unknown task type: ${task.type}`
                };
        }
    }

    protected async doCancel(taskId: string): Promise<void> {
        // Ollama API 调用是同步的，无法取消正在进行的请求
        console.warn(`[${this.name}] Task cancellation not supported`);
    }

    // ===== API 调用 =====
    
    /**
     * 生成文本
     */
    private async executeGenerate(task: Task): Promise<Omit<TaskResult, 'taskId' | 'startedAt' | 'completedAt' | 'durationMs'>> {
        const { prompt, model, options } = task.params;
        
        if (!prompt) {
            return {
                status: 'failed',
                success: false,
                error: 'prompt is required'
            };
        }

        try {
            const response = await fetch(`${this.getApiUrl()}/api/generate`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    model: model || this.defaultModel,
                    prompt,
                    stream: false,
                    options: options || {}
                })
            });

            if (!response.ok) {
                throw new Error(`HTTP ${response.status}: ${response.statusText}`);
            }

            const data: OllamaGenerateResponse = await response.json();
            
            return {
                status: 'completed',
                success: true,
                data: {
                    response: data.response,
                    model: data.model,
                    evalCount: data.eval_count,
                    totalDuration: data.total_duration
                }
            };
        } catch (error) {
            return {
                status: 'failed',
                success: false,
                error: String(error)
            };
        }
    }

    /**
     * 对话
     */
    private async executeChat(task: Task): Promise<Omit<TaskResult, 'taskId' | 'startedAt' | 'completedAt' | 'durationMs'>> {
        const { messages, model, options } = task.params;
        
        if (!messages || !Array.isArray(messages)) {
            return {
                status: 'failed',
                success: false,
                error: 'messages array is required'
            };
        }

        try {
            const response = await fetch(`${this.getApiUrl()}/api/chat`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    model: model || this.defaultModel,
                    messages,
                    stream: false,
                    options: options || {}
                })
            });

            if (!response.ok) {
                throw new Error(`HTTP ${response.status}: ${response.statusText}`);
            }

            const data: OllamaChatResponse = await response.json();
            
            return {
                status: 'completed',
                success: true,
                data: {
                    message: data.message,
                    model: data.model
                }
            };
        } catch (error) {
            return {
                status: 'failed',
                success: false,
                error: String(error)
            };
        }
    }

    /**
     * 意图解析
     */
    private async executeIntentParse(task: Task): Promise<Omit<TaskResult, 'taskId' | 'startedAt' | 'completedAt' | 'durationMs'>> {
        const { text, model } = task.params;
        
        if (!text) {
            return {
                status: 'failed',
                success: false,
                error: 'text is required'
            };
        }

        const systemPrompt = `你是一个意图解析助手。分析用户输入，返回 JSON 格式的意图：
{
  "action": "动作类型，如 uav.takeoff, uav.move, scene.weather 等",
  "target": "目标对象ID（如有）",
  "params": { "参数键值对" },
  "confidence": 0.0-1.0
}
只返回 JSON，不要其他内容。`;

        try {
            const response = await fetch(`${this.getApiUrl()}/api/chat`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    model: model || this.defaultModel,
                    messages: [
                        { role: 'system', content: systemPrompt },
                        { role: 'user', content: text }
                    ],
                    stream: false,
                    options: { temperature: 0.1 }
                })
            });

            if (!response.ok) {
                throw new Error(`HTTP ${response.status}: ${response.statusText}`);
            }

            const data: OllamaChatResponse = await response.json();
            
            // 尝试解析 JSON
            let intent;
            try {
                intent = JSON.parse(data.message.content);
            } catch {
                intent = {
                    action: 'unknown',
                    confidence: 0,
                    rawResponse: data.message.content
                };
            }
            
            return {
                status: 'completed',
                success: true,
                data: { intent }
            };
        } catch (error) {
            return {
                status: 'failed',
                success: false,
                error: String(error)
            };
        }
    }

    /**
     * 文本嵌入
     */
    private async executeEmbedding(task: Task): Promise<Omit<TaskResult, 'taskId' | 'startedAt' | 'completedAt' | 'durationMs'>> {
        const { text, model } = task.params;
        
        if (!text) {
            return {
                status: 'failed',
                success: false,
                error: 'text is required'
            };
        }

        try {
            const response = await fetch(`${this.getApiUrl()}/api/embeddings`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    model: model || 'nomic-embed-text',
                    prompt: text
                })
            });

            if (!response.ok) {
                throw new Error(`HTTP ${response.status}: ${response.statusText}`);
            }

            const data = await response.json();
            
            return {
                status: 'completed',
                success: true,
                data: {
                    embedding: data.embedding,
                    dimensions: data.embedding?.length || 0
                }
            };
        } catch (error) {
            return {
                status: 'failed',
                success: false,
                error: String(error)
            };
        }
    }
}
