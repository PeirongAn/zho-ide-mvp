import * as React from 'react';
import { injectable, inject, postConstruct } from '@theia/core/shared/inversify';
import { ReactWidget } from '@theia/core/lib/browser/widgets/react-widget';
import { Message } from '@theia/core/lib/browser/widgets/widget';
import { ExtractableWidget } from '@theia/core/lib/browser/widgets';
import { LOG_PANEL_ID, LOG_PANEL_LABEL, LogEntry, LogLevel } from '../common/protocol';
import { LogAggregator } from './log-aggregator';

import './style.css';

/**
 * 格式化时间
 */
function formatTime(timestamp: number): string {
    const date = new Date(timestamp);
    return date.toLocaleTimeString('zh-CN', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit'
    });
}

@injectable()
export class LogPanelWidget extends ReactWidget implements ExtractableWidget {
    static readonly ID = LOG_PANEL_ID;
    static readonly LABEL = LOG_PANEL_LABEL;

    isExtractable: boolean = true;
    secondaryWindow: Window | undefined = undefined;

    @inject(LogAggregator)
    protected readonly logAggregator: LogAggregator;

    protected logs: LogEntry[] = [];
    protected nodeFilter: string = 'all';
    protected levelFilter: string = 'all';
    protected autoScroll: boolean = true;
    protected logContentRef: HTMLDivElement | null = null;

    @postConstruct()
    protected init(): void {
        this.id = LogPanelWidget.ID;
        this.title.label = LogPanelWidget.LABEL;
        this.title.caption = LogPanelWidget.LABEL;
        this.title.closable = true;
        this.title.iconClass = 'codicon codicon-output';

        // 订阅日志变化
        this.logAggregator.onLogsChanged(logs => {
            this.logs = logs;
            this.update();
            if (this.autoScroll) {
                this.scrollToBottom();
            }
        });

        // 初始加载
        this.logs = this.logAggregator.getLogs();
        this.update();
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
        const filter: { nodeId?: string; level?: LogLevel } = {};
        if (this.nodeFilter !== 'all') {
            filter.nodeId = this.nodeFilter;
        }
        if (this.levelFilter !== 'all') {
            filter.level = this.levelFilter as LogLevel;
        }
        return this.logAggregator.getLogs(filter);
    }

    protected handleNodeFilterChange = (e: React.ChangeEvent<HTMLSelectElement>): void => {
        this.nodeFilter = e.target.value;
        this.update();
    };

    protected handleLevelFilterChange = (e: React.ChangeEvent<HTMLSelectElement>): void => {
        this.levelFilter = e.target.value;
        this.update();
    };

    protected handleClearLogs = (): void => {
        this.logAggregator.clear();
    };

    protected handleAutoScrollChange = (e: React.ChangeEvent<HTMLInputElement>): void => {
        this.autoScroll = e.target.checked;
        this.update();
    };

    protected render(): React.ReactNode {
        const filteredLogs = this.getFilteredLogs();
        const nodes = this.getUniqueNodes();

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
                <div className="log-content">
                    {filteredLogs.length === 0 ? (
                        <div className="log-empty">暂无日志</div>
                    ) : (
                        filteredLogs.map(log => (
                            <div key={log.id} className="log-entry">
                                <span className="log-timestamp">{formatTime(log.timestamp)}</span>
                                <span className={`log-level ${log.level}`}>{log.level}</span>
                                <span className="log-node" title={log.nodeId}>{log.nodeId}</span>
                                <span className="log-message">{log.message}</span>
                            </div>
                        ))
                    )}
                </div>
            </div>
        );
    }
}
