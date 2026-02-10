import { injectable, postConstruct } from '@theia/core/shared/inversify';
import { BackendApplicationContribution } from '@theia/core/lib/node';
import { ZenohClient } from '../zenoh/client';
import { NodeRegistry, NodeInfo } from '../registry/node-registry';
import { ZhoWebSocketServer, WsMessage } from '../websocket/server';
// Proto helper 保留用于未来 Protobuf 支持
// import { getProtoHelper, MessageTypes } from '../proto/proto-helper';

/**
 * Zho Core 后端服务
 * 负责管理 Zenoh 连接、节点注册和 WebSocket 服务
 */
@injectable()
export class ZhoCoreBackendService implements BackendApplicationContribution {
    private zenohClient: ZenohClient;
    private nodeRegistry: NodeRegistry;
    private wsServer: ZhoWebSocketServer;
    private isInitialized = false;

    constructor() {
        this.zenohClient = new ZenohClient();
        this.nodeRegistry = new NodeRegistry();
        this.wsServer = new ZhoWebSocketServer();
    }

    /**
     * 应用启动时调用
     */
    async onStart(): Promise<void> {
        await this.doInitialize();
    }

    @postConstruct()
    protected init(): void {
        console.log('[ZhoCore] Service constructed, waiting for onStart...');
    }

    protected async doInitialize(): Promise<void> {
        console.log('[ZhoCore] Initializing backend service...');

        try {
            // 1. 启动节点注册中心
            this.nodeRegistry.start();

            // 2. 启动 WebSocket 服务
            this.wsServer.start(8081);

            // 3. 连接到 Zenoh（如果可用）
            // 注意：如果 zenohd 未启动，这里会失败，但不影响其他功能
            // 使用后台连接，不阻塞后端启动
            this.connectZenohInBackground();

            // 4. 设置事件监听
            this.setupEventHandlers();

            this.isInitialized = true;
            console.log('[ZhoCore] Backend service initialized successfully');
        } catch (error) {
            console.error('[ZhoCore] Failed to initialize backend service:', error);
            throw error;
        }
    }

    /**
     * 在后台连接 Zenoh，不阻塞后端启动
     * zenoh.Session.open() 在无法连接时可能永远不会 resolve/reject，
     * 所以必须加超时并在后台运行
     */
    private connectZenohInBackground(): void {
        const ZENOH_CONNECT_TIMEOUT_MS = 5000;

        const connectWithTimeout = async (): Promise<void> => {
            const timeoutPromise = new Promise<never>((_, reject) =>
                setTimeout(() => reject(new Error('Zenoh connection timed out')), ZENOH_CONNECT_TIMEOUT_MS)
            );
            try {
                await Promise.race([
                    this.zenohClient.connect('ws://localhost:10000'),
                    timeoutPromise
                ]);
                await this.setupZenohSubscriptions();
                console.log('[ZhoCore] Zenoh connected and subscriptions ready');
            } catch (error) {
                console.warn('[ZhoCore] Zenoh connection failed (zenohd may not be running):', error);
                console.warn('[ZhoCore] IDE will continue without Zenoh. Start zenohd and restart IDE to enable Zenoh features.');
            }
        };

        // 不 await，让它在后台运行
        connectWithTimeout().catch(err => {
            console.warn('[ZhoCore] Unexpected error during Zenoh background connect:', err);
        });
    }

    /**
     * 设置 Zenoh 订阅
     */
    private async setupZenohSubscriptions(): Promise<void> {
        // 订阅心跳消息 (JSON 格式)
        // 如果节点未注册，心跳会自动触发注册
        await this.zenohClient.subscribe('zho/heartbeat/**', async (data) => {
            try {
                const message = this.parseZenohMessage(data);
                if (message && message.nodeId) {
                    // 检查节点是否已注册
                    const existingNode = this.nodeRegistry.getNode(message.nodeId);
                    if (!existingNode) {
                        // 节点未注册，根据心跳自动注册
                        console.log(`[ZhoCore] Auto-registering node from heartbeat: ${message.nodeId}`);
                        this.nodeRegistry.register({
                            nodeId: message.nodeId,
                            nodeType: message.nodeType || 'unknown',
                            capabilities: message.capabilities || []
                        });
                    } else {
                        // 更新心跳
                        this.nodeRegistry.updateHeartbeat(message.nodeId);
                    }
                }
            } catch (error) {
                console.error('[ZhoCore] Failed to process heartbeat:', error);
            }
        });

        // 订阅节点注册消息 (支持两种主题格式)
        // 格式1: zho/register/{nodeId}
        await this.zenohClient.subscribe('zho/register/**', async (data) => {
            this.handleNodeRegistration(data);
        });
        
        // 格式2: zho/node/{nodeId}/register (UAV 模拟器使用的格式)
        await this.zenohClient.subscribe('zho/node/**/register', async (data) => {
            this.handleNodeRegistration(data);
        });

        // 订阅日志消息 (JSON 格式)
        await this.zenohClient.subscribe('zho/log/**', async (data) => {
            try {
                const logMsg = this.parseZenohMessage(data);
                if (logMsg) {
                    // 广播日志到所有 WebSocket 客户端
                    this.wsServer.broadcast({
                        type: 'log',
                        data: logMsg
                    });
                }
            } catch (error) {
                console.error('[ZhoCore] Failed to process log message:', error);
            }
        });

        console.log('[ZhoCore] Zenoh subscriptions set up');
    }

