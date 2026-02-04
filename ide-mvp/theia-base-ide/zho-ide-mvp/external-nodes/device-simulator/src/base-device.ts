/**
 * 基础设备类
 * 所有模拟设备的基类
 */

import { EventEmitter } from 'events';

// Zenoh 类型定义（动态加载）
let zenohModule: any = null;

async function loadZenoh(): Promise<any> {
    if (!zenohModule) {
        zenohModule = await import('@eclipse-zenoh/zenoh-ts');
    }
    return zenohModule;
}

export interface DeviceState {
    deviceId: string;
    deviceType: string;
    online: boolean;
    timestamp: number;
}

export abstract class BaseDevice extends EventEmitter {
    protected session: any = null;
    protected deviceId: string;
    protected deviceType: string;
    protected heartbeatInterval: NodeJS.Timeout | null = null;
    protected simulationInterval: NodeJS.Timeout | null = null;
    protected isConnected: boolean = false;

    constructor(deviceId: string, deviceType: string) {
        super();
        this.deviceId = deviceId;
        this.deviceType = deviceType;
    }

    /**
     * 连接到 Zenoh 网络
     */
    async connect(zenohUrl: string = 'ws://localhost:10000'): Promise<void> {
        try {
            const zenoh = await loadZenoh();
            const url = zenohUrl.replace('ws://', 'ws/').replace('wss://', 'wss/');
            
            console.log(`[${this.deviceId}] Connecting to Zenoh at ${zenohUrl}...`);
            
            const config = new zenoh.Config(url);
            this.session = await zenoh.Session.open(config);
            this.isConnected = true;
            
            console.log(`[${this.deviceId}] Connected to Zenoh`);

            // 注册设备
            await this.register();
            
            // 启动心跳
            this.startHeartbeat();
            
            // 订阅命令
            await this.subscribeCommands();
            
            this.emit('connected');
        } catch (error: any) {
            console.error(`[${this.deviceId}] Zenoh connection failed:`, error?.message || error);
            this.isConnected = false;
            throw error;
        }
    }

    /**
     * 注册设备
     */
    protected async register(): Promise<void> {
        const topic = `zho/node/${this.deviceId}/register`;
        const payload = JSON.stringify({
            nodeId: this.deviceId,
            nodeType: this.deviceType,
            capabilities: this.getCapabilities(),
            timestamp: Date.now()
        });

        await this.publish(topic, payload);
        console.log(`[${this.deviceId}] Registered as ${this.deviceType}`);
    }

    /**
     * 启动心跳
     */
    protected startHeartbeat(): void {
        this.heartbeatInterval = setInterval(async () => {
            try {
                const topic = `zho/heartbeat/${this.deviceId}`;
                await this.publish(topic, JSON.stringify({
                    nodeId: this.deviceId,
                    timestamp: Date.now()
                }));
            } catch (error) {
                console.error(`[${this.deviceId}] Heartbeat failed:`, error);
            }
        }, 3000);
    }

    /**
     * 订阅命令
     */
    protected async subscribeCommands(): Promise<void> {
        const topic = `zho/device/${this.deviceId}/cmd`;
        
        if (this.session) {
            await this.session.declareSubscriber(topic, {
                callback: (sample: any) => {
                    try {
                        const payload = this.decodePayload(sample.payload);
                        const cmd = JSON.parse(payload);
                        console.log(`[${this.deviceId}] Received command:`, cmd);
                        this.handleCommand(cmd);
                    } catch (error) {
                        console.error(`[${this.deviceId}] Failed to process command:`, error);
                    }
                }
            });
            console.log(`[${this.deviceId}] Subscribed to commands at ${topic}`);
        }
    }

    /**
     * 发布消息
     */
    protected async publish(topic: string, data: string): Promise<void> {
        if (this.session) {
            const payload = new TextEncoder().encode(data);
            await this.session.put(topic, payload);
        }
    }

    /**
     * 发送日志
     */
    protected async sendLog(level: 'debug' | 'info' | 'warn' | 'error', message: string): Promise<void> {
        const topic = `zho/log/${this.deviceId}`;
        await this.publish(topic, JSON.stringify({
            nodeId: this.deviceId,
            level,
            message,
            timestamp: Date.now()
        }));
    }

    /**
     * 解码 payload
     */
    protected decodePayload(payload: any): string {
        if (payload instanceof Uint8Array) {
            return new TextDecoder().decode(payload);
        } else if (payload?.buffer) {
            return new TextDecoder().decode(new Uint8Array(payload.buffer));
        }
        return String(payload);
    }

    /**
     * 开始模拟
     */
    abstract simulate(): void;

    /**
     * 获取设备能力
     */
    abstract getCapabilities(): string[];

    /**
     * 处理命令
     */
    abstract handleCommand(cmd: { command: string; params?: any }): void;

    /**
     * 断开连接
     */
    async disconnect(): Promise<void> {
        if (this.heartbeatInterval) {
            clearInterval(this.heartbeatInterval);
            this.heartbeatInterval = null;
        }
        if (this.simulationInterval) {
            clearInterval(this.simulationInterval);
            this.simulationInterval = null;
        }
        if (this.session) {
            await this.session.close();
            this.session = null;
        }
        this.isConnected = false;
        console.log(`[${this.deviceId}] Disconnected`);
        this.emit('disconnected');
    }
}
