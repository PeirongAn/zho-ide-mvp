/**
 * WorkflowCatalogService — Zenoh 驱动的工作流目录
 *
 * 统一管理所有工作流来源：
 *   1. 本地设计器（right-workflow）保存的工作流
 *   2. 从 Coze 同步拉取的工作流
 *   3. Agent 动态生成的工作流
 *   4. 配置文件预置的工作流
 *
 * 通过 Zenoh Pub/Sub 保持分布式一致性，
 * 同时为 AgentCore 提供查询/匹配接口。
 */

import * as fs from 'fs';
import * as path from 'path';
import { Emitter, Event } from '@theia/core';
import { ZenohClient } from '../zenoh/client';
import {
    WorkflowZenohTopics,
    ZenohWorkflowEntry,
    WorkflowCatalogMessage,
    WorkflowRegisterMessage,
    WorkflowUnregisterMessage,
    WorkflowCozeSyncMessage,
    AgentWorkflowSelectMessage,
    AgentExecutionEventMessage,
    AgentExecutionCompleteMessage,
} from '../common/workflow-zenoh-protocol';

export interface CozePullConfig {
    studioUrl: string;
    token: string;
    spaceId: string;
    /** true = use public /v1/workflows cloud API; false = use internal /api/workflow_api/ studio API */
    useCloudApi: boolean;
    /** Coze Studio login credentials for session-based internal API */
    email?: string;
    password?: string;
}

export class WorkflowCatalogService {
    private catalog = new Map<string, ZenohWorkflowEntry>();
    private zenohClient: ZenohClient;
    private zenohReady = false;
    private persistPath: string;
    private cozePullConfig: CozePullConfig | null = null;
    private cozeSyncTimer?: NodeJS.Timeout;
    /**
     * When true, periodically calls Coze Studio/Cloud workflow_list (etc.).
     * Opt-in via coze-config.json `"pullWorkflowCatalog": true` — default off so missing local Studio does not spam logs.
     */
    private cozeWorkflowCatalogPullEnabled = false;

    private readonly onCatalogChangedEmitter = new Emitter<ZenohWorkflowEntry[]>();
    readonly onCatalogChanged: Event<ZenohWorkflowEntry[]> = this.onCatalogChangedEmitter.event;

    private readonly onWorkflowSelectedEmitter = new Emitter<AgentWorkflowSelectMessage>();
    readonly onWorkflowSelected: Event<AgentWorkflowSelectMessage> = this.onWorkflowSelectedEmitter.event;

    private readonly onExecutionEventEmitter = new Emitter<AgentExecutionEventMessage>();
    readonly onExecutionEvent: Event<AgentExecutionEventMessage> = this.onExecutionEventEmitter.event;

    private readonly onExecutionCompleteEmitter = new Emitter<AgentExecutionCompleteMessage>();
    readonly onExecutionComplete: Event<AgentExecutionCompleteMessage> = this.onExecutionCompleteEmitter.event;

    constructor(zenohClient: ZenohClient, persistDir?: string) {
        this.zenohClient = zenohClient;
        const dir = persistDir || path.resolve(process.cwd(), 'configs');
        this.persistPath = path.join(dir, 'workflow-catalog.json');
        this.loadFromDisk();
        this.loadCozePullConfig();
    }

    async start(): Promise<void> {
        this.zenohReady = this.zenohClient.isConnected();
        if (!this.zenohReady) {
            console.log('[WorkflowCatalog] Zenoh not connected, operating in local-only mode');
        } else {
            await this.setupSubscriptions();
            console.log('[WorkflowCatalog] Started with Zenoh subscriptions');
        }

        if (this.cozeWorkflowCatalogPullEnabled) {
            this.pullFromCoze().catch(err => {
                console.warn('[WorkflowCatalog] Initial Coze pull failed:', err);
            });
            this.cozeSyncTimer = setInterval(() => {
                this.pullFromCoze().catch(err => {
                    console.warn('[WorkflowCatalog] Periodic Coze pull failed:', err);
                });
            }, 5 * 60 * 1000);
        } else if (this.cozePullConfig) {
            console.log(
                '[WorkflowCatalog] Coze workflow catalog sync is off (Studio workflow_list etc. not called). ' +
                    'Set "pullWorkflowCatalog": true in coze-config.json when the API is available.'
            );
        }
    }

    // ============ 持久化 ============

    private loadFromDisk(): void {
        try {
            if (fs.existsSync(this.persistPath)) {
                const raw = fs.readFileSync(this.persistPath, 'utf-8');
                const entries: ZenohWorkflowEntry[] = JSON.parse(raw);
                for (const entry of entries) {
                    this.catalog.set(entry.id, entry);
                }
                console.log(`[WorkflowCatalog] Loaded ${entries.length} workflows from ${this.persistPath}`);
            }
        } catch (err) {
            console.warn('[WorkflowCatalog] Failed to load from disk:', err);
        }
    }

