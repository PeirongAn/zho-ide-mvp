import { injectable } from '@theia/core/shared/inversify';
import { Emitter, Event } from '@theia/core/lib/common';
import { LogEntry, LogLevel, MessageChannel, MessageDirection } from '../common/protocol';

/**
 * 日志过滤条件
 */
export interface LogFilter {
    nodeId?: string;
    level?: LogLevel;
    search?: string;
    source?: string;
    channel?: MessageChannel;
    direction?: MessageDirection;
}

/**
 * 日志聚合器
 * 收集所有节点的日志，提供过滤和订阅机制
 */
@injectable()
export class LogAggregator {
    
    protected logs: LogEntry[] = [];
    protected maxLogs = 1000;
    protected logIdCounter = 0;

    protected readonly onLogAddedEmitter = new Emitter<LogEntry>();
    readonly onLogAdded: Event<LogEntry> = this.onLogAddedEmitter.event;

    protected readonly onLogsChangedEmitter = new Emitter<LogEntry[]>();
    readonly onLogsChanged: Event<LogEntry[]> = this.onLogsChangedEmitter.event;

    // 设置为 false 禁用模拟数据
    protected readonly enableMockData = false;

    constructor() {
        // 添加模拟数据（可通过 enableMockData 开关控制）
        if (this.enableMockData) {
            this.addMockLogs();
        }
    }

    /**
     * 添加模拟日志数据（开发阶段）
     */
    protected addMockLogs(): void {
        const mockMessages = [
            { nodeId: 'ue5-main-001', level: 'info' as LogLevel, message: '节点已连接到 Zenoh 网络' },
            { nodeId: 'python-worker-001', level: 'info' as LogLevel, message: 'AI 模型加载完成，Ready' },
            { nodeId: 'ue5-main-001', level: 'debug' as LogLevel, message: '心跳发送 -> zho/node/ue5-main-001/heartbeat' },
            { nodeId: 'cli-dev-001', level: 'warn' as LogLevel, message: '连接超时，正在重试...' },
            { nodeId: 'cli-dev-001', level: 'error' as LogLevel, message: '重连失败：Connection refused' },
            { nodeId: 'python-worker-001', level: 'debug' as LogLevel, message: '处理任务 task-001，预计耗时 5s' },
            { nodeId: 'ue5-main-001', level: 'info' as LogLevel, message: '场景加载完成: MainLevel' },
        ];

        mockMessages.forEach((msg, i) => {
            this.logs.push({
                id: String(++this.logIdCounter),
                timestamp: Date.now() - (mockMessages.length - i) * 1000,
                nodeId: msg.nodeId,
                level: msg.level,
                message: msg.message
            });
        });
    }

    /**
     * 添加日志
     */
    addLog(nodeId: string, level: LogLevel, message: string, source?: string, channel?: MessageChannel, direction?: MessageDirection, msgType?: string): LogEntry {
        const entry: LogEntry = {
            id: String(++this.logIdCounter),
            timestamp: Date.now(),
            nodeId,
            level,
            message,
            source,
            channel,
            direction,
            msgType,
        };

        this.logs.push(entry);
        
        // 超过最大数量时移除最旧的
        if (this.logs.length > this.maxLogs) {
            this.logs.shift();
        }

        this.onLogAddedEmitter.fire(entry);
        this.onLogsChangedEmitter.fire(this.logs);
        
        return entry;
    }

    /**
     * 批量添加日志
     */
    addLogs(entries: Omit<LogEntry, 'id'>[]): void {
        entries.forEach(entry => {
            this.logs.push({
                ...entry,
                id: String(++this.logIdCounter)
            });
        });

        // 超过最大数量时移除最旧的
        while (this.logs.length > this.maxLogs) {
            this.logs.shift();
        }

        this.onLogsChangedEmitter.fire(this.logs);
    }

    /**
     * 获取日志（支持过滤）
     */
    getLogs(filter?: LogFilter): LogEntry[] {
        if (!filter) {
            return [...this.logs];
        }

        return this.logs.filter(log => {
            if (filter.nodeId && log.nodeId !== filter.nodeId) {
                return false;
            }
            if (filter.level && log.level !== filter.level) {
                return false;
            }
            if (filter.source && log.source !== filter.source) {
                return false;
            }
            if (filter.channel && log.channel !== filter.channel) {
                return false;
            }
            if (filter.direction && log.direction !== filter.direction) {
                return false;
            }
            if (filter.search) {
                const searchLower = filter.search.toLowerCase();
                if (!log.message.toLowerCase().includes(searchLower) &&
                    !log.nodeId.toLowerCase().includes(searchLower)) {
                    return false;
                }
            }
            return true;
        });
    }

    /**
     * 获取所有唯一的节点 ID
     */
    getUniqueNodeIds(): string[] {
        const nodes = new Set(this.logs.map(log => log.nodeId));
        return Array.from(nodes).sort();
    }

    getUniqueSources(): string[] {
        const sources = new Set(this.logs.map(log => log.source).filter(Boolean) as string[]);
        return Array.from(sources).sort();
    }

    /**
     * 清空日志
     */
    clear(): void {
        this.logs = [];
        this.onLogsChangedEmitter.fire(this.logs);
    }

    /**
     * 获取日志数量
     */
    getCount(): number {
        return this.logs.length;
    }

    /**
     * 设置最大日志数量
     */
    setMaxLogs(max: number): void {
        this.maxLogs = max;
        while (this.logs.length > this.maxLogs) {
            this.logs.shift();
        }
    }

    dispose(): void {
        this.onLogAddedEmitter.dispose();
        this.onLogsChangedEmitter.dispose();
    }
}
