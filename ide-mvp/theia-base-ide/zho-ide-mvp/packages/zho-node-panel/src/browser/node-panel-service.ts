import { injectable, postConstruct } from '@theia/core/shared/inversify';
import { Emitter, Event } from '@theia/core/lib/common';
import { FrontendApplicationContribution } from '@theia/core/lib/browser';
import { NodeInfo } from '../common/protocol';

/**
 * 节点面板服务
 * 管理节点数据，提供订阅机制
 * 通过 WebSocket 与后端通信获取实时节点数据
 */
@injectable()
export class NodePanelService implements FrontendApplicationContribution {
    
    protected nodes: Map<string, NodeInfo> = new Map();
    protected heartbeatTimeout = 10000; // 10秒无心跳视为离线
    protected checkInterval?: NodeJS.Timeout;
    protected ws?: WebSocket;
    protected reconnectTimer?: NodeJS.Timeout;
    
    // 设置为 false 禁用模拟数据，只显示真实连接的节点
    protected readonly enableMockData = false;
    
    // 后端 WebSocket 地址
    protected readonly wsUrl = 'ws://localhost:8081';

    protected readonly onNodesChangedEmitter = new Emitter<NodeInfo[]>();
    readonly onNodesChanged: Event<NodeInfo[]> = this.onNodesChangedEmitter.event;

    constructor() {
        // 启动心跳超时检测
        this.checkInterval = setInterval(() => {
            this.checkHeartbeatTimeouts();
            // 模拟数据持续更新心跳
            if (this.enableMockData) {
                this.updateMockHeartbeats();
            }
        }, 5000);

        // 添加模拟数据用于测试 UI（可通过 enableMockData 开关控制）
        if (this.enableMockData) {
            this.addMockData();
        }
    }

    @postConstruct()
    protected init(): void {
        console.log('[NodePanelService] Initialized');
    }

    /**
     * FrontendApplicationContribution 接口实现
     * 在应用启动时调用
     */
    onStart(): void {
        console.log('[NodePanelService] Application started, connecting to backend...');
        // 连接后端 WebSocket
        this.connectToBackend();
    }

    /**
     * 连接到后端 WebSocket 服务
     */
    protected connectToBackend(): void {
        try {
            console.log('[NodePanelService] Connecting to backend:', this.wsUrl);
            this.ws = new WebSocket(this.wsUrl);

            this.ws.onopen = () => {
                console.log('[NodePanelService] Connected to backend');
                // 请求当前节点列表
                this.ws?.send(JSON.stringify({ type: 'get_nodes' }));
            };

            this.ws.onmessage = (event) => {
                try {
                    const message = JSON.parse(event.data);
                    this.handleBackendMessage(message);
                } catch (error) {
                    console.error('[NodePanelService] Failed to parse message:', error);
                }
            };

            this.ws.onclose = () => {
                console.log('[NodePanelService] Disconnected from backend, reconnecting...');
                this.scheduleReconnect();
            };

            this.ws.onerror = (error) => {
                console.error('[NodePanelService] WebSocket error:', error);
            };
        } catch (error) {
            console.error('[NodePanelService] Failed to connect:', error);
            this.scheduleReconnect();
        }
    }

    /**
     * 处理后端消息
     */
    protected handleBackendMessage(message: { type: string; data: any }): void {
        switch (message.type) {
            case 'node_list':
                // 完整节点列表
                this.nodes.clear();
                if (Array.isArray(message.data)) {
                    message.data.forEach((node: NodeInfo) => {
                        this.nodes.set(node.nodeId, node);
                    });
                }
                this.fireNodesChanged();
                console.log('[NodePanelService] Received node list:', this.nodes.size, 'nodes');
                break;

            case 'node_registered':
            case 'node_online':
                // 节点注册/上线
                if (message.data && message.data.nodeId) {
                    this.nodes.set(message.data.nodeId, {
                        ...message.data,
                        online: true,
                        lastHeartbeat: Date.now()
                    });
                    this.fireNodesChanged();
                    console.log('[NodePanelService] Node online:', message.data.nodeId);
                }
                break;

            case 'node_offline':
                // 节点离线
                if (message.data && message.data.nodeId) {
                    const node = this.nodes.get(message.data.nodeId);
                    if (node) {
                        node.online = false;
                        this.fireNodesChanged();
                        console.log('[NodePanelService] Node offline:', message.data.nodeId);
                    }
                }
                break;

            case 'pong':
                // 心跳响应
                break;

            default:
                console.log('[NodePanelService] Unknown message type:', message.type);
        }
    }