    private saveToDisk(): void {
        try {
            const dir = path.dirname(this.persistPath);
            if (!fs.existsSync(dir)) {
                fs.mkdirSync(dir, { recursive: true });
            }
            const entries = this.getAll();
            fs.writeFileSync(this.persistPath, JSON.stringify(entries, null, 2), 'utf-8');
        } catch (err) {
            console.warn('[WorkflowCatalog] Failed to save to disk:', err);
        }
    }

    // ============ Coze 拉取 ============

    private loadCozePullConfig(): void {
        const candidates = [
            path.resolve(process.cwd(), 'configs', 'coze-config.json'),
            path.resolve(__dirname, '..', '..', '..', '..', '..', 'configs', 'coze-config.json'),
            path.resolve(__dirname, '..', '..', '..', '..', 'configs', 'coze-config.json'),
            path.resolve(__dirname, '..', '..', 'configs', 'coze-config.json'),
        ];
        for (const configPath of candidates) {
            try {
                if (fs.existsSync(configPath)) {
                    const json = JSON.parse(fs.readFileSync(configPath, 'utf-8'));
                    const spaceId = json.cloud?.spaceId || json.spaceId || '';

                    if (json.runtimeUrl && spaceId) {
                        const hasLogin = !!(json.email && json.password);
                        this.cozePullConfig = {
                            studioUrl: json.runtimeUrl,
                            token: json.token || '',
                            spaceId,
                            useCloudApi: !hasLogin,
                            email: json.email,
                            password: json.password,
                        };
                        this.cozeWorkflowCatalogPullEnabled = json.pullWorkflowCatalog === true;
                        console.log(`[WorkflowCatalog] Coze Studio config: ${json.runtimeUrl}, spaceId=${spaceId}, auth=${hasLogin ? 'session' : 'token'}`);
                    } else if (json.cloud?.apiKey && spaceId) {
                        const baseUrl = (json.cloud.baseUrl || 'https://api.coze.cn/v3').replace(/\/v3\/?$/, '');
                        this.cozePullConfig = {
                            studioUrl: baseUrl,
                            token: json.cloud.apiKey,
                            spaceId,
                            useCloudApi: true,
                        };
                        this.cozeWorkflowCatalogPullEnabled = json.pullWorkflowCatalog === true;
                        console.log(`[WorkflowCatalog] Coze cloud config: ${baseUrl}, spaceId=${spaceId}`);
                    } else {
                        console.warn(`[WorkflowCatalog] coze-config.json found at ${configPath} but missing required fields`);
                    }
                    return;
                }
            } catch (err) {
                console.warn(`[WorkflowCatalog] Failed to parse config at ${configPath}:`, err);
            }
        }
        console.warn('[WorkflowCatalog] No coze-config.json found, Coze pull disabled');
    }

    private sessionCookie: string | null = null;

