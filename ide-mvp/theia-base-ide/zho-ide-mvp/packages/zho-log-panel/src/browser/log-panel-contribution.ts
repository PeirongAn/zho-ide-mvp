import { inject, injectable } from '@theia/core/shared/inversify';
import { AbstractViewContribution, FrontendApplicationContribution } from '@theia/core/lib/browser';
import { Command, CommandRegistry } from '@theia/core/lib/common';
import { LogPanelWidget } from './log-panel-widget';
import { LOG_PANEL_ID, LOG_PANEL_LABEL, LogPanelCommands, MessageChannel, MessageDirection } from '../common/protocol';
import { LogAggregator } from './log-aggregator';
import { NodePanelService } from 'zho-node-panel/lib/browser/node-panel-service';

/**
 * 递归解析对象中嵌套的 JSON 字符串（如 params: "{\"key\":\"val\"}"）,
 * 使最终日志中不再出现转义字符。
 */
function deepClean(obj: any, depth = 5): any {
    if (depth <= 0) return obj;
    if (typeof obj === 'string') {
        const t = obj.trim();
        if ((t[0] === '{' && t[t.length - 1] === '}') || (t[0] === '[' && t[t.length - 1] === ']')) {
            try { return deepClean(JSON.parse(t), depth - 1); } catch { /* not JSON */ }
        }
        return obj;
    }
    if (Array.isArray(obj)) return obj.map(v => deepClean(v, depth - 1));
    if (obj && typeof obj === 'object') {
        const r: Record<string, any> = {};
        for (const [k, v] of Object.entries(obj)) r[k] = deepClean(v, depth - 1);
        return r;
    }
    return obj;
}

export const LogPanelToggleCommand: Command = {
    id: LogPanelCommands.TOGGLE.id,
    label: LogPanelCommands.TOGGLE.label
};

@injectable()
export class LogPanelContribution extends AbstractViewContribution<LogPanelWidget> implements FrontendApplicationContribution {

    @inject(LogAggregator) protected readonly logAggregator: LogAggregator;
    @inject(NodePanelService) protected readonly nodePanelService: NodePanelService;

    constructor() {
        super({
            widgetId: LOG_PANEL_ID,
            widgetName: LOG_PANEL_LABEL,
            defaultWidgetOptions: {
                area: 'bottom',
                rank: 200
            },
            toggleCommandId: LogPanelCommands.TOGGLE.id
        });
    }

    async initializeLayout(): Promise<void> {
        await this.openView({ activate: false, reveal: true });
    }

    async onStart(): Promise<void> {
        this.bridgeCozeApiLogs();
        this.bridgeHMTALogs();
        this.bridgeMessageTrace();
    }

    protected bridgeCozeApiLogs(): void {
        this.logAggregator.addLog('coze-api', 'info', 'Coze API 日志桥接已建立', 'coze');
        this.nodePanelService.onCozeApiLog(event => {
            const { direction, endpoint, payload, durationMs, error } = event;
            if (direction === 'request') {
                const clean = typeof payload === 'object' ? deepClean(payload) : payload;
                const payloadStr = typeof clean === 'string' ? clean : JSON.stringify(clean, null, 2);
                this.logAggregator.addLog('coze-api', 'info', `[REQ] ${endpoint}\n${payloadStr}`, 'coze');
            } else {
                const level = error ? 'error' : 'info';
                const durStr = durationMs != null ? ` (${durationMs}ms)` : '';
                const clean = error ? null : (typeof payload === 'object' ? deepClean(payload) : payload);
                const body = error
                    ? `错误: ${error}`
                    : (typeof clean === 'string' ? clean : JSON.stringify(clean, null, 2));
                this.logAggregator.addLog('coze-api', level, `[RES] ${endpoint}${durStr}\n${body}`, 'coze');
            }
        });
    }