    /**
     * 处理节点注册
     */
    private handleNodeRegistration(data: Uint8Array): void {
        try {
            const request = this.parseZenohMessage(data);
            if (!request || !request.nodeId) {
                console.warn('[ZhoCore] Invalid registration message:', data);
                return;
            }
            
            this.nodeRegistry.register({
                nodeId: request.nodeId,
                nodeType: request.nodeType || 'unknown',
                capabilities: request.capabilities || []
            });

            console.log(`[ZhoCore] Node ${request.nodeId} registered via Zenoh`);
        } catch (error) {
            console.error('[ZhoCore] Failed to process registration:', error);
        }
    }

    /**
     * 解析 Zenoh 消息 (支持 JSON 和 Protobuf)
     */
    private parseZenohMessage(data: Uint8Array): any {
        try {
            // 首先尝试 JSON 解析
            const text = new TextDecoder().decode(data);
            return JSON.parse(text);
        } catch {
            // JSON 解析失败，尝试 Protobuf
            try {
                // 这里可以添加 Protobuf 解析逻辑
                console.warn('[ZhoCore] Non-JSON message received, Protobuf parsing not implemented');
                return null;
            } catch (error) {
                console.error('[ZhoCore] Failed to parse message:', error);
                return null;
            }
        }
    }

    /**
     * 设置事件处理器
     */
    private setupEventHandlers(): void {
        // 节点注册事件
        this.nodeRegistry.onNodeRegistered(event => {
            console.log(`[ZhoCore] Node registered event: ${event.node.nodeId}`);
            // 广播到所有 WebSocket 客户端
            this.wsServer.broadcast({
                type: 'node_registered',
                data: event.node
            });
        });

        // 节点离线事件
        this.nodeRegistry.onNodeOffline(event => {
            console.log(`[ZhoCore] Node offline event: ${event.node.nodeId}`);
            this.wsServer.broadcast({
                type: 'node_offline',
                data: event.node
            });
        });

        // 节点上线事件
        this.nodeRegistry.onNodeOnline(event => {
            console.log(`[ZhoCore] Node online event: ${event.node.nodeId}`);
            this.wsServer.broadcast({
                type: 'node_online',
                data: event.node
            });
        });

        // WebSocket 消息处理
        this.wsServer.onMessage(({ client, message }) => {
            this.handleWebSocketMessage(client.id, message);
        });

        // WebSocket 客户端连接
        this.wsServer.onClientConnected(client => {
            console.log(`[ZhoCore] WS client connected: ${client.id}`);
            // 发送当前节点列表
            this.wsServer.sendToClient(client.id, {
                type: 'node_list',
                data: this.nodeRegistry.getAllNodes()
            });
        });
    }

    /**
     * 处理 WebSocket 消息
     */
    private async handleWebSocketMessage(clientId: string, message: WsMessage): Promise<void> {
        switch (message.type) {
            case 'get_nodes':
                // 获取节点列表
                this.wsServer.sendToClient(clientId, {
                    type: 'node_list',
                    data: this.nodeRegistry.getAllNodes()
                });
                break;

            case 'ping':
                // 心跳检测
                this.wsServer.sendToClient(clientId, {
                    type: 'pong',
                    data: { timestamp: Date.now() }
                });
                break;

            default:
                console.warn(`[ZhoCore] Unknown message type: ${message.type}`);
        }
    }

    /**
     * 获取所有节点
     */
    async getNodes(): Promise<NodeInfo[]> {
        return this.nodeRegistry.getAllNodes();
    }

    /**
     * 获取单个节点
     */
    async getNode(nodeId: string): Promise<NodeInfo | undefined> {
        return this.nodeRegistry.getNode(nodeId);
    }

    /**
     * 获取在线节点数量
     */
    async getOnlineNodeCount(): Promise<number> {
        return this.nodeRegistry.getOnlineCount();
    }

    /**
     * 检查服务状态
     */
    getStatus() {
        return {
            initialized: this.isInitialized,
            zenohConnected: this.zenohClient.isConnected(),
            totalNodes: this.nodeRegistry.getTotalCount(),
            onlineNodes: this.nodeRegistry.getOnlineCount(),
            wsClients: this.wsServer.getClientCount()
        };
    }

    /**
     * 销毁服务
     */
    dispose(): void {
        console.log('[ZhoCore] Disposing backend service...');
        this.wsServer.dispose();
        this.nodeRegistry.dispose();
        this.zenohClient.disconnect();
    }
}
