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

export class WorkflowCatalogService {
    private catalog = new Map<string, ZenohWorkflowEntry>();
    private zenohClient: ZenohClient;
    private zenohReady = false;
    private persistPath: string;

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
    }

    async start(): Promise<void> {
        this.zenohReady = this.zenohClient.isConnected();
        if (!this.zenohReady) {
            console.log('[WorkflowCatalog] Zenoh not connected, operating in local-only mode');
        } else {
            await this.setupSubscriptions();
            console.log('[WorkflowCatalog] Started with Zenoh subscriptions');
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
        this.saveToDisk();
        this.onCatalogChangedEmitter.dispose();
        this.onWorkflowSelectedEmitter.dispose();
        this.onExecutionEventEmitter.dispose();
        this.onExecutionCompleteEmitter.dispose();
    }
}
