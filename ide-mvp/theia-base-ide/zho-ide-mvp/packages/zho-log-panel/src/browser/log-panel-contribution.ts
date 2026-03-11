import { inject, injectable } from '@theia/core/shared/inversify';
import { AbstractViewContribution, FrontendApplicationContribution } from '@theia/core/lib/browser';
import { Command, CommandRegistry } from '@theia/core/lib/common';
import { LogPanelWidget } from './log-panel-widget';
import { LOG_PANEL_ID, LOG_PANEL_LABEL, LogPanelCommands } from '../common/protocol';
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

    registerCommands(commands: CommandRegistry): void {
        super.registerCommands(commands);
        commands.registerCommand(LogPanelToggleCommand, {
            execute: () => this.toggleView()
        });
    }
}
