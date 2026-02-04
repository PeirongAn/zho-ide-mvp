/**
 * Zenoh 客户端封装
 * 提供 Pub/Sub 功能
 */

// 动态加载 zenoh-ts（绕过 webpack 打包）
let zenohModule: any = null;

async function loadZenohModule(): Promise<any> {
    if (zenohModule) return zenohModule;
    
    try {
        // 使用 Function 构造来绕过 webpack 静态分析
        const dynamicImport = new Function('modulePath', 'return import(modulePath)');
        zenohModule = await dynamicImport('@eclipse-zenoh/zenoh-ts');
        return zenohModule;
    } catch (error) {
        console.error('[Zenoh] Failed to load zenoh-ts module:', error);
        throw error;
    }
}

export class ZenohClient {
    private session: any = null;
    private _isConnected: boolean = false;
    private subscribers: Map<string, any> = new Map();

    /**
     * 连接到 Zenoh router
     * @param url WebSocket URL (默认: ws://localhost:10000)
     */
    async connect(url: string = "ws://localhost:10000"): Promise<void> {
        try {
            // 动态加载 zenoh-ts
            const zenoh = await loadZenohModule();

            // 转换 URL 格式: ws://localhost:10000 -> ws/localhost:10000
            const zenohUrl = url.replace("ws://", "ws/").replace("wss://", "wss/");
            
            console.log(`[Zenoh] Connecting to ${url}...`);
            
            const config = new zenoh.Config(zenohUrl);
            this.session = await zenoh.Session.open(config);
            this._isConnected = true;
            
            console.log(`[Zenoh] Connected successfully to ${url}`);
        } catch (error: any) {
            console.error("[Zenoh] Connection failed:", error?.message || error);
            this._isConnected = false;
            throw error;
        }
    }

    /**
     * 发布消息
     * @param topic 主题名称
     * @param data 消息数据（Uint8Array 或 string）
     */
    async publish(topic: string, data: Uint8Array | string): Promise<void> {
        if (!this.session) {
            console.warn(`[Zenoh] Cannot publish - not connected`);
            return;
        }

        try {
            const payload = typeof data === 'string' ? new TextEncoder().encode(data) : data;
            await this.session.put(topic, payload);
            console.log(`[Zenoh] Published to ${topic} (${payload.length} bytes)`);
        } catch (error: any) {
            console.error(`[Zenoh] Publish failed:`, error?.message || error);
        }
    }

    /**
     * 订阅主题
     * @param topic 主题名称（支持通配符，如 "zho/**"）
     * @param callback 接收消息的回调函数
     * @returns Subscriber 对象
     */
    async subscribe(topic: string, callback: (data: Uint8Array, keyexpr: string) => void): Promise<any> {
        if (!this.session) {
            console.warn(`[Zenoh] Cannot subscribe - not connected`);
            return null;
        }

        try {
            const subscriber = await this.session.declareSubscriber(topic, {
                callback: (sample: any) => {
                    try {
                        // 获取 payload
                        let payload: Uint8Array;
                        if (sample.payload instanceof Uint8Array) {
                            payload = sample.payload;
                        } else if (sample.payload?.buffer) {
                            payload = new Uint8Array(sample.payload.buffer);
                        } else {
                            payload = new TextEncoder().encode(String(sample.payload));
                        }
                        
                        const keyexpr = sample.keyexpr?.toString() || topic;
                        callback(payload, keyexpr);
                    } catch (err) {
                        console.error(`[Zenoh] Error in subscription callback:`, err);
                    }
                }
            });

            this.subscribers.set(topic, subscriber);
            console.log(`[Zenoh] Subscribed to ${topic}`);
            return subscriber;
        } catch (error: any) {
            console.error(`[Zenoh] Subscribe failed:`, error?.message || error);
            return null;
        }
    }

    /**
     * 查询数据（Get 操作）
     * @param selector 查询选择器
     * @returns 数据数组
     */
    async query(selector: string): Promise<Uint8Array[]> {
        if (!this.session) {
            console.warn(`[Zenoh] Cannot query - not connected`);
            return [];
        }

        try {
            const replies = await this.session.get(selector);
            const results: Uint8Array[] = [];
            
            for await (const reply of replies) {
                if (reply.sample) {
                    const payload = reply.sample.payload;
                    if (payload instanceof Uint8Array) {
                        results.push(payload);
                    } else if (payload?.buffer) {
                        results.push(new Uint8Array(payload.buffer));
                    }
                }
            }
            
            return results;
        } catch (error: any) {
            console.error(`[Zenoh] Query failed:`, error?.message || error);
            return [];
        }
    }

    /**
     * 断开连接
     */
    async disconnect(): Promise<void> {
        if (this.session) {
            try {
                // 取消所有订阅
                for (const [, subscriber] of this.subscribers) {
                    try {
                        await subscriber.undeclare();
                    } catch (e) {
                        // 忽略
                    }
                }
                this.subscribers.clear();
                
                await this.session.close();
                console.log("[Zenoh] Disconnected");
            } catch (error) {
                console.error("[Zenoh] Error during disconnect:", error);
            }
        }
        this.session = null;
        this._isConnected = false;
    }

    /**
     * 检查连接状态
     */
    isConnected(): boolean {
        return this._isConnected;
    }
}
