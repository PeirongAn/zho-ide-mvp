/**
 * ConnectorManager - IDE 连接器管理器
 */

import { injectable } from '@theia/core/shared/inversify';
import { Emitter, Event } from '@theia/core/lib/common';
import {
    IIDEConnector,
    ConnectorStatus,
    Task,
    TaskResult,
    Capability
} from './types';

/**
 * Connector 管理器
 * 负责注册、管理和协调多个 IDE Connector
 */
@injectable()
export class ConnectorManager {
    
    private connectors: Map<string, IIDEConnector> = new Map();
    
    private readonly connectorAddedEmitter = new Emitter<IIDEConnector>();
    private readonly connectorRemovedEmitter = new Emitter<string>();
    
    readonly onConnectorAdded: Event<IIDEConnector> = this.connectorAddedEmitter.event;
    readonly onConnectorRemoved: Event<string> = this.connectorRemovedEmitter.event;

    /**
     * 注册 Connector
     */
    register(connector: IIDEConnector): void {
        if (this.connectors.has(connector.id)) {
            console.warn(`[ConnectorManager] Connector already registered: ${connector.id}`);
            return;
        }
        
        this.connectors.set(connector.id, connector);
        console.log(`[ConnectorManager] Registered connector: ${connector.id} (${connector.name})`);
        this.connectorAddedEmitter.fire(connector);
    }

    /**
     * 注销 Connector
     */
    async unregister(connectorId: string): Promise<void> {
        const connector = this.connectors.get(connectorId);
        if (!connector) {
            console.warn(`[ConnectorManager] Connector not found: ${connectorId}`);
            return;
        }
        
        // 断开连接
        if (connector.status === 'connected') {
            await connector.disconnect();
        }
        
        this.connectors.delete(connectorId);
        console.log(`[ConnectorManager] Unregistered connector: ${connectorId}`);
        this.connectorRemovedEmitter.fire(connectorId);
    }

    /**
     * 获取所有 Connector
     */
    getAll(): IIDEConnector[] {
        return Array.from(this.connectors.values());
    }

    /**
     * 获取指定 Connector
     */
    get(connectorId: string): IIDEConnector | undefined {
        return this.connectors.get(connectorId);
    }

    /**
     * 获取已连接的 Connector
     */
    getConnected(): IIDEConnector[] {
        return this.getAll().filter(c => c.status === 'connected');
    }

    /**
     * 获取指定类型的 Connector
     */
    getByType(type: string): IIDEConnector[] {
        return this.getAll().filter(c => c.type === type);
    }

    /**
     * 连接所有 Connector
     */
    async connectAll(): Promise<void> {
        const promises = this.getAll().map(async connector => {
            try {
                await connector.connect();
            } catch (error) {
                console.error(`[ConnectorManager] Failed to connect ${connector.id}:`, error);
            }
        });
        
        await Promise.all(promises);
    }

    /**
     * 断开所有 Connector
     */
    async disconnectAll(): Promise<void> {
        const promises = this.getAll().map(async connector => {
            try {
                await connector.disconnect();
            } catch (error) {
                console.error(`[ConnectorManager] Failed to disconnect ${connector.id}:`, error);
            }
        });
        
        await Promise.all(promises);
    }

    /**
     * 查找可以执行指定任务的 Connector
     */
    findCapable(task: Task): IIDEConnector[] {
        return this.getConnected().filter(c => c.canExecute(task));
    }

    /**
     * 自动选择最佳 Connector 执行任务
     */
    selectBest(task: Task): IIDEConnector | undefined {
        const capable = this.findCapable(task);
        
        if (capable.length === 0) {
            return undefined;
        }
        
        // 如果指定了目标 Connector
        if (task.targetConnectorId) {
            return capable.find(c => c.id === task.targetConnectorId);
        }
        
        // 按能力优先级排序
        const sorted = capable.sort((a, b) => {
            const aCap = a.capabilities.find(cap => cap.taskTypes.includes(task.type));
            const bCap = b.capabilities.find(cap => cap.taskTypes.includes(task.type));
            return (bCap?.priority || 0) - (aCap?.priority || 0);
        });
        
        return sorted[0];
    }

    /**
     * 执行任务（自动路由）
     */
    async executeTask(task: Task): Promise<TaskResult> {
        const connector = this.selectBest(task);
        
        if (!connector) {
            return {
                taskId: task.id,
                status: 'failed',
                success: false,
                error: `No connector available for task type: ${task.type}`,
                startedAt: Date.now(),
                completedAt: Date.now(),
                durationMs: 0
            };
        }
        
        console.log(`[ConnectorManager] Routing task ${task.id} to ${connector.id}`);
        return connector.execute(task);
    }

    /**
     * 获取所有可用能力
     */
    getAllCapabilities(): Capability[] {
        const capabilities: Capability[] = [];
        
        for (const connector of this.getConnected()) {
            for (const cap of connector.capabilities) {
                // 添加 connector 信息
                capabilities.push({
                    ...cap,
                    id: `${connector.id}:${cap.id}`
                });
            }
        }
        
        return capabilities;
    }

    /**
     * 获取支持指定任务类型的能力
     */
    getCapabilitiesForTaskType(taskType: string): Array<Capability & { connectorId: string }> {
        const result: Array<Capability & { connectorId: string }> = [];
        
        for (const connector of this.getConnected()) {
            for (const cap of connector.capabilities) {
                if (cap.taskTypes.includes(taskType)) {
                    result.push({
                        ...cap,
                        connectorId: connector.id
                    });
                }
            }
        }
        
        return result;
    }

    /**
     * 获取状态摘要
     */
    getStatusSummary(): {
        total: number;
        connected: number;
        disconnected: number;
        error: number;
        connectors: Array<{ id: string; name: string; type: string; status: ConnectorStatus }>;
    } {
        const all = this.getAll();
        const connected = all.filter(c => c.status === 'connected');
        const disconnected = all.filter(c => c.status === 'disconnected');
        const error = all.filter(c => c.status === 'error');
        
        return {
            total: all.length,
            connected: connected.length,
            disconnected: disconnected.length,
            error: error.length,
            connectors: all.map(c => ({
                id: c.id,
                name: c.name,
                type: c.type,
                status: c.status
            }))
        };
    }

    dispose(): void {
        this.connectorAddedEmitter.dispose();
        this.connectorRemovedEmitter.dispose();
    }
}
