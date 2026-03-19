import { Emitter, Event } from '@theia/core';

/**
 * 节点信息
 */
export interface NodeInfo {
    nodeId: string;
    nodeType: string;
    online: boolean;
    lastHeartbeat: number;
    capabilities?: string[];
    displayName?: string;
    metadata?: Record<string, any>;
    /** 所属实体 ID（UE 注册设备时 metadata.owner 提取） */
    owner?: string;
    /** 设备类型（UE 注册设备时 metadata.device_type 提取） */
    deviceType?: string;
}

/**
 * 节点事件
 */
export interface NodeEvent {
    node: NodeInfo;
    timestamp: number;
}

/**
 * 节点注册中心
 * 负责管理所有连接的节点
 */
export class NodeRegistry {
    private nodes: Map<string, NodeInfo> = new Map();
    private heartbeatTimeout = 10000; // 10秒超时
    private checkInterval: NodeJS.Timeout | null = null;
    private evictedIds = new Set<string>();

    // 事件发射器
    private readonly onNodeRegisteredEmitter = new Emitter<NodeEvent>();
    private readonly onNodeOfflineEmitter = new Emitter<NodeEvent>();
    private readonly onNodeOnlineEmitter = new Emitter<NodeEvent>();
    private readonly onHeartbeatEmitter = new Emitter<NodeEvent>();

    // 事件
    readonly onNodeRegistered: Event<NodeEvent> = this.onNodeRegisteredEmitter.event;
    readonly onNodeOffline: Event<NodeEvent> = this.onNodeOfflineEmitter.event;
    readonly onNodeOnline: Event<NodeEvent> = this.onNodeOnlineEmitter.event;
    readonly onHeartbeat: Event<NodeEvent> = this.onHeartbeatEmitter.event;

    constructor(heartbeatTimeout?: number) {
        if (heartbeatTimeout) {
            this.heartbeatTimeout = heartbeatTimeout;
        }
    }

    /**
     * 启动心跳检测
     */
    start() {
        if (this.checkInterval) {
            return;
        }
        // 每3秒检查一次心跳超时
        this.checkInterval = setInterval(() => {
            this.checkTimeouts();
        }, 3000);
        console.log('[NodeRegistry] Started');
    }

    /**
     * 停止心跳检测
     */
    stop() {
        if (this.checkInterval) {
            clearInterval(this.checkInterval);
            this.checkInterval = null;
        }
        console.log('[NodeRegistry] Stopped');
    }

    /**
     * 注册节点
     * @param node 节点信息
     */
    register(node: Omit<NodeInfo, 'online' | 'lastHeartbeat'>): NodeInfo | undefined {
        if (this.evictedIds.has(node.nodeId)) return undefined;

        const existingNode = this.nodes.get(node.nodeId);
        const now = Date.now();

        const nodeInfo: NodeInfo = {
            ...node,
            online: true,
            lastHeartbeat: now
        };

        this.nodes.set(node.nodeId, nodeInfo);

        if (existingNode && !existingNode.online) {
            // 节点重新上线
            console.log(`[NodeRegistry] Node ${node.nodeId} is back online`);
            this.onNodeOnlineEmitter.fire({ node: nodeInfo, timestamp: now });
        } else if (!existingNode) {
            // 新节点注册
            console.log(`[NodeRegistry] Node ${node.nodeId} registered (${node.nodeType})`);
            this.onNodeRegisteredEmitter.fire({ node: nodeInfo, timestamp: now });
        }

        return nodeInfo;
    }

    /**
     * 注销节点
     * @param nodeId 节点ID
     */
    unregister(nodeId: string): boolean {
        const node = this.nodes.get(nodeId);
        if (!node) {
            return false;
        }

        this.nodes.delete(nodeId);
        console.log(`[NodeRegistry] Node ${nodeId} unregistered`);
        this.onNodeOfflineEmitter.fire({ node, timestamp: Date.now() });
        return true;
    }

