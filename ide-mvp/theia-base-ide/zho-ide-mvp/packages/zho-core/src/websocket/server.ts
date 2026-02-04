import { WebSocketServer, WebSocket } from 'ws';
import { Emitter, Event } from '@theia/core';

/**
 * WebSocket 消息
 */
export interface WsMessage {
    type: string;
    data: any;
    timestamp?: number;
}

/**
 * 客户端信息
 */
export interface ClientInfo {
    id: string;
    ws: WebSocket;
    connectedAt: number;
    lastActivity: number;
    metadata?: Record<string, any>;
}

/**
 * Zho WebSocket 服务器
 * 为 UE5 和其他外部客户端提供 WebSocket 接口
 */
export class ZhoWebSocketServer {
    private wss: WebSocketServer | null = null;
    private clients: Map<string, ClientInfo> = new Map();
    private clientIdCounter = 0;

    // 事件发射器
    private readonly onClientConnectedEmitter = new Emitter<ClientInfo>();
    private readonly onClientDisconnectedEmitter = new Emitter<ClientInfo>();
    private readonly onMessageEmitter = new Emitter<{ client: ClientInfo; message: WsMessage }>();
    private readonly onErrorEmitter = new Emitter<Error>();

    // 事件
    readonly onClientConnected: Event<ClientInfo> = this.onClientConnectedEmitter.event;
    readonly onClientDisconnected: Event<ClientInfo> = this.onClientDisconnectedEmitter.event;
    readonly onMessage: Event<{ client: ClientInfo; message: WsMessage }> = this.onMessageEmitter.event;
    readonly onError: Event<Error> = this.onErrorEmitter.event;

    /**
     * 启动 WebSocket 服务器
     * @param port 端口号（默认 8081）
     */
    start(port: number = 8081) {
        if (this.wss) {
            console.warn('[WS] Server already running');
            return;
        }

        this.wss = new WebSocketServer({ port });

        this.wss.on('connection', (ws: WebSocket) => {
            this.handleConnection(ws);
        });

        this.wss.on('error', (error: Error) => {
            console.error('[WS] Server error:', error);
            this.onErrorEmitter.fire(error);
        });

        console.log(`[WS] Server started on port ${port}`);
    }

    /**
     * 停止 WebSocket 服务器
     */
    stop() {
        if (!this.wss) {
            return;
        }

        // 关闭所有客户端连接
        for (const [, client] of this.clients) {
            client.ws.close();
        }
        this.clients.clear();

        // 关闭服务器
        this.wss.close();
        this.wss = null;

        console.log('[WS] Server stopped');
    }

    /**
     * 处理新连接
     */
    private handleConnection(ws: WebSocket) {
        const currentClientId = `client-${++this.clientIdCounter}`;
        const now = Date.now();

        const clientInfo: ClientInfo = {
            id: currentClientId,
            ws,
            connectedAt: now,
            lastActivity: now
        };

        this.clients.set(currentClientId, clientInfo);
        console.log(`[WS] Client connected: ${currentClientId} (total: ${this.clients.size})`);
        this.onClientConnectedEmitter.fire(clientInfo);

        // 发送欢迎消息
        this.sendToClient(currentClientId, {
            type: 'welcome',
            data: { clientId: currentClientId, serverTime: now }
        });

        // 处理消息
        ws.on('message', (data: Buffer) => {
            this.handleMessage(currentClientId, data);
        });

        // 处理断开连接
        ws.on('close', () => {
            this.handleDisconnection(currentClientId);
        });

        // 处理错误
        ws.on('error', (error: Error) => {
            console.error(`[WS] Client ${currentClientId} error:`, error);
            this.onErrorEmitter.fire(error);
        });

        // 处理 Pong（心跳响应）
        ws.on('pong', () => {
            clientInfo.lastActivity = Date.now();
        });
    }

