export const ZENOH_DEBUGGER_PATH = '/services/zenoh-debugger';
export const ZENOH_DEBUGGER_WIDGET_ID = 'zho-zenoh-debugger';
export const ZENOH_DEBUGGER_WIDGET_LABEL = 'Zenoh 调试器';

export const ZenohDebuggerService = Symbol('ZenohDebuggerService');

// ===== Manifest 类型 =====

export interface ManifestField {
    name: string;
    id: number;
    type: string;
    repeated?: boolean;
    /** enum 类型时的枚举值 */
    enumValues?: Record<string, number>;
    /** message 类型时的完整类型名 */
    messageType?: string;
    /** message 类型时的子字段 */
    fields?: ManifestField[];
    /** map 类型时的 key/value 类型 */
    keyType?: string;
    valueType?: string;
}

export interface ManifestNode {
    messageName: string;
    protoType: string;
    zenohTopic: string;
    topicParams: string[];
    source: string;
    description: string;
    fields: ManifestField[];
}

export interface ManifestData {
    generatedAt: string;
    protoVersion: string;
    nodeCount: number;
    nodes: ManifestNode[];
}

// ===== 调试消息 =====

export interface DebugMessage {
    subscriptionId: string;
    topic: string;
    protoType: string;
    decoded: Record<string, unknown>;
    timestamp: number;
    rawSize: number;
}

export interface PublishResult {
    success: boolean;
    bytes: number;
    error?: string;
}

// ===== Client 接口（后端 → 前端推送） =====

export const ZenohDebuggerClient = Symbol('ZenohDebuggerClient');

export interface ZenohDebuggerClient {
    onDebugMessage(msg: DebugMessage): void;
}

// ===== RPC 接口 =====

export interface ZenohDebuggerService {
    getManifest(): Promise<ManifestData>;
    getConnectionStatus(): Promise<{ zenohConnected: boolean }>;
    subscribe(topic: string, protoType: string): Promise<{ subscriptionId: string }>;
    unsubscribe(subscriptionId: string): Promise<void>;
    publish(topic: string, protoType: string, payload: Record<string, unknown>): Promise<PublishResult>;
    setClient(client: ZenohDebuggerClient): void;
}

// ===== DI Token =====

export const ZenohDebuggerMessageEmitter = Symbol('ZenohDebuggerMessageEmitter');

// ===== 命令 =====

export const ZenohDebuggerCommands = {
    TOGGLE: {
        id: 'zho.zenohDebugger.toggle',
        label: 'Toggle Zenoh Debugger',
    },
};