    /**
     * Login to self-hosted Coze Studio to obtain a session cookie
     */
    private async loginToCozeStudio(): Promise<string | null> {
        const cfg = this.cozePullConfig;
        if (!cfg || !cfg.email || !cfg.password) return null;

        try {
            const fetchFn = await this.getFetch();
            const url = `${cfg.studioUrl}/api/passport/web/email/login/`;
            const res = await fetchFn(url, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ email: cfg.email, password: cfg.password }),
                redirect: 'manual' as any,
            });

            const setCookies: string[] = (res.headers as any).raw?.()?.['set-cookie'] ?? [];
            for (const c of setCookies) {
                const match = c.match(/session_key=([^;]+)/);
                if (match) {
                    this.sessionCookie = match[1];
                    console.log(`[WorkflowCatalog] Coze Studio login OK (session obtained)`);
                    return this.sessionCookie;
                }
            }

            if (res.ok) {
                const text = await res.text();
                const cookieMatch = text.match(/"session_key"\s*:\s*"([^"]+)"/);
                if (cookieMatch) {
                    this.sessionCookie = cookieMatch[1];
                    console.log(`[WorkflowCatalog] Coze Studio login OK (session from body)`);
                    return this.sessionCookie;
                }
            }

            console.warn(`[WorkflowCatalog] Login failed: ${res.status}`);
            return null;
        } catch (err) {
            console.warn('[WorkflowCatalog] Login error:', err);
            return null;
        }
    }

    /**
     * 从 Coze Studio/Cloud 拉取工作流列表（含详情 schema），转为可编辑 DAG 导入目录
     */
    async pullFromCoze(): Promise<number> {
        if (!this.cozeWorkflowCatalogPullEnabled) {
            return 0;
        }
        if (!this.cozePullConfig || !this.cozePullConfig.spaceId) {
            console.log('[WorkflowCatalog] Coze pull skipped: no config or spaceId');
            return 0;
        }

        try {
            // If email/password provided, use session-based internal API
            if (this.cozePullConfig.email && this.cozePullConfig.password) {
                if (!this.sessionCookie) {
                    await this.loginToCozeStudio();
                }
                if (this.sessionCookie) {
                    return await this.pullWithSession();
                }
                console.warn('[WorkflowCatalog] Session login failed, falling back to token');
            }

            const workflowList = this.cozePullConfig.useCloudApi
                ? await this.fetchWorkflowListCloud()
                : await this.fetchWorkflowListStudio();

            if (!workflowList || workflowList.length === 0) {
                console.log('[WorkflowCatalog] No workflows returned from Coze');
                return 0;
            }

            return await this.importWorkflowList(workflowList);
        } catch (err) {
            console.warn('[WorkflowCatalog] Coze pull error:', err);
            return 0;
        }
    }

    /**
     * Pull workflows using session cookie (internal API)
     */
    private async pullWithSession(): Promise<number> {
        const fetchFn = await this.getFetch();
        const cfg = this.cozePullConfig!;
        const cookie = `session_key=${this.sessionCookie}`;

        const listUrl = `${cfg.studioUrl}/api/workflow_api/workflow_list`;
        const res = await fetchFn(listUrl, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Cookie': cookie,
            },
            body: JSON.stringify({
                space_id: cfg.spaceId,
                page: 1,
                size: 100,
            }),
        });

        if (!res.ok) {
            const text = await res.text();
            if (res.status === 401) {
                this.sessionCookie = null;
                console.warn('[WorkflowCatalog] Session expired, will re-login next time');
            } else {
                console.warn(`[WorkflowCatalog] Studio list failed: ${res.status} ${text.slice(0, 200)}`);
            }
            return 0;
        }

        const json = await res.json() as any;
        const workflowList: any[] = json.data?.workflow_list ?? json.workflow_list ?? json.data ?? [];

        if (!workflowList || workflowList.length === 0) {
            console.log('[WorkflowCatalog] No workflows returned from Coze Studio');
            return 0;
        }

        // Fetch schema via canvas API for each workflow
        const workflowIds = workflowList
            .map((wf: any) => String(wf.workflow_id || wf.id))
            .filter(Boolean);

        const detailMap = new Map<string, any>();
        const canvasUrl = `${cfg.studioUrl}/api/workflow_api/canvas`;
        const canvasPromises = workflowIds.map(async (wfId) => {
            try {
                const cres = await fetchFn(canvasUrl, {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        'Cookie': cookie,
                    },
                    body: JSON.stringify({
                        space_id: cfg.spaceId,
                        workflow_id: wfId,
                    }),
                });
                if (!cres.ok) {
                    console.warn(`[WorkflowCatalog] Canvas fetch failed for ${wfId}: ${cres.status}`);
                    return;
                }
                const cjson = await cres.json() as any;
                const wfData = cjson.data?.workflow;
                if (wfData) {
                    let schema = wfData.schema_json;
                    if (typeof schema === 'string') {
                        try { schema = JSON.parse(schema); } catch { /* skip */ }
                    }
                    if (schema) {
                        detailMap.set(wfId, schema);
                    }
                }
            } catch (err) {
                console.warn(`[WorkflowCatalog] Canvas fetch error for ${wfId}:`, err);
            }
        });
        await Promise.allSettled(canvasPromises);
        console.log(`[WorkflowCatalog] Canvas schema: ${detailMap.size}/${workflowIds.length}`);

        let count = 0;
        const pulledEntries: ZenohWorkflowEntry[] = [];

        for (const wf of workflowList) {
            const wfId = String(wf.workflow_id || wf.id);
            const detail = detailMap.get(wfId);
            const wfName = wf.workflow_name || wf.name || `Coze ${wfId}`;
            const dag = detail ? this.fdlToDAG(detail, wfId, wfName) : undefined;

            const entry: ZenohWorkflowEntry = {
                id: `coze_${wfId}`,
                name: wfName,
                description: wf.description || wf.desc || '',
                version: wf.version || 1,
                source: 'coze',
                keywords: this.extractKeywordsFromName(wfName),
                actions: this.extractKeywordsFromName(wfName),
                cozeWorkflowId: wfId,
                dag,
                createdAt: wf.created_at || Date.now(),
                updatedAt: wf.updated_at || Date.now(),
            };

            const existing = this.catalog.get(entry.id);
            if (!existing || existing.updatedAt < entry.updatedAt) {
                this.catalog.set(entry.id, entry);
                count++;
            }
            pulledEntries.push(entry);
        }

        if (count > 0) {
            this.fireCatalogChanged();
            this.saveToDisk();
            this.syncFromCoze(pulledEntries, cfg.spaceId);
        }

        console.log(`[WorkflowCatalog] Session pull: ${workflowList.length} workflows (${count} new/updated, ${detailMap.size} with schema)`);
        return count;
    }

    /**
     * Common import from workflow list array
     */
    private async importWorkflowList(workflowList: any[]): Promise<number> {
        const cfg = this.cozePullConfig!;
        let count = 0;
        const pulledEntries: ZenohWorkflowEntry[] = [];
        const workflowIds = workflowList.map((wf: any) => wf.workflow_id).filter(Boolean);

        const detailMap = cfg.useCloudApi
            ? await this.fetchWorkflowDetailsCloud(workflowIds)
            : await this.fetchWorkflowDetails(workflowIds);

        for (const wf of workflowList) {
            const detail = detailMap.get(wf.workflow_id);
            const dag = detail ? this.fdlToDAG(detail, wf.workflow_id, wf.name || wf.workflow_name) : undefined;

            const entry: ZenohWorkflowEntry = {
                id: `coze_${wf.workflow_id}`,
                name: wf.workflow_name || wf.name || `Coze Workflow ${wf.workflow_id}`,
                description: wf.description || wf.desc || '',
                version: wf.version || 1,
                source: 'coze',
                keywords: this.extractKeywordsFromName(wf.workflow_name || wf.name || ''),
                actions: this.extractKeywordsFromName(wf.workflow_name || wf.name || ''),
                cozeWorkflowId: wf.workflow_id,
                dag,
                createdAt: wf.created_at || Date.now(),
                updatedAt: wf.updated_at || Date.now(),
            };

            const existing = this.catalog.get(entry.id);
            if (!existing || existing.updatedAt < entry.updatedAt) {
                this.catalog.set(entry.id, entry);
                count++;
            }
            pulledEntries.push(entry);
        }

        if (count > 0) {
            this.fireCatalogChanged();
            this.saveToDisk();
            this.syncFromCoze(pulledEntries, cfg.spaceId);
        }

        console.log(`[WorkflowCatalog] Pulled ${workflowList.length} from Coze (${count} new/updated, ${detailMap.size} with schema)`);
        return count;
    }

    /**
     * Cloud API: GET /v1/workflows?workspace_id=xxx
     */
    private async fetchWorkflowListCloud(): Promise<any[]> {
        const fetchFn = await this.getFetch();
        const cfg = this.cozePullConfig!;
        const allItems: any[] = [];
        let pageNum = 1;
        const pageSize = 20;

        while (true) {
            const params = new URLSearchParams({
                workspace_id: cfg.spaceId,
                page_num: String(pageNum),
                page_size: String(pageSize),
            });
            const url = `${cfg.studioUrl}/v1/workflows?${params.toString()}`;

            const res = await fetchFn(url, {
                method: 'GET',
                headers: { 'Authorization': `Bearer ${cfg.token}` },
            });

            if (!res.ok) {
                const text = await res.text();
                console.warn(`[WorkflowCatalog] Cloud workflow list failed: ${res.status} ${text.slice(0, 300)}`);
                break;
            }

            const json = await res.json() as any;
            const items: any[] = json.data?.items ?? json.items ?? [];
            allItems.push(...items);

            const hasMore = json.data?.has_more ?? false;
            if (!hasMore || items.length < pageSize) break;
            pageNum++;
        }

        return allItems;
    }

    /**
     * Studio internal API: POST /api/workflow_api/workflow_list
     */
    private async fetchWorkflowListStudio(): Promise<any[]> {
        const fetchFn = await this.getFetch();
        const cfg = this.cozePullConfig!;
        const url = `${cfg.studioUrl}/api/workflow_api/workflow_list`;

        const res = await fetchFn(url, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${cfg.token}`,
            },
            body: JSON.stringify({
                space_id: cfg.spaceId,
                page: 1,
                size: 100,
            }),
        });

        if (!res.ok) {
            const text = await res.text();
            console.warn(`[WorkflowCatalog] Studio workflow list failed: ${res.status} ${text.slice(0, 300)}`);
            return [];
        }

        const json = await res.json() as any;
        return json.data?.workflow_list ?? json.workflow_list ?? [];
    }

    /**
     * Cloud API: GET /v1/workflows/{id} per workflow
     */
    private async fetchWorkflowDetailsCloud(workflowIds: string[]): Promise<Map<string, any>> {
        const map = new Map<string, any>();
        if (!this.cozePullConfig || workflowIds.length === 0) return map;

        const fetchFn = await this.getFetch();
        const cfg = this.cozePullConfig;

        const promises = workflowIds.map(async (wfId) => {
            try {
                const url = `${cfg.studioUrl}/v1/workflows/${wfId}`;
                const res = await fetchFn(url, {
                    method: 'GET',
                    headers: { 'Authorization': `Bearer ${cfg.token}` },
                });
                if (!res.ok) return;

                const json = await res.json() as any;
                const detail = json.data?.workflow_detail ?? json.data;
                if (detail) {
                    map.set(wfId, detail.schema ?? detail);
                }
            } catch { /* skip individual failures */ }
        });

        await Promise.allSettled(promises);
        console.log(`[WorkflowCatalog] Cloud detail: fetched ${map.size}/${workflowIds.length} workflows`);
        return map;
    }

    /**
     * Studio internal API: POST /api/workflow_api/workflow_detail (batch)
     */
    private async fetchWorkflowDetails(workflowIds: string[]): Promise<Map<string, any>> {
        const map = new Map<string, any>();
        if (!this.cozePullConfig || workflowIds.length === 0) return map;

        try {
            const fetchFn = await this.getFetch();
            const url = `${this.cozePullConfig.studioUrl}/api/workflow_api/workflow_detail`;

            const res = await fetchFn(url, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${this.cozePullConfig.token}`,
                },
                body: JSON.stringify({
                    workflow_ids: workflowIds,
                    space_id: this.cozePullConfig.spaceId,
                }),
            });

            if (!res.ok) {
                console.warn(`[WorkflowCatalog] Coze detail fetch failed: ${res.status}`);
                return map;
            }

            const json = await res.json() as any;
            const list: any[] = json.data?.list ?? json.list ?? [];

            for (const item of list) {
                if (item.workflow_id && item.schema) {
                    let schema = item.schema;
                    if (typeof schema === 'string') {
                        try { schema = JSON.parse(schema); } catch { continue; }
                    }
                    map.set(item.workflow_id, schema);
                }
            }
            console.log(`[WorkflowCatalog] Fetched detail for ${map.size}/${workflowIds.length} workflows`);
        } catch (err) {
            console.warn('[WorkflowCatalog] Coze detail fetch error:', err);
        }

        return map;
    }

    /**
     * Coze canvas schema → IDE WorkflowDefinition DAG (nodes + edges)
     *
     * Coze canvas format:
     *   node.type: numeric ID string ("1"=Entry, "2"=Exit, "3"=LLM, "5"=Code, "8"=Selector, ...)
     *   node.data.nodeMeta.title: display name
     *   node.meta.position: { x, y }
     *   edge.sourceNodeID / edge.targetNodeID
     */
    private fdlToDAG(
        fdlSchema: any,
        cozeWorkflowId: string,
        _name?: string,
    ): ZenohWorkflowEntry['dag'] | undefined {
        try {
            const fdlNodes: any[] = fdlSchema.nodes || [];
            const fdlEdges: any[] = fdlSchema.edges || [];

            if (fdlNodes.length === 0) return undefined;

            const typeIdMap: Record<string, string> = {
                '1': 'start', '2': 'end', '3': 'llm', '5': 'code',
                '8': 'condition', '21': 'loop', '6': 'question',
                '7': 'question', '4': 'code', '9': 'code',
            };
            const typeKeyMap: Record<string, string> = {
                'Entry': 'start', 'Exit': 'end', 'LLM': 'llm',
                'CodeRunner': 'code', 'Selector': 'condition', 'Loop': 'loop',
                'QuestionAnswer': 'question', 'Plugin': 'code',
                'Start': 'start', 'End': 'end', 'Code': 'code', 'If': 'condition',
                'start': 'start', 'end': 'end', 'llm': 'llm', 'code': 'code',
                'condition': 'condition', 'question': 'question',
            };

            const nodes = fdlNodes.map((n: any, idx: number) => {
                const nodeType = typeIdMap[n.type] || typeKeyMap[n.type] || 'code';

                const meta = n.data?.nodeMeta || n.data?.Meta || {};
                const label = meta.title || meta.Title || n.name || n.id || `Node ${idx}`;

                const pos = n.meta?.position || n.position || { x: 250, y: idx * 150 };

                const data: Record<string, unknown> = { label };

                const inputs = n.data?.inputs || {};
                if (nodeType === 'llm') {
                    const llmParam = inputs.llmParam;
                    if (llmParam) {
                        if (Array.isArray(llmParam)) {
                            data.llmParams = llmParam;
                        } else {
                            data.model = llmParam.modelName;
                            data.systemPrompt = llmParam.systemPrompt;
                            data.temperature = llmParam.temperature;
                        }
                    }
                } else if (nodeType === 'code') {
                    const codeRunner = inputs;
                    if (codeRunner.code) data.code = codeRunner.code;
                    if (codeRunner.language !== undefined) data.language = codeRunner.language;
                } else if (nodeType === 'condition') {
                    data.branches = inputs.branches;
                }

                return { id: n.id || `node_${idx}`, type: nodeType, position: pos, data };
            });

            const edges = fdlEdges.map((e: any, idx: number) => ({
                id: e.id || `e_${idx}`,
                source: e.sourceNodeID || e.source,
                target: e.targetNodeID || e.target,
                sourceHandle: e.sourcePortID || e.source_handle || e.sourceHandle,
            }));

            return { nodes, edges };
        } catch (err) {
            console.warn(`[WorkflowCatalog] FDL→DAG conversion failed for ${cozeWorkflowId}:`, err);
            return undefined;
        }
    }

    private async getFetch(): Promise<any> {
        const mod = await import('node-fetch');
        return mod.default;
    }

    private extractKeywordsFromName(name: string): string[] {
        const keywords: string[] = [];
        const text = name.toLowerCase();
        const patterns: Array<[RegExp, string]> = [
            [/路径|规划|path|plan|navigate/g, 'path_plan'],
            [/审批|approve|approval/g, 'approval'],
            [/分析|analyze|analysis/g, 'analyze'],
            [/安全|safety|security/g, 'safety_check'],
            [/监控|monitor/g, 'monitor'],
            [/报告|report/g, 'report'],
        ];
        for (const [regex, action] of patterns) {
            if (regex.test(text)) keywords.push(action);
        }
        const tokens = name.split(/[\s_\-,，]+/).filter(t => t.length >= 2);
        keywords.push(...tokens);
        return [...new Set(keywords)];
    }

    private async setupSubscriptions(): Promise<void> {
        await this.zenohClient.subscribe(WorkflowZenohTopics.REGISTER, (data) => {
            try {
                const msg: WorkflowRegisterMessage = JSON.parse(new TextDecoder().decode(data));
                if (msg.type === 'register' && msg.workflow) {
                    this.handleRemoteRegister(msg.workflow);
                }
            } catch (err) {
                console.warn('[WorkflowCatalog] Failed to parse register message:', err);
            }
        });

        await this.zenohClient.subscribe(WorkflowZenohTopics.UNREGISTER, (data) => {
            try {
                const msg: WorkflowUnregisterMessage = JSON.parse(new TextDecoder().decode(data));
                if (msg.type === 'unregister' && msg.workflowId) {
                    this.handleRemoteUnregister(msg.workflowId);
                }
            } catch (err) {
                console.warn('[WorkflowCatalog] Failed to parse unregister message:', err);
            }
        });

        await this.zenohClient.subscribe(WorkflowZenohTopics.COZE_SYNC, (data) => {
            try {
                const msg: WorkflowCozeSyncMessage = JSON.parse(new TextDecoder().decode(data));
                if (msg.type === 'coze_sync' && msg.workflows) {
                    this.handleCozeSync(msg.workflows, msg.spaceId);
                }
            } catch (err) {
                console.warn('[WorkflowCatalog] Failed to parse coze_sync message:', err);
            }
        });

        await this.zenohClient.subscribe(`${WorkflowZenohTopics.AGENT_WORKFLOW_SELECT}`, (data) => {
            try {
                const msg: AgentWorkflowSelectMessage = JSON.parse(new TextDecoder().decode(data));
                this.onWorkflowSelectedEmitter.fire(msg);
            } catch { /* ignore */ }
        });

        await this.zenohClient.subscribe('zho/agent/execution/*/event', (data) => {
            try {
                const msg: AgentExecutionEventMessage = JSON.parse(new TextDecoder().decode(data));
                this.onExecutionEventEmitter.fire(msg);
            } catch { /* ignore */ }
        });

        await this.zenohClient.subscribe('zho/agent/execution/*/complete', (data) => {
            try {
                const msg: AgentExecutionCompleteMessage = JSON.parse(new TextDecoder().decode(data));
                this.onExecutionCompleteEmitter.fire(msg);
            } catch { /* ignore */ }
        });
    }

    // ============ 写入操作（同时更新本地 + Zenoh） ============

    register(entry: ZenohWorkflowEntry): void {
        this.catalog.set(entry.id, entry);
        this.fireCatalogChanged();
        this.saveToDisk();

        if (this.zenohReady) {
            const msg: WorkflowRegisterMessage = {
                type: 'register',
                workflow: entry,
                timestamp: Date.now(),
            };
            this.zenohClient.publish(
                WorkflowZenohTopics.REGISTER,
                JSON.stringify(msg),
            ).catch(err => console.warn('[WorkflowCatalog] Zenoh publish failed:', err));
        }

        console.log(`[WorkflowCatalog] Registered: ${entry.name} [${entry.source}] (id=${entry.id})`);
    }

    unregister(workflowId: string): void {
        if (!this.catalog.has(workflowId)) return;

        this.catalog.delete(workflowId);
        this.fireCatalogChanged();
        this.saveToDisk();

        if (this.zenohReady) {
            const msg: WorkflowUnregisterMessage = {
                type: 'unregister',
                workflowId,
                timestamp: Date.now(),
            };
            this.zenohClient.publish(
                WorkflowZenohTopics.UNREGISTER,
                JSON.stringify(msg),
            ).catch(err => console.warn('[WorkflowCatalog] Zenoh publish failed:', err));
        }

        console.log(`[WorkflowCatalog] Unregistered: ${workflowId}`);
    }

    /**
     * 从 Coze 同步工作流列表，发布到 Zenoh
     */
    syncFromCoze(workflows: ZenohWorkflowEntry[], spaceId: string): void {
        for (const wf of workflows) {
            wf.source = 'coze';
            this.catalog.set(wf.id, wf);
        }
        this.fireCatalogChanged();

        if (this.zenohReady) {
            const msg: WorkflowCozeSyncMessage = {
                type: 'coze_sync',
                workflows,
                spaceId,
                timestamp: Date.now(),
            };
            this.zenohClient.publish(
                WorkflowZenohTopics.COZE_SYNC,
                JSON.stringify(msg),
            ).catch(err => console.warn('[WorkflowCatalog] Zenoh publish failed:', err));
        }

        console.log(`[WorkflowCatalog] Coze sync: ${workflows.length} workflows from space ${spaceId}`);
    }

    /**
     * 广播全量目录到 Zenoh
     */
    broadcastCatalog(): void {
        if (!this.zenohReady) return;

        const msg: WorkflowCatalogMessage = {
            type: 'catalog',
            workflows: this.getAll(),
            timestamp: Date.now(),
        };
        this.zenohClient.publish(
            WorkflowZenohTopics.CATALOG,
            JSON.stringify(msg),
        ).catch(err => console.warn('[WorkflowCatalog] Zenoh broadcast failed:', err));
    }

    /**
     * 发布 Agent 选择工作流事件到 Zenoh
     */
    publishWorkflowSelection(msg: AgentWorkflowSelectMessage): void {
        if (!this.zenohReady) return;

        this.zenohClient.publish(
            WorkflowZenohTopics.AGENT_WORKFLOW_SELECT,
            JSON.stringify(msg),
        ).catch(err => console.warn('[WorkflowCatalog] Zenoh publish select failed:', err));

        this.onWorkflowSelectedEmitter.fire(msg);
    }

    /**
     * 发布 Agent 执行节点事件到 Zenoh
     */
    publishExecutionEvent(msg: AgentExecutionEventMessage): void {
        if (!this.zenohReady) return;

        this.zenohClient.publish(
            WorkflowZenohTopics.agentExecution(msg.executionId),
            JSON.stringify(msg),
        ).catch(err => console.warn('[WorkflowCatalog] Zenoh publish event failed:', err));

        this.onExecutionEventEmitter.fire(msg);
    }

    /**
     * 发布 Agent 执行完成到 Zenoh
     */
    publishExecutionComplete(msg: AgentExecutionCompleteMessage): void {
        if (!this.zenohReady) return;

        this.zenohClient.publish(
            WorkflowZenohTopics.agentComplete(msg.executionId),
            JSON.stringify(msg),
        ).catch(err => console.warn('[WorkflowCatalog] Zenoh publish complete failed:', err));

        this.onExecutionCompleteEmitter.fire(msg);
    }

    /**
     * 发布 Agent 元工作流定义到 Zenoh（真正的 WorkflowDefinition DAG）
     */
    publishAgentMetaWorkflow(metaWorkflow?: import('../common/agent-protocol').WorkflowDefinition): void {
        if (!this.zenohReady) return;

        const payload = metaWorkflow ?? {
            id: 'agent-meta-workflow',
            name: 'Agent 工作流调度',
            description: 'LLM + Prompt → 选择工作流 → 执行',
            version: 2,
            nodes: [
                { id: 'start_0', type: 'start', position: { x: 250, y: 0 }, data: { label: '接收任务' } },
                { id: 'llm_select', type: 'llm', position: { x: 250, y: 150 }, data: { label: 'LLM 选择工作流' } },
                { id: 'execute', type: 'code', position: { x: 250, y: 300 }, data: { label: '执行工作流' } },
                { id: 'end_0', type: 'end', position: { x: 250, y: 450 }, data: { label: '返回结果' } },
            ],
            edges: [
                { id: 'e1', source: 'start_0', target: 'llm_select' },
                { id: 'e2', source: 'llm_select', target: 'execute' },
                { id: 'e3', source: 'execute', target: 'end_0' },
            ],
            createdAt: Date.now(),
            updatedAt: Date.now(),
        };

        this.zenohClient.publish(
            WorkflowZenohTopics.AGENT_META_WORKFLOW,
            JSON.stringify(payload),
        ).catch(err => console.warn('[WorkflowCatalog] Zenoh publish meta failed:', err));
    }

    // ============ 查询接口（供 AgentCore 使用） ============

    getAll(): ZenohWorkflowEntry[] {
        return Array.from(this.catalog.values());
    }

    getById(id: string): ZenohWorkflowEntry | undefined {
        return this.catalog.get(id);
    }

    /**
     * 按 action 精确匹配
     */
    findByAction(action: string): ZenohWorkflowEntry | undefined {
        return this.getAll().find(wf => wf.actions.includes(action));
    }

    /**
     * 按关键词模糊匹配（用于 Agent 意图→工作流映射）
     */
    findByKeywords(text: string): ZenohWorkflowEntry | undefined {
        const lower = text.toLowerCase();
        return this.getAll().find(wf =>
            wf.keywords.some(kw => lower.includes(kw.toLowerCase()))
        );
    }

    /**
     * 综合匹配：先 action，再 keyword，返回最佳匹配
     */
    findBestMatch(action: string, naturalLanguage?: string): ZenohWorkflowEntry | undefined {
        const byAction = this.findByAction(action);
        if (byAction) return byAction;

        if (naturalLanguage) {
            return this.findByKeywords(naturalLanguage);
        }

        return undefined;
    }

    /**
     * 按适用实体类型过滤
     */
    getForEntityType(entityType: string): ZenohWorkflowEntry[] {
        return this.getAll().filter(wf =>
            !wf.applicableEntityTypes || wf.applicableEntityTypes.includes(entityType)
        );
    }

    /**
     * 按来源过滤
     */
    getBySource(source: ZenohWorkflowEntry['source']): ZenohWorkflowEntry[] {
        return this.getAll().filter(wf => wf.source === source);
    }

    get size(): number {
        return this.catalog.size;
    }

    get isZenohConnected(): boolean {
        return this.zenohReady;
    }

    // ============ 内部方法 ============

    private handleRemoteRegister(entry: ZenohWorkflowEntry): void {
        const existing = this.catalog.get(entry.id);
        if (existing && existing.updatedAt >= entry.updatedAt) return;

        this.catalog.set(entry.id, entry);
        this.fireCatalogChanged();
        console.log(`[WorkflowCatalog] Remote register: ${entry.name} [${entry.source}]`);
    }

    private handleRemoteUnregister(workflowId: string): void {
        if (this.catalog.delete(workflowId)) {
            this.fireCatalogChanged();
            console.log(`[WorkflowCatalog] Remote unregister: ${workflowId}`);
        }
    }

    private handleCozeSync(workflows: ZenohWorkflowEntry[], spaceId: string): void {
        let count = 0;
        for (const wf of workflows) {
            wf.source = 'coze';
            const existing = this.catalog.get(wf.id);
            if (!existing || existing.updatedAt < wf.updatedAt) {
                this.catalog.set(wf.id, wf);
                count++;
            }
        }
        if (count > 0) {
            this.fireCatalogChanged();
            console.log(`[WorkflowCatalog] Coze sync received: ${count} updated from space ${spaceId}`);
        }
    }

    private fireCatalogChanged(): void {
        this.onCatalogChangedEmitter.fire(this.getAll());
    }

    /**
     * 当 Zenoh 后来才连接成功时调用
     */
    onZenohConnected(): void {
        this.zenohReady = true;
        this.setupSubscriptions().then(() => {
            this.broadcastCatalog();
            this.publishAgentMetaWorkflow();
            console.log('[WorkflowCatalog] Zenoh connected, subscriptions established');
        }).catch(err => {
            console.warn('[WorkflowCatalog] Failed to setup Zenoh subscriptions:', err);
        });
    }

    dispose(): void {
        if (this.cozeSyncTimer) {
            clearInterval(this.cozeSyncTimer);
        }
        this.saveToDisk();
        this.onCatalogChangedEmitter.dispose();
        this.onWorkflowSelectedEmitter.dispose();
        this.onExecutionEventEmitter.dispose();
        this.onExecutionCompleteEmitter.dispose();
    }
}
