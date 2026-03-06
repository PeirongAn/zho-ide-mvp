/**
 * Coze Workflow Client
 *
 * 封装对本地 Coze Runtime API 的调用:
 * - 同步执行工作流 (POST /v1/workflow/run)
 * - 流式执行工作流 (POST /v1/workflow/stream_run)
 * - 恢复暂停工作流 (POST /v1/workflow/resume)
 */

import { injectable, postConstruct } from '@theia/core/shared/inversify';
import * as fs from 'fs';
import * as path from 'path';
import {
    CozeConfig,
    DEFAULT_COZE_CONFIG,
    CozeWorkflowRunResponse,
    CozeSSEEvent,
} from '../common/coze-protocol';

@injectable()
export class CozeWorkflowClient {

    protected config: CozeConfig = { ...DEFAULT_COZE_CONFIG };
    protected fetchModule: typeof fetch | null = null;

    @postConstruct()
    protected init(): void {
        this.loadConfigFromFile();
    }

    /**
     * 从 configs/coze-config.json 加载运行时配置（无需重新编译）
     */
    protected loadConfigFromFile(): void {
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
                    const merged: Partial<CozeConfig> = {};
                    if (json.runtimeUrl) merged.runtimeUrl = json.runtimeUrl;
                    if (json.token) merged.token = json.token;
                    if (json.spaceId) merged.spaceId = json.spaceId;
                    if (json.botId) merged.botId = json.botId;
                    if (json.planWorkflowId) merged.planWorkflowId = json.planWorkflowId;
                    if (json.perfWorkflowId) merged.perfWorkflowId = json.perfWorkflowId;
                    if (json.pathPlanningWorkflowId) merged.pathPlanningWorkflowId = json.pathPlanningWorkflowId;
                    if (json.approvalDecisionWorkflowId) merged.approvalDecisionWorkflowId = json.approvalDecisionWorkflowId;
                    if (json.agentLlmWorkflowId) merged.agentLlmWorkflowId = json.agentLlmWorkflowId;
                    this.config = { ...this.config, ...merged };
                    console.log(`[CozeClient] Loaded config from ${configPath} (runtimeUrl=${this.config.runtimeUrl})`);
                    return;
                }
            } catch (err) {
                console.warn(`[CozeClient] Failed to load config from ${configPath}:`, err);
            }
        }
        console.log('[CozeClient] No config file found, using defaults');
    }

    setConfig(config: Partial<CozeConfig>): void {
        this.config = { ...this.config, ...config };
    }

    getConfig(): CozeConfig {
        return { ...this.config };
    }

    /**
     * 健康检查 — 尝试访问 Coze Studio 首页确认服务可达
     */
    async isAvailable(): Promise<boolean> {
        try {
            const fetchFn = await this.getFetch();
            const res = await fetchFn(`${this.config.runtimeUrl}/`, {
                method: 'GET',
                signal: AbortSignal.timeout(3000),
            });
            return res.ok;
        } catch {
            return false;
        }
    }

    /**
     * 同步执行工作流
     */
    async runWorkflow(
        workflowId: string,
        parameters: Record<string, any>
    ): Promise<CozeWorkflowRunResponse> {
        const fetchFn = await this.getFetch();

        const stringParams: Record<string, string> = {};
        for (const [k, v] of Object.entries(parameters)) {
            stringParams[k] = typeof v === 'string' ? v : JSON.stringify(v);
        }

        const body: Record<string, any> = {
            workflow_id: workflowId,
            parameters: stringParams,
            is_async: false,
        };
        if (this.config.botId) {
            body.bot_id = this.config.botId;
        }

        const url = `${this.config.runtimeUrl}/v1/workflow/run`;
        console.log(`[CozeClient] POST ${url}`, JSON.stringify(body));

        const response = await fetchFn(url, {
            method: 'POST',
            headers: this.getHeaders(),
            body: JSON.stringify(body),
        });

        const text = await response.text();
        console.log(`[CozeClient] Response ${response.status}: ${text}`);

        if (!response.ok) {
            throw new Error(`Coze API error: ${response.status} ${response.statusText} – ${text}`);
        }

        return JSON.parse(text) as CozeWorkflowRunResponse;
    }

    /**
     * 流式执行工作流（SSE）
     *
     * 返回事件迭代器，支持 interrupt 暂停
     */
    async streamWorkflow(
        workflowId: string,
        parameters: Record<string, any>,
        onEvent: (event: CozeSSEEvent) => void
    ): Promise<{ executeId: string; interrupted: boolean; interruptData?: any }> {
        const fetchFn = await this.getFetch();

        const response = await fetchFn(`${this.config.runtimeUrl}/v1/workflow/stream_run`, {
            method: 'POST',
            headers: this.getHeaders(),
            body: JSON.stringify({
                workflow_id: workflowId,
                parameters,
            }),
        });

        if (!response.ok) {
            throw new Error(`Coze stream API error: ${response.status}`);
        }

        return this.parseSSEStream(response, onEvent);
    }

    /**
     * 恢复暂停的工作流（Decision Gate 审批后）
     */
    async resumeWorkflow(
        workflowId: string,
        executeId: string,
        decision: 'APPROVE' | 'MODIFY' | 'REJECT',
        operator: string,
        reason?: string,
        modifiedParams?: Record<string, any>,
        onEvent?: (event: CozeSSEEvent) => void
    ): Promise<{ executeId: string; interrupted: boolean }> {
        const fetchFn = await this.getFetch();

        const response = await fetchFn(`${this.config.runtimeUrl}/v1/workflow/resume`, {
            method: 'POST',
            headers: this.getHeaders(),
            body: JSON.stringify({
                workflow_id: workflowId,
                execute_id: executeId,
                interrupt_type: 'question',
                parameters: {
                    decision,
                    operator,
                    reason: reason || '',
                    modified_params: modifiedParams || {},
                },
            }),
        });

        if (!response.ok) {
            throw new Error(`Coze resume API error: ${response.status}`);
        }

        if (onEvent) {
            return this.parseSSEStream(response, onEvent);
        }

        const result = await response.json() as CozeWorkflowRunResponse;
        return {
            executeId: result.data.execute_id,
            interrupted: result.data.execute_status === 'Suspended',
        };
    }

    /**
     * 执行 Plan Mode 工作流 — 便捷方法
     */
    async runPlanWorkflow(
        input: string,
        onEvent: (event: CozeSSEEvent) => void
    ): Promise<{ executeId: string; interrupted: boolean; interruptData?: any }> {
        return this.streamWorkflow(
            this.config.planWorkflowId,
            { input, timestamp: Date.now() },
            onEvent
        );
    }

    /**
     * 执行绩效生成工作流 — 便捷方法
     */
    async runPerfWorkflow(
        taskDescription: string,
        entities: string[]
    ): Promise<CozeWorkflowRunResponse> {
        return this.runWorkflow(this.config.perfWorkflowId, {
            task_description: taskDescription,
            entities,
            timestamp: Date.now(),
        });
    }

    // ===== 内部方法 =====

    protected getHeaders(): Record<string, string> {
        return {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${this.config.token}`,
        };
    }

    protected async parseSSEStream(
        response: Response,
        onEvent: (event: CozeSSEEvent) => void
    ): Promise<{ executeId: string; interrupted: boolean; interruptData?: any }> {
        let executeId = '';
        let interrupted = false;
        let interruptData: any = undefined;

        const text = await response.text();
        const lines = text.split('\n');

        let currentEvent = '';
        let currentData = '';

        for (const line of lines) {
            if (line.startsWith('event: ')) {
                currentEvent = line.slice(7).trim();
            } else if (line.startsWith('data: ')) {
                currentData = line.slice(6).trim();
            } else if (line.trim() === '' && currentEvent && currentData) {
                try {
                    const parsedData = JSON.parse(currentData);
                    const sseEvent: CozeSSEEvent = {
                        event: currentEvent as CozeSSEEvent['event'],
                        data: parsedData,
                    };

                    onEvent(sseEvent);

                    if (currentEvent === 'interrupt') {
                        interrupted = true;
                        interruptData = parsedData;
                    }

                    if (currentEvent === 'workflow_complete' && parsedData.execute_id) {
                        executeId = parsedData.execute_id;
                    }

                    if (parsedData.execute_id) {
                        executeId = parsedData.execute_id;
                    }
                } catch {
                    console.warn('[CozeClient] Failed to parse SSE data:', currentData);
                }

                currentEvent = '';
                currentData = '';
            }
        }

        return { executeId, interrupted, interruptData };
    }

    protected async getFetch(): Promise<typeof fetch> {
        if (this.fetchModule) {
            return this.fetchModule;
        }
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
}