    /**
     * 安排重连
     */
    protected scheduleReconnect(): void {
        if (this.reconnectTimer) {
            clearTimeout(this.reconnectTimer);
        }
        this.reconnectTimer = setTimeout(() => {
            this.connectToBackend();
        }, 5000);
    }

    /**
     * 添加模拟数据（开发阶段使用）
     */
    protected addMockData(): void {
        const now = Date.now();
        const mockNodes: NodeInfo[] = [
            {
                nodeId: 'ue5-main-001',
                nodeType: 'unreal',
                online: true,
                lastHeartbeat: now,
                capabilities: ['render', 'physics']
            },
            {
                nodeId: 'python-worker-001',
                nodeType: 'python',
                online: true,
                lastHeartbeat: now,
                capabilities: ['ai', 'compute']
            },
            {
                nodeId: 'cli-dev-001',
                nodeType: 'cli',
                online: true,
                lastHeartbeat: now,
                capabilities: ['admin']
            }
        ];

        mockNodes.forEach(node => {
            this.nodes.set(node.nodeId, node);
        });
        
        // 初始触发一次更新
        setTimeout(() => this.fireNodesChanged(), 100);
    }

    /**
     * 更新模拟数据心跳（保持在线）
     */
    protected updateMockHeartbeats(): void {
        const mockIds = ['ue5-main-001', 'python-worker-001', 'cli-dev-001'];
        const now = Date.now();
        for (const id of mockIds) {
            const node = this.nodes.get(id);
            if (node) {
                node.lastHeartbeat = now;
                node.online = true;
            }
        }
    }

    /**
     * 注册新节点
     */
    registerNode(node: NodeInfo): void {
        this.nodes.set(node.nodeId, {
            ...node,
            online: true,
            lastHeartbeat: Date.now()
        });
        this.fireNodesChanged();
    }

    /**
     * 注销节点
     */
    unregisterNode(nodeId: string): void {
        if (this.nodes.delete(nodeId)) {
            this.fireNodesChanged();
        }
    }

    /**
     * 更新节点心跳
     */
    updateHeartbeat(nodeId: string): void {
        const node = this.nodes.get(nodeId);
        if (node) {
            node.lastHeartbeat = Date.now();
            if (!node.online) {
                node.online = true;
                this.fireNodesChanged();
            }
        }
    }

    /**
     * 获取所有节点
     */
    async getAllNodes(): Promise<NodeInfo[]> {
        return Array.from(this.nodes.values());
    }

    /**
     * 获取指定节点
     */
    getNode(nodeId: string): NodeInfo | undefined {
        return this.nodes.get(nodeId);
    }

    /**
     * 检查心跳超时
     */
    protected checkHeartbeatTimeouts(): void {
        const now = Date.now();
        let changed = false;

        for (const node of this.nodes.values()) {
            if (node.online && (now - node.lastHeartbeat > this.heartbeatTimeout)) {
                node.online = false;
                changed = true;
            }
        }

        if (changed) {
            this.fireNodesChanged();
        }
    }

    protected fireNodesChanged(): void {
        this.onNodesChangedEmitter.fire(Array.from(this.nodes.values()));
    }

    dispose(): void {
        if (this.checkInterval) {
            clearInterval(this.checkInterval);
        }
        if (this.reconnectTimer) {
            clearTimeout(this.reconnectTimer);
        }
        if (this.ws) {
            this.ws.close();
        }
        this.onNodesChangedEmitter.dispose();
    }
}
