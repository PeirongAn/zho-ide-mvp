/**
 * CozeLlmAdapter — 通过 Coze LLM 工作流提供 LLM 推理能力
 *
 * 支持两种模式（自动切换）：
 *  1. 本地 Coze Runtime（localhost:8888）— 如果配置了 agentLlmWorkflowId 且 Runtime 可用
 *  2. Coze Cloud API（api.coze.cn）— 如果配置了 cloud.agentLlmWorkflowId
 *
 * 优先级：本地 > Cloud。本地不可用时自动降级到 Cloud。
 */

import * as fs from 'fs';
import * as path from 'path';

export interface CozeWorkflowRunResponse {
    code: number;
    msg: string;
    data: {
        execute_id: string;
        output: string;
        execute_status: string;
    };
}

export interface LlmQueryOptions {
    temperature?: number;
    maxRetries?: number;
}

export interface CozeWorkflowClientLike {
    getConfig(): { agentLlmWorkflowId: string; [k: string]: unknown };
    runWorkflow(workflowId: string, parameters: Record<string, any>): Promise<CozeWorkflowRunResponse>;
    isAvailable(): Promise<boolean>;
}

interface CloudConfig {
    apiKey: string;
    botId: string;
    baseUrl: string;
    agentLlmWorkflowId: string;
}

export class CozeLlmAdapter {
    private cloudConfig: CloudConfig | null = null;
    private fetchModule: typeof fetch | null = null;

    constructor(private cozeClient: CozeWorkflowClientLike) {
        this.loadCloudConfig();
    }

    private loadCloudConfig(): void {
        const candidates = [
            path.resolve(process.cwd(), 'configs', 'coze-config.json'),
            path.resolve(__dirname, '..', '..', '..', '..', '..', 'configs', 'coze-config.json'),
            path.resolve(__dirname, '..', '..', '..', '..', 'configs', 'coze-config.json'),
        ];
        for (const configPath of candidates) {
            try {
                if (fs.existsSync(configPath)) {
                    const raw = fs.readFileSync(configPath, 'utf-8');
                    const json = JSON.parse(raw);
                    if (json.cloud?.apiKey && json.cloud?.agentLlmWorkflowId) {
                        this.cloudConfig = {
                            apiKey: json.cloud.apiKey,
                            botId: json.cloud.botId || '',
                            baseUrl: json.cloud.baseUrl || 'https://api.coze.cn/v3',
                            agentLlmWorkflowId: json.cloud.agentLlmWorkflowId,
                        };
                        console.log(`[CozeLlmAdapter] Cloud config loaded: workflowId=${this.cloudConfig.agentLlmWorkflowId}`);
                    }
                    return;
                }
            } catch { /* ignore */ }
        }
    }

    private get localWorkflowId(): string {
        return this.cozeClient.getConfig().agentLlmWorkflowId;
    }

    async isReady(): Promise<boolean> {
        if (this.localWorkflowId) {
            const localOk = await this.cozeClient.isAvailable();
            if (localOk) return true;
        }
        return this.cloudConfig !== null && !!this.cloudConfig.agentLlmWorkflowId;
    }

    async query(systemPrompt: string, userMessage: string, options?: LlmQueryOptions): Promise<string> {
        const maxRetries = options?.maxRetries ?? 2;
        let lastError: Error | undefined;

        // 决定使用哪个通道
        const useLocal = this.localWorkflowId && await this.cozeClient.isAvailable();

        for (let attempt = 0; attempt <= maxRetries; attempt++) {
            try {
                let output: string;
                if (useLocal) {
                    output = await this.queryLocal(systemPrompt, userMessage, options);
                } else if (this.cloudConfig?.agentLlmWorkflowId) {
                    output = await this.queryCloud(systemPrompt, userMessage, options);
                } else {
                    throw new Error('[CozeLlmAdapter] No LLM workflow configured (neither local nor cloud)');
                }
                return output;
            } catch (err) {
                lastError = err instanceof Error ? err : new Error(String(err));
                console.warn(`[CozeLlmAdapter] Attempt ${attempt + 1} failed:`, lastError.message);
                if (attempt < maxRetries) {
                    await this.sleep(500 * (attempt + 1));
                }
            }
        }

        throw lastError ?? new Error('[CozeLlmAdapter] Query failed after retries');
    }

