import { injectable, postConstruct } from '@theia/core/shared/inversify';
import { BackendApplicationContribution } from '@theia/core/lib/node';
import { ZenohClient } from 'zho-core/lib/zenoh/client';
import { ProtoHelper } from 'zho-core/lib/proto/proto-helper';
import { ManifestData, DebugMessage, PublishResult, ZenohDebuggerService, ZenohDebuggerClient } from '../common/protocol';
import * as path from 'path';
import * as fs from 'fs';

@injectable()
export class ZenohDebuggerBackendService implements BackendApplicationContribution, ZenohDebuggerService {

    private zenohClient: ZenohClient;
    private protoHelper: ProtoHelper;
    private manifest: ManifestData | null = null;
    private subscriptions = new Map<string, { topic: string; subscriber: any }>();
    private subIdCounter = 0;
    private zenohConnected = false;
    private client: ZenohDebuggerClient | undefined;

    @postConstruct()
    protected init(): void {
        this.zenohClient = new ZenohClient();
        this.protoHelper = new ProtoHelper();
    }

    async onStart(): Promise<void> {
        console.log('[ZenohDebugger] Starting backend service...');

        try {
            await this.protoHelper.load();
            console.log('[ZenohDebugger] Proto schema loaded');
        } catch (err: any) {
            console.error('[ZenohDebugger] Failed to load proto schema:', err?.message);
        }

        this.connectZenoh();
    }

    private async connectZenoh(): Promise<void> {
        try {
            await this.zenohClient.connect('ws://localhost:10000');
            this.zenohConnected = true;
            console.log('[ZenohDebugger] Zenoh connected');
        } catch (err: any) {
            this.zenohConnected = false;
            console.warn('[ZenohDebugger] Zenoh connection failed, will retry in 10s:', err?.message);
            setTimeout(() => this.connectZenoh(), 10000);
        }
    }

    async getManifest(): Promise<ManifestData> {
        if (this.manifest) return this.manifest;

        const projectRoot = path.resolve(process.cwd(), '../..');
        const candidates = [
            path.join(projectRoot, 'packages/zho-zenoh-debugger/src/generated/zenoh-debug-manifest.json'),
            path.join(process.cwd(), '../../packages/zho-zenoh-debugger/src/generated/zenoh-debug-manifest.json'),
            path.join(process.cwd(), 'node_modules/zho-zenoh-debugger/src/generated/zenoh-debug-manifest.json'),
            path.join(__dirname, '../../src/generated/zenoh-debug-manifest.json'),
        ];

        for (const p of candidates) {
            if (fs.existsSync(p)) {
                const raw = fs.readFileSync(p, 'utf-8');
                this.manifest = JSON.parse(raw) as ManifestData;
                console.log(`[ZenohDebugger] Manifest loaded: ${this.manifest.nodeCount} nodes`);
                return this.manifest;
            }
        }

        console.warn('[ZenohDebugger] Manifest not found, returning empty');
        return { generatedAt: '', protoVersion: 'proto3', nodeCount: 0, nodes: [] };
    }

    async getConnectionStatus(): Promise<{ zenohConnected: boolean }> {
        return { zenohConnected: this.zenohConnected };
    }

    async subscribe(topic: string, protoType: string): Promise<{ subscriptionId: string }> {
        const subscriptionId = `dbg-sub-${++this.subIdCounter}`;

        if (!this.zenohClient.isConnected()) {
            throw new Error('Zenoh not connected');
        }

        const subscriber = await this.zenohClient.subscribe(topic, (rawBytes: Uint8Array, keyexpr: string) => {
            try {
                let decoded: Record<string, unknown>;
                try {
                    decoded = this.protoHelper.decode(protoType, rawBytes);
                } catch {
                    // Fallback: 尝试 JSON 解析
                    const text = new TextDecoder().decode(rawBytes);
                    decoded = JSON.parse(text);
                }

                const msg: DebugMessage = {
                    subscriptionId,
                    topic: keyexpr,
                    protoType,
                    decoded,
                    timestamp: Date.now(),
                    rawSize: rawBytes.length,
                };
                this.client?.onDebugMessage(msg);
            } catch (err: any) {
                const msg: DebugMessage = {
                    subscriptionId,
                    topic: keyexpr,
                    protoType,
                    decoded: {
                        _error: 'Decode failed',
                        _message: err?.message,
                        _rawHex: Array.from(rawBytes.slice(0, 64)).map(b => b.toString(16).padStart(2, '0')).join(' '),
                        _rawSize: rawBytes.length,
                    },
                    timestamp: Date.now(),
                    rawSize: rawBytes.length,
                };
                this.client?.onDebugMessage(msg);
            }
        });

        this.subscriptions.set(subscriptionId, { topic, subscriber });
        console.log(`[ZenohDebugger] Subscribed: ${topic} (${protoType}) -> ${subscriptionId}`);
        return { subscriptionId };
    }

    async unsubscribe(subscriptionId: string): Promise<void> {
        const entry = this.subscriptions.get(subscriptionId);
        if (!entry) return;

        try {
            if (entry.subscriber && typeof entry.subscriber.undeclare === 'function') {
                await entry.subscriber.undeclare();
            }
        } catch (err: any) {
            console.warn(`[ZenohDebugger] Unsubscribe warn:`, err?.message);
        }
        this.subscriptions.delete(subscriptionId);
        console.log(`[ZenohDebugger] Unsubscribed: ${subscriptionId} (${entry.topic})`);
    }

    async publish(topic: string, protoType: string, payload: Record<string, unknown>): Promise<PublishResult> {
        if (!this.zenohClient.isConnected()) {
            return { success: false, bytes: 0, error: 'Zenoh not connected' };
        }

        try {
            let data: Uint8Array;
            try {
                data = this.protoHelper.encode(protoType, payload);
            } catch {
                // Fallback: 发送 JSON
                const json = JSON.stringify(payload);
                data = new TextEncoder().encode(json);
            }

            await this.zenohClient.publish(topic, data);
            console.log(`[ZenohDebugger] Published to ${topic}: ${data.length} bytes`);
            return { success: true, bytes: data.length };
        } catch (err: any) {
            console.error(`[ZenohDebugger] Publish failed:`, err?.message);
            return { success: false, bytes: 0, error: err?.message || 'Unknown error' };
        }
    }

    setClient(client: ZenohDebuggerClient): void {
        this.client = client;
    }

    onStop(): void {
        for (const [id] of this.subscriptions) {
            this.unsubscribe(id).catch(() => {});
        }
        this.zenohClient.disconnect().catch(() => {});
        console.log('[ZenohDebugger] Backend service stopped');
    }
}