    /**
     * 处理客户端消息
     */
    private handleMessage(clientId: string, data: Buffer) {
        const client = this.clients.get(clientId);
        if (!client) {
            return;
        }

        client.lastActivity = Date.now();

        try {
            // 尝试解析为 JSON
            const text = data.toString('utf8');
            const message: WsMessage = JSON.parse(text);

            console.log(`[WS] Message from ${clientId}: ${message.type}`);
            this.onMessageEmitter.fire({ client, message });
        } catch (error) {
            // 如果不是 JSON，可能是二进制 Protobuf 数据
            console.log(`[WS] Binary message from ${clientId} (${data.length} bytes)`);
            this.onMessageEmitter.fire({ 
                client, 
                message: { 
                    type: 'binary', 
                    data: new Uint8Array(data) 
                } 
            });
        }
    }

    /**
     * 处理客户端断开连接
     */
    private handleDisconnection(clientId: string) {
        const client = this.clients.get(clientId);
        if (!client) {
            return;
        }

        this.clients.delete(clientId);
        console.log(`[WS] Client disconnected: ${clientId} (total: ${this.clients.size})`);
        this.onClientDisconnectedEmitter.fire(client);
    }

    /**
     * 发送消息给指定客户端
     */
    sendToClient(clientId: string, message: WsMessage) {
        const client = this.clients.get(clientId);
        if (!client || client.ws.readyState !== WebSocket.OPEN) {
            console.warn(`[WS] Cannot send to ${clientId}: not connected`);
            return false;
        }

        try {
            const data = JSON.stringify({
                ...message,
                timestamp: message.timestamp || Date.now()
            });
            client.ws.send(data);
            return true;
        } catch (error) {
            console.error(`[WS] Failed to send to ${clientId}:`, error);
            return false;
        }
    }

    /**
     * 发送二进制数据给指定客户端
     */
    sendBinaryToClient(clientId: string, data: Uint8Array) {
        const client = this.clients.get(clientId);
        if (!client || client.ws.readyState !== WebSocket.OPEN) {
            console.warn(`[WS] Cannot send binary to ${clientId}: not connected`);
            return false;
        }

        try {
            client.ws.send(data);
            return true;
        } catch (error) {
            console.error(`[WS] Failed to send binary to ${clientId}:`, error);
            return false;
        }
    }

    /**
     * 广播消息给所有客户端
     */
    broadcast(message: WsMessage) {
        let sentCount = 0;
        for (const [clientId] of this.clients) {
            if (this.sendToClient(clientId, message)) {
                sentCount++;
            }
        }
        console.log(`[WS] Broadcast to ${sentCount}/${this.clients.size} clients`);
        return sentCount;
    }

    /**
     * 广播二进制数据给所有客户端
     */
    broadcastBinary(data: Uint8Array) {
        let sentCount = 0;
        for (const [clientId] of this.clients) {
            if (this.sendBinaryToClient(clientId, data)) {
                sentCount++;
            }
        }
        console.log(`[WS] Broadcast binary to ${sentCount}/${this.clients.size} clients`);
        return sentCount;
    }

    /**
     * 发送 Ping 给所有客户端（心跳检测）
     */
    pingAll() {
        for (const [, client] of this.clients) {
            if (client.ws.readyState === WebSocket.OPEN) {
                client.ws.ping();
            }
        }
    }

    /**
     * 获取所有客户端信息
     */
    getClients(): ClientInfo[] {
        return Array.from(this.clients.values());
    }

    /**
     * 获取客户端数量
     */
    getClientCount(): number {
        return this.clients.size;
    }

    /**
     * 获取指定客户端信息
     */
    getClient(clientId: string): ClientInfo | undefined {
        return this.clients.get(clientId);
    }

    /**
     * 断开指定客户端
     */
    disconnectClient(clientId: string) {
        const client = this.clients.get(clientId);
        if (client) {
            client.ws.close();
        }
    }

    /**
     * 销毁服务器
     */
    dispose() {
        this.stop();
        this.onClientConnectedEmitter.dispose();
        this.onClientDisconnectedEmitter.dispose();
        this.onMessageEmitter.dispose();
        this.onErrorEmitter.dispose();
    }
}
