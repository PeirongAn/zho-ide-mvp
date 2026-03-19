import * as React from 'react';
import { injectable, inject, postConstruct } from '@theia/core/shared/inversify';
import { ReactWidget } from '@theia/core/lib/browser/widgets/react-widget';
import { Message } from '@theia/core/lib/browser/widgets/widget';
import { ExtractableWidget } from '@theia/core/lib/browser/widgets';
import { LOG_PANEL_ID, LOG_PANEL_LABEL, LogEntry, LogLevel, MessageDirection } from '../common/protocol';
import { LogAggregator } from './log-aggregator';
import { NodePanelService } from 'zho-node-panel/lib/browser/node-panel-service';
import { optional } from '@theia/core/shared/inversify';

import './style.css';

// ── Helpers ──────────────────────────────────────────────────────────

function formatTime(timestamp: number): string {
    const date = new Date(timestamp);
    return date.toLocaleTimeString('zh-CN', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit'
    });
}

function tryParseJson(str: string): any | null {
    if (typeof str !== 'string') return null;
    const t = str.trim();
    if ((t[0] === '{' && t[t.length - 1] === '}') || (t[0] === '[' && t[t.length - 1] === ']')) {
        try { return JSON.parse(t); } catch { return null; }
    }
    return null;
}

function deepParseJson(obj: any, depth = 5): any {
    if (depth <= 0) return obj;
    if (typeof obj === 'string') {
        const p = tryParseJson(obj);
        return p !== null ? deepParseJson(p, depth - 1) : obj;
    }
    if (Array.isArray(obj)) return obj.map(v => deepParseJson(v, depth - 1));
    if (obj && typeof obj === 'object') {
        const r: Record<string, any> = {};
        for (const [k, v] of Object.entries(obj)) r[k] = deepParseJson(v, depth - 1);
        return r;
    }
    return obj;
}

interface ParsedMessage {
    header: string;
    json: any | null;
    bodyText: string | null;
}

function parseLogMessage(message: string): ParsedMessage {
    const nl = message.indexOf('\n');
    if (nl >= 0) {
        const header = message.substring(0, nl).trim();
        const rest = message.substring(nl + 1).trim();
        if (rest) {
            const json = tryParseJson(rest);
            if (json) return { header, json: deepParseJson(json), bodyText: null };
            return { header, json: null, bodyText: rest };
        }
    }
    const brace = message.indexOf('{');
    if (brace > 0) {
        const candidate = message.substring(brace);
        const json = tryParseJson(candidate);
        if (json) {
            return { header: message.substring(0, brace).trim(), json: deepParseJson(json), bodyText: null };
        }
    }
    return { header: message, json: null, bodyText: null };
}

// ── Markdown helpers ─────────────────────────────────────────────────

function isMarkdownLike(str: string): boolean {
    return /^#{1,3}\s/m.test(str) || /^-\s/m.test(str) || /```/.test(str);
}

/**
 * 将 markdown 纯文本转为 HTML 字符串（纯函数，无外部依赖）。
 * 支持: 标题 / 列表 / 代码块 / 行内代码 / 加粗 / JSON 代码块
 */