    /**
     * 更新节点心跳
     * @param nodeId 节点ID
     */
    updateHeartbeat(nodeId: string): boolean {
        if (this.evictedIds.has(nodeId)) return false;

        const node = this.nodes.get(nodeId);
        if (!node) {
            console.warn(`[NodeRegistry] Heartbeat from unknown node: ${nodeId}`);
            return false;
        }

        const now = Date.now();
        const wasOffline = !node.online;
        
        node.lastHeartbeat = now;
        node.online = true;

        if (wasOffline) {
            console.log(`[NodeRegistry] Node ${nodeId} is back online`);
            this.onNodeOnlineEmitter.fire({ node, timestamp: now });
        }

        this.onHeartbeatEmitter.fire({ node, timestamp: now });
        return true;
    }

    /**
     * 检查心跳超时
     */
    private static readonly STATIC_NODE_TYPES = new Set([
        'object', 'obstacle', 'building', 'wall', 'rock', 'tree',
        'prop', 'sensor', 'supply_point', 'vehicle_wreck',
    ]);

    private checkTimeouts() {
        const now = Date.now();
        for (const [nodeId, node] of this.nodes) {
            if (NodeRegistry.STATIC_NODE_TYPES.has(node.nodeType)) continue;
            if (node.online && (now - node.lastHeartbeat > this.heartbeatTimeout)) {
                node.online = false;
                console.warn(`[NodeRegistry] Node ${nodeId} timeout (last: ${new Date(node.lastHeartbeat).toISOString()})`);
                this.onNodeOfflineEmitter.fire({ node, timestamp: now });
            }
        }
    }

    /**
     * 获取所有节点
     * @param filter 可选的过滤条件
     */
    getAllNodes(filter?: { 
        online?: boolean; 
        nodeType?: string;
    }): NodeInfo[] {
        let nodes = Array.from(this.nodes.values());

        if (filter) {
            if (filter.online !== undefined) {
                nodes = nodes.filter(n => n.online === filter.online);
            }
            if (filter.nodeType) {
                nodes = nodes.filter(n => n.nodeType === filter.nodeType);
            }
        }

        return nodes;
    }

    /**
     * 获取单个节点信息
     * @param nodeId 节点ID
     */
    getNode(nodeId: string): NodeInfo | undefined {
        return this.nodes.get(nodeId);
    }

    /**
     * 检查节点是否在线
     * @param nodeId 节点ID
     */
    isOnline(nodeId: string): boolean {
        const node = this.nodes.get(nodeId);
        return node?.online ?? false;
    }

    /**
     * 获取在线节点数量
     */
    getOnlineCount(): number {
        return Array.from(this.nodes.values()).filter(n => n.online).length;
    }

    /**
     * 获取节点总数
     */
    getTotalCount(): number {
        return this.nodes.size;
    }

    private currentSessionId?: string;

    /**
     * 重置会话：清空所有节点并关联新 sessionId
     */
    resetSession(sessionId: string): void {
        const prevCount = this.nodes.size;
        this.nodes.clear();
        this.evictedIds.clear();
        this.currentSessionId = sessionId;
        console.log(`[NodeRegistry] Session reset → ${sessionId} (cleared ${prevCount} nodes)`);
    }

    getSessionId(): string | undefined {
        return this.currentSessionId;
    }

    /**
     * 将 nodeId 加入黑名单，后续 register/updateHeartbeat 静默丢弃
     */
    evict(nodeId: string): void {
        this.evictedIds.add(nodeId);
        this.nodes.delete(nodeId);
    }

    /**
     * 将 nodeId 从黑名单移除（新实体注册前调用）
     */
    allow(nodeId: string): void {
        this.evictedIds.delete(nodeId);
    }

    isEvicted(nodeId: string): boolean {
        return this.evictedIds.has(nodeId);
    }

    /**
     * 清空所有节点
     */
    clear() {
        this.nodes.clear();
        this.evictedIds.clear();
        console.log('[NodeRegistry] Cleared all nodes');
    }

    /**
     * 销毁注册中心
     */
    dispose() {
        this.stop();
        this.clear();
        this.onNodeRegisteredEmitter.dispose();
        this.onNodeOfflineEmitter.dispose();
        this.onNodeOnlineEmitter.dispose();
        this.onHeartbeatEmitter.dispose();
    }
}