    /**
     * 桥接 HMTA Service 日志：将 Zenoh→WebSocket→NodePanelService 中的
     * generation_progress / bt_tick_snapshot / human_directive / bt_completed
     * 事件转发到日志聚合器，以 'hmta-service' 作为节点 ID 显示。
     */
    protected bridgeHMTALogs(): void {
        this.logAggregator.addLog('hmta-service', 'info', 'HMTA Service 日志桥接已建立', 'hmta');

        // LangGraph 多 Agent 生成进度
        this.nodePanelService.onGenerationProgress(event => {
            const { task_id, step, status, message, detail } = event as any;
            const stepStr = step ? `[${step}]` : '';
            const statusStr = status ? ` ${status}` : '';
            const msgStr = message ? `: ${message}` : '';
            const detailStr = detail ? `\n${typeof detail === 'string' ? detail : JSON.stringify(detail, null, 2)}` : '';
            const level = status === 'failed' || status === 'error' ? 'error'
                : status === 'completed' ? 'info' : 'debug';
            this.logAggregator.addLog(
                'hmta-service',
                level,
                `[GEN] ${task_id ?? ''}${stepStr}${statusStr}${msgStr}${detailStr}`,
                'hmta'
            );
        });

        // py_trees 每次 tick 的节点状态快照（精简摘要，避免刷屏）
        this.nodePanelService.onBTTickSnapshot(event => {
            const { tick_count, nodes } = event as any;
            const nodeCount = Array.isArray(nodes) ? nodes.length : 0;
            const running = Array.isArray(nodes)
                ? nodes.filter((n: any) => n.status === 'RUNNING').map((n: any) => n.name ?? n.id).join(', ')
                : '';
            const summary = running ? `running: [${running}]` : `${nodeCount} nodes`;
            this.logAggregator.addLog(
                'hmta-service',
                'debug',
                `[TICK] #${tick_count ?? '?'} ${summary}`,
                'hmta'
            );
        });

        // Human Directive 卡片（需要人工响应的任务）
        this.nodePanelService.onHumanDirective(event => {
            const { directive_id, entity_id, directive_type, content } = event as any;
            const contentStr = content ? `: ${typeof content === 'string' ? content : JSON.stringify(content)}` : '';
            this.logAggregator.addLog(
                'hmta-service',
                'warn',
                `[DIRECTIVE] ${directive_id ?? ''} → ${entity_id ?? ''} (${directive_type ?? 'unknown'})${contentStr}`,
                'hmta'
            );
        });

        // BT 执行完成
        this.nodePanelService.onBTCompleted(event => {
            const { treeId, status } = event as any;
            const level = status === 'failed' ? 'error' : 'info';
            this.logAggregator.addLog(
                'hmta-service',
                level,
                `[DONE] BT ${treeId ?? ''} → ${status ?? 'completed'}`,
                'hmta'
            );
        });
    }

    private static readonly CHANNEL_LABELS: Record<string, string> = {
        zenoh: 'Zenoh',
        websocket: 'WS',
        http: 'HTTP',
        internal: 'Internal',
    };

    private static readonly DIRECTION_ARROWS: Record<string, string> = {
        inbound: '→',
        outbound: '←',
    };

    /**
     * 桥接统一消息流转追踪事件（message_trace）。
     * 每条追踪包含 channel / direction / source / msgType / summary，
     * 写入日志时附带元数据，供 UI 按维度过滤。
     */
    protected bridgeMessageTrace(): void {
        this.logAggregator.addLog('msg-trace', 'info', '消息流转追踪已建立', 'trace');

        this.nodePanelService.onMessageTrace(event => {
            const { channel, direction, source, msgType, summary } = event as {
                channel: MessageChannel;
                direction: MessageDirection;
                source: string;
                msgType: string;
                summary?: string;
            };

            const ch = LogPanelContribution.CHANNEL_LABELS[channel] || channel;
            const arrow = LogPanelContribution.DIRECTION_ARROWS[direction] || '?';
            const header = `[${ch}] ${source} ${arrow} ${msgType}`;
            const msg = summary ? `${header}: ${summary}` : header;

            this.logAggregator.addLog(source, 'info', msg, 'trace', channel, direction, msgType);
        });
    }

    registerCommands(commands: CommandRegistry): void {
        super.registerCommands(commands);
        commands.registerCommand(LogPanelToggleCommand, {
            execute: () => this.toggleView()
        });
    }
}