function markdownToHtml(text: string): string {
    let h = text
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');

    // 围栏代码块
    h = h.replace(/```(\w*)\n([\s\S]*?)```/g,
        (_m, _lang, code) => `<pre class="md-codeblock"><code>${code}</code></pre>`);

    // 标题（处理顺序：h3 → h2 → h1，避免 ### 被 ## 匹配）
    h = h.replace(/^### (.+)$/gm, '<h5 class="md-heading">$1</h5>');
    h = h.replace(/^## (.+)$/gm, '<h4 class="md-heading">$1</h4>');
    h = h.replace(/^# (.+)$/gm, '<h3 class="md-heading">$1</h3>');

    // 加粗
    h = h.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');

    // 行内代码
    h = h.replace(/`([^`]+)`/g, '<code class="md-ic">$1</code>');

    // 列表项（支持缩进）
    h = h.replace(/^(\s*)- (.+)$/gm, '<div class="md-li">$1• $2</div>');
    // 缩进子项
    h = h.replace(/^(\s{2,})- (.+)$/gm, '<div class="md-li md-li-sub">$1• $2</div>');

    // 段落分隔
    h = h.replace(/\n\n/g, '<div class="md-break"></div>');
    h = h.replace(/\n/g, '<br/>');

    return h;
}

// ── JSON Tree Renderer (for dialog) ──────────────────────────────────

/**
 * 递归渲染 JSON 值为 React 节点。
 * 字符串中的换行符直接显示（不转义），结构更可读。
 * Markdown 内容自动识别并渲染标题/列表/代码。
 */
function JsonNode({ value, indent }: { value: any; indent: number }): React.ReactElement {
    if (value === null) return <span className="jv-null">null</span>;
    if (typeof value === 'boolean') return <span className="jv-bool">{String(value)}</span>;
    if (typeof value === 'number') return <span className="jv-num">{String(value)}</span>;

    if (typeof value === 'string') {
        if (value.includes('\n') || value.length > 100) {
            const md = isMarkdownLike(value);
            if (md) {
                return (
                    <span className="jv-str-block">
                        <span className="jv-quote">&quot;</span>
                        <span
                            className="jv-str-content md-rendered"
                            dangerouslySetInnerHTML={{ __html: markdownToHtml(value) }}
                        />
                        <span className="jv-quote">&quot;</span>
                    </span>
                );
            }
            return (
                <span className="jv-str-block">
                    <span className="jv-quote">&quot;</span>
                    <span className="jv-str-content">{value}</span>
                    <span className="jv-quote">&quot;</span>
                </span>
            );
        }
        return <span className="jv-str">&quot;{value}&quot;</span>;
    }

    const pad = '  '.repeat(indent);
    const childPad = '  '.repeat(indent + 1);

    if (Array.isArray(value)) {
        if (value.length === 0) return <span>{'[]'}</span>;
        return (
            <>
                {'[\n'}
                {value.map((item, i) => (
                    <React.Fragment key={i}>
                        {childPad}
                        <JsonNode value={item} indent={indent + 1} />
                        {i < value.length - 1 ? ',' : ''}{'\n'}
                    </React.Fragment>
                ))}
                {pad}{']'}
            </>
        );
    }

    if (typeof value === 'object') {
        const entries = Object.entries(value);
        if (entries.length === 0) return <span>{'{}'}</span>;
        return (
            <>
                {'{\n'}
                {entries.map(([k, val], i) => (
                    <React.Fragment key={k}>
                        {childPad}
                        <span className="jv-key">&quot;{k}&quot;</span>
                        {': '}
                        <JsonNode value={val} indent={indent + 1} />
                        {i < entries.length - 1 ? ',' : ''}{'\n'}
                    </React.Fragment>
                ))}
                {pad}{'}'}
            </>
        );
    }

    return <span>{String(value)}</span>;
}

// ── Widget ───────────────────────────────────────────────────────────

interface DialogData {
    header: string;
    json: any | null;
    text: string | null;
}

@injectable()
export class LogPanelWidget extends ReactWidget implements ExtractableWidget {
    static readonly ID = LOG_PANEL_ID;
    static readonly LABEL = LOG_PANEL_LABEL;

    isExtractable: boolean = true;
    secondaryWindow: Window | undefined = undefined;

    @inject(LogAggregator)
    protected readonly logAggregator: LogAggregator;

    @inject(NodePanelService) @optional()
    protected readonly nodePanelService: NodePanelService | undefined;

    protected logs: LogEntry[] = [];
    protected nodeFilter: string = 'all';
    protected levelFilter: string = 'all';
    protected sourceFilter: string = 'all';
    protected directionFilter: string = 'all';
    protected autoScroll: boolean = true;
    protected logContentRef: HTMLDivElement | null = null;

    protected dialogData: DialogData | null = null;
    protected copyFeedback: string = '';

    @postConstruct()
    protected init(): void {
        this.id = LogPanelWidget.ID;
        this.title.label = LogPanelWidget.LABEL;
        this.title.caption = LogPanelWidget.LABEL;
        this.title.closable = true;
        this.title.iconClass = 'codicon codicon-output';

        this.logAggregator.onLogsChanged(logs => {
            this.logs = logs;
            this.update();
            if (this.autoScroll) {
                setTimeout(() => this.scrollToBottom(), 0);
            }
        });

        this.logs = this.logAggregator.getLogs();
        this.update();

        if (this.nodePanelService) {
            (this.nodePanelService as any).onRuntimeAlert?.((data: any) => {
                if (!data) return;
                const level: LogLevel = data.severity === 'critical' ? 'error'
                    : data.severity === 'warning' ? 'warn' : 'info';
                this.logAggregator.addLog(
                    data.entity_id || 'runtime',
                    level,
                    `[Runtime] ${data.alert_type || 'alert'}: ${data.message || JSON.stringify(data)}`,
                    'runtime',
                );
            });

            (this.nodePanelService as any).onAllocationTrace?.((data: any) => {
                if (!Array.isArray(data)) return;
                for (const entry of data) {
                    const assigned = entry.assigned?.join(', ') || '?';
                    const score = entry.scores?.[0]?.total;
                    const scoreStr = score !== undefined ? ` (score: ${score.toFixed(3)})` : '';
                    this.logAggregator.addLog(
                        'allocator',
                        'info',
                        `[Allocator] subtask "${entry.subtask_id}" → ${assigned}${scoreStr}`,
                        'allocator',
                    );
                }
            });
        }
    }

    protected scrollToBottom(): void {
        if (this.logContentRef) {
            this.logContentRef.scrollTop = this.logContentRef.scrollHeight;
        }
    }

    protected onActivateRequest(msg: Message): void {
        super.onActivateRequest(msg);
        this.node.focus();
    }

    protected getUniqueNodes(): string[] {
        return this.logAggregator.getUniqueNodeIds();
    }

    protected getFilteredLogs(): LogEntry[] {
        const filter: { nodeId?: string; level?: LogLevel; source?: string; direction?: MessageDirection } = {};
        if (this.nodeFilter !== 'all') filter.nodeId = this.nodeFilter;
        if (this.levelFilter !== 'all') filter.level = this.levelFilter as LogLevel;
        if (this.sourceFilter !== 'all') filter.source = this.sourceFilter;
        if (this.directionFilter !== 'all') filter.direction = this.directionFilter as MessageDirection;
        return this.logAggregator.getLogs(filter);
    }

    // ── Event handlers ──

    protected handleNodeFilterChange = (e: React.ChangeEvent<HTMLSelectElement>): void => {
        this.nodeFilter = e.target.value;
        this.update();
    };

    protected handleLevelFilterChange = (e: React.ChangeEvent<HTMLSelectElement>): void => {
        this.levelFilter = e.target.value;
        this.update();
    };

    protected handleSourceFilterChange = (e: React.ChangeEvent<HTMLSelectElement>): void => {
        this.sourceFilter = e.target.value;
        this.update();
    };

    protected handleDirectionFilterChange = (e: React.ChangeEvent<HTMLSelectElement>): void => {
        this.directionFilter = e.target.value;
        this.update();
    };

    protected handleClearLogs = (): void => {
        this.logAggregator.clear();
    };

    protected handleAutoScrollChange = (e: React.ChangeEvent<HTMLInputElement>): void => {
        this.autoScroll = e.target.checked;
        this.update();
    };

    // ── Dialog ──

    protected openDialog(log: LogEntry): void {
        const parsed = parseLogMessage(log.message);
        if (parsed.json || parsed.bodyText) {
            this.dialogData = {
                header: parsed.header || log.nodeId,
                json: parsed.json,
                text: parsed.bodyText,
            };
            this.copyFeedback = '';
            this.update();
        }
    }

    protected closeDialog = (): void => {
        this.dialogData = null;
        this.update();
    };

    protected handleDialogKeyDown = (e: React.KeyboardEvent): void => {
        if (e.key === 'Escape') {
            this.closeDialog();
        }
    };

    protected handleCopyJson = async (): Promise<void> => {
        if (!this.dialogData) return;
        const text = this.dialogData.json
            ? JSON.stringify(this.dialogData.json, null, 2)
            : (this.dialogData.text || '');
        try {
            await navigator.clipboard.writeText(text);
            this.copyFeedback = '已复制';
            this.update();
            setTimeout(() => { this.copyFeedback = ''; this.update(); }, 2000);
        } catch { /* clipboard not available */ }
    };

    // ── Render ──

    protected renderLogEntry(log: LogEntry): React.ReactNode {
        const parsed = parseLogMessage(log.message);
        const hasDetail = parsed.json !== null || parsed.bodyText !== null;
        const isTrace = log.source === 'trace';
        const isRuntime = log.source === 'runtime' || log.source === 'allocator';
        const dirArrow = log.direction === 'inbound' ? '⇒' : log.direction === 'outbound' ? '⇐' : '';
        const channelCls = log.channel ? ` ch-${log.channel}` : '';

        return (
            <div
                key={log.id}
                className={`log-entry${hasDetail ? ' expandable' : ''}${isTrace ? ' trace-entry' : ''}${isRuntime ? ' runtime-entry' : ''}${channelCls}`}
                onClick={hasDetail ? () => this.openDialog(log) : undefined}
            >
                <span className="log-timestamp">{formatTime(log.timestamp)}</span>
                {isTrace && dirArrow
                    ? <span className={`log-direction ${log.direction}`} title={log.direction}>{dirArrow}</span>
                    : <span className={`log-level ${log.level}`}>{log.level}</span>
                }
                {isTrace && log.channel && (
                    <span className={`log-channel ch-${log.channel}`}>{log.channel}</span>
                )}
                <span className="log-node" title={log.nodeId}>{log.nodeId}</span>
                <span className="log-message">
                    {hasDetail && <span className="log-toggle">▶ </span>}
                    {parsed.header || log.message}
                    {hasDetail && <span className="log-json-hint">{' { … }'}</span>}
                </span>
            </div>
        );
    }

    protected renderJsonDialog(): React.ReactNode {
        if (!this.dialogData) return null;
        const { header, json, text } = this.dialogData;

        return (
            <div
                className="json-dialog-overlay"
                onClick={this.closeDialog}
                onKeyDown={this.handleDialogKeyDown}
                tabIndex={-1}
                ref={el => el?.focus()}
            >
                <div className="json-dialog" onClick={e => e.stopPropagation()}>
                    <div className="json-dialog-header">
                        <span className="json-dialog-title">{header}</span>
                        <div className="json-dialog-actions">
                            <button onClick={this.handleCopyJson} title="复制 JSON">
                                <span className="codicon codicon-copy" />
                                {this.copyFeedback || '复制'}
                            </button>
                            <button onClick={this.closeDialog} title="关闭">✕</button>
                        </div>
                    </div>
                    <pre className="json-dialog-body">
                        {json
                            ? <JsonNode value={json} indent={0} />
                            : text
                        }
                    </pre>
                </div>
            </div>
        );
    }

    protected render(): React.ReactNode {
        const filteredLogs = this.getFilteredLogs();
        const nodes = this.getUniqueNodes();
        const sources = this.logAggregator.getUniqueSources();

        return (
            <div className="log-panel">
                <div className="log-toolbar">
                    <select
                        className="node-filter"
                        value={this.nodeFilter}
                        onChange={this.handleNodeFilterChange}
                    >
                        <option value="all">全部节点</option>
                        {nodes.map(node => (
                            <option key={node} value={node}>{node}</option>
                        ))}
                    </select>
                    <select
                        className="level-filter"
                        value={this.levelFilter}
                        onChange={this.handleLevelFilterChange}
                    >
                        <option value="all">全部级别</option>
                        <option value="error">错误</option>
                        <option value="warn">警告</option>
                        <option value="info">信息</option>
                        <option value="debug">调试</option>
                    </select>
                    <select
                        className="source-filter"
                        value={this.sourceFilter}
                        onChange={this.handleSourceFilterChange}
                    >
                        <option value="all">全部来源</option>
                        {sources.map(s => (
                            <option key={s} value={s}>{s}</option>
                        ))}
                    </select>
                    <select
                        className="direction-filter"
                        value={this.directionFilter}
                        onChange={this.handleDirectionFilterChange}
                    >
                        <option value="all">全部方向</option>
                        <option value="inbound">⇒ 入站</option>
                        <option value="outbound">⇐ 出站</option>
                    </select>
                    <button onClick={this.handleClearLogs}>清空</button>
                    <div className="auto-scroll-indicator">
                        <input
                            type="checkbox"
                            checked={this.autoScroll}
                            onChange={this.handleAutoScrollChange}
                        />
                        <span>自动滚动</span>
                    </div>
                </div>
                <div className="log-content" ref={el => { this.logContentRef = el; }}>
                    {filteredLogs.length === 0 ? (
                        <div className="log-empty">暂无日志</div>
                    ) : (
                        filteredLogs.map(log => this.renderLogEntry(log))
                    )}
                </div>
                {this.renderJsonDialog()}
            </div>
        );
    }
}