    async queryJSON<T = unknown>(systemPrompt: string, userMessage: string, options?: LlmQueryOptions): Promise<T> {
        const raw = await this.query(systemPrompt, userMessage, {
            ...options,
            temperature: options?.temperature ?? 0.1,
        });

        const cleaned = this.extractJSON(raw);
        try {
            return JSON.parse(cleaned) as T;
        } catch (err) {
            throw new Error(`[CozeLlmAdapter] Failed to parse LLM JSON output: ${(err as Error).message}\nRaw: ${raw.slice(0, 500)}`);
        }
    }

    /**
     * 通过本地 Coze Runtime 调用 LLM 工作流
     */
    private async queryLocal(systemPrompt: string, userMessage: string, options?: LlmQueryOptions): Promise<string> {
        const resp = await this.cozeClient.runWorkflow(this.localWorkflowId, {
            system_prompt: systemPrompt,
            input: userMessage,
            temperature: String(options?.temperature ?? 0.3),
        });
        if (resp.code !== 0 && resp.code !== undefined) {
            throw new Error(`Coze local LLM error: code=${resp.code}, msg=${resp.msg}`);
        }
        // Coze API returns data as JSON string or object depending on version
        let data: any = resp.data;
        if (typeof data === 'string') {
            try { data = JSON.parse(data); } catch { return data as string; }
        }
        return data.output ?? (typeof data === 'string' ? data : JSON.stringify(data));
    }

    /**
     * 通过 Coze Cloud API 调用 LLM 工作流
     * API: POST https://api.coze.cn/v1/workflow/run
     */
    private async queryCloud(systemPrompt: string, userMessage: string, options?: LlmQueryOptions): Promise<string> {
        if (!this.cloudConfig) {
            throw new Error('[CozeLlmAdapter] Cloud config not loaded');
        }

        const fetchFn = await this.getFetch();
        const baseUrl = this.cloudConfig.baseUrl.replace(/\/v3\/?$/, '');
        const url = `${baseUrl}/v1/workflow/run`;

        const stringParams: Record<string, string> = {
            system_prompt: systemPrompt,
            user_message: userMessage,
            temperature: String(options?.temperature ?? 0.3),
        };

        const body: Record<string, any> = {
            workflow_id: this.cloudConfig.agentLlmWorkflowId,
            parameters: stringParams,
            is_async: false,
        };
        if (this.cloudConfig.botId) {
            body.bot_id = this.cloudConfig.botId;
        }

        console.log(`[CozeLlmAdapter] Cloud POST ${url}, workflow_id=${this.cloudConfig.agentLlmWorkflowId}`);

        const response = await fetchFn(url, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${this.cloudConfig.apiKey}`,
            },
            body: JSON.stringify(body),
        });

        const text = await response.text();
        if (!response.ok) {
            throw new Error(`Coze Cloud API error: ${response.status} ${response.statusText} – ${text.slice(0, 300)}`);
        }

        const result = JSON.parse(text) as CozeWorkflowRunResponse;
        if (result.code !== 0 && result.code !== undefined) {
            throw new Error(`Coze Cloud workflow error: code=${result.code}, msg=${result.msg}`);
        }

        let data: any = result.data;
        if (typeof data === 'string') {
            try { data = JSON.parse(data); } catch { return data as string; }
        }
        return data.output ?? (typeof data === 'string' ? data : JSON.stringify(data));
    }

    private extractJSON(raw: string): string {
        const trimmed = raw.trim();
        const fenceMatch = trimmed.match(/```(?:json)?\s*\n?([\s\S]*?)\n?```/);
        if (fenceMatch) {
            return fenceMatch[1].trim();
        }
        const firstBrace = trimmed.indexOf('{');
        const lastBrace = trimmed.lastIndexOf('}');
        const firstBracket = trimmed.indexOf('[');
        const lastBracket = trimmed.lastIndexOf(']');
        if (firstBrace !== -1 && lastBrace > firstBrace) {
            if (firstBracket === -1 || firstBrace < firstBracket) {
                return trimmed.slice(firstBrace, lastBrace + 1);
            }
        }
        if (firstBracket !== -1 && lastBracket > firstBracket) {
            return trimmed.slice(firstBracket, lastBracket + 1);
        }
        return trimmed;
    }

    private async getFetch(): Promise<typeof fetch> {
        if (this.fetchModule) return this.fetchModule;
        try {
            const module = await import('node-fetch');
            this.fetchModule = module.default as unknown as typeof fetch;
            return this.fetchModule;
        } catch {
            if (typeof fetch !== 'undefined') {
                this.fetchModule = fetch;
                return this.fetchModule;
            }
            throw new Error('No fetch implementation available');
        }
    }

    private sleep(ms: number): Promise<void> {
        return new Promise(resolve => setTimeout(resolve, ms));
    }
}
