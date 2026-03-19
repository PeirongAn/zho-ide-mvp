/**
 * 日志面板通用协议定义
 */

export const ZHO_LOG_PANEL_ID = 'zho-log-panel';
export const ZHO_LOG_PANEL_LABEL = '聚合日志';

// 别名导出
export const LOG_PANEL_ID = ZHO_LOG_PANEL_ID;
export const LOG_PANEL_LABEL = ZHO_LOG_PANEL_LABEL;

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

/** 消息传输通道 */
export type MessageChannel = 'zenoh' | 'websocket' | 'http' | 'internal';

/** 消息流向 */
export type MessageDirection = 'inbound' | 'outbound';

export interface LogEntry {
    id: string;
    timestamp: number;
    nodeId: string;
    level: LogLevel;
    message: string;
    source?: string;
    /** 消息通道（仅消息追踪条目） */
    channel?: MessageChannel;
    /** 消息流向（仅消息追踪条目） */
    direction?: MessageDirection;
    /** 消息类型标识，如 WS 消息的 type 或 Zenoh topic */
    msgType?: string;
}

export const LogLevelColors: Record<LogLevel, string> = {
    debug: '#888888',
    info: '#4fc3f7',
    warn: '#ffb74d',
    error: '#ef5350'
};

export const LogLevelLabels: Record<LogLevel, string> = {
    debug: '调试',
    info: '信息',
    warn: '警告',
    error: '错误'
};

export const LogPanelCommands = {
    TOGGLE: {
        id: 'zho.logPanel.toggle',
        label: '切换日志面板'
    },
    CLEAR: {
        id: 'zho.logPanel.clear',
        label: '清空日志'
    }
};
