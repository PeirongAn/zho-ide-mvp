import { injectable, postConstruct } from '@theia/core/shared/inversify';
import { BackendApplicationContribution } from '@theia/core/lib/node';
import { ZenohClient } from 'zho-core/lib/zenoh/client';
import {
    CHUNK_HEADER_SIZE,
    VideoFrame,
    ActorStreamInfo,
    DetectionResult,
    VideoStreamService,
    VideoStreamClient,
    parseActorDisplayName,
} from '../common/protocol';

interface ChunkBuffer {
    chunks: Map<number, Buffer>;
    totalChunks: number;
    totalSize: number;
    receivedAt: number;
}

interface ActorState {
    actorId: string;
    displayName: string;
    firstSeen: number;
    lastFrameId: number;
    lastFrameTime: number;
    frameCount: number;
    fpsWindowStart: number;
    fpsWindowCount: number;
    fps: number;
    resolution: string;
    lastSentTime: number;
}

const DEFAULT_TOPIC = 'actor/*/video/frame';
const DEFAULT_MAX_FPS = 10;
const STALE_FRAME_TIMEOUT_MS = 5000;
const ACTOR_LOST_TIMEOUT_MS = 10000;
const FPS_WINDOW_MS = 3000;

@injectable()
export class VideoBackendService implements BackendApplicationContribution, VideoStreamService {

    private zenohClient: ZenohClient;
    private client: VideoStreamClient | undefined;
    private subscriber: any = null;
    private zenohConnected = false;
    private currentTopic = DEFAULT_TOPIC;
    private maxFps = DEFAULT_MAX_FPS;
    private minFrameInterval = 1000 / DEFAULT_MAX_FPS;

    private frameBuffers = new Map<string, ChunkBuffer>();
    private actors = new Map<string, ActorState>();
    private cleanupTimer: ReturnType<typeof setInterval> | null = null;
    private detectionSubscriber: any = null;

    @postConstruct()
    protected init(): void {
        this.zenohClient = new ZenohClient();
    }

    async onStart(): Promise<void> {
        console.log('[VideoPanel] Starting backend service...');
        this.connectZenoh();
        this.cleanupTimer = setInterval(() => this.cleanupStaleBuffers(), 3000);
    }

    private async connectZenoh(): Promise<void> {
        try {
            await this.zenohClient.connect('ws://localhost:10000');
            this.zenohConnected = true;
            console.log('[VideoPanel] Zenoh connected');
            await this.startStreaming(this.currentTopic);
        } catch (err: any) {
            this.zenohConnected = false;
            console.warn('[VideoPanel] Zenoh connection failed, retry in 10s:', err?.message);
            setTimeout(() => this.connectZenoh(), 10000);
        }
    }

    private extractActorId(keyExpr: string): string {
        const parts = keyExpr.split('/');
        if (parts.length >= 4 && parts[0] === 'actor') {
            return parts[1];
        }
        return 'unknown';
    }

    private parseChunkHeader(buf: Buffer): {
        frameId: number; chunkIdx: number; totalChunks: number; chunkSize: number; totalSize: number;
    } {
        return {
            frameId: buf.readUInt32LE(0),
            chunkIdx: buf.readUInt16LE(4),
            totalChunks: buf.readUInt16LE(6),
            chunkSize: buf.readUInt32LE(8),
            totalSize: buf.readUInt32LE(12),
        };
    }

    private onChunkReceived(rawBytes: Uint8Array, keyExpr: string): void {
        if (rawBytes.length < CHUNK_HEADER_SIZE) {
            return;
        }

        const buf = Buffer.from(rawBytes);
        const actorId = this.extractActorId(keyExpr);
        const { frameId, chunkIdx, totalChunks, chunkSize, totalSize } = this.parseChunkHeader(buf);
        const chunkData = buf.subarray(CHUNK_HEADER_SIZE, CHUNK_HEADER_SIZE + chunkSize);
        const bufKey = `${actorId}:${frameId}`;

        if (!this.frameBuffers.has(bufKey)) {
            this.frameBuffers.set(bufKey, {
                chunks: new Map(),
                totalChunks,
                totalSize,
                receivedAt: Date.now(),
            });
        }

        const frameBuf = this.frameBuffers.get(bufKey)!;
        frameBuf.chunks.set(chunkIdx, chunkData);

        if (frameBuf.chunks.size === totalChunks) {
            this.assembleAndSend(actorId, frameId, frameBuf);
            this.frameBuffers.delete(bufKey);

            for (const [key] of this.frameBuffers) {
                if (key.startsWith(`${actorId}:`)) {
                    const oldFrameId = parseInt(key.split(':')[1], 10);
                    if (oldFrameId < frameId) {
                        this.frameBuffers.delete(key);
                    }
                }
            }
        }
    }

    private assembleAndSend(actorId: string, frameId: number, frameBuf: ChunkBuffer): void {
        const now = Date.now();
        let actor = this.actors.get(actorId);

        if (!actor) {
            actor = {
                actorId,
                displayName: parseActorDisplayName(actorId),
                firstSeen: now,
                lastFrameId: -1,
                lastFrameTime: 0,
                frameCount: 0,
                fpsWindowStart: now,
                fpsWindowCount: 0,
                fps: 0,
                resolution: '',
                lastSentTime: 0,
            };
            this.actors.set(actorId, actor);
            console.log(`[VideoPanel] New actor discovered: ${actorId} (${actor.displayName})`);
        }

        if (now - actor.lastSentTime < this.minFrameInterval) {
            return;
        }

        const parts: Buffer[] = [];
        for (let i = 0; i < frameBuf.totalChunks; i++) {
            const chunk = frameBuf.chunks.get(i);
            if (!chunk) {
                console.warn(`[VideoPanel] Missing chunk ${i} for ${actorId} frame ${frameId}`);
                return;
            }
            parts.push(chunk);
        }
        const jpegData = Buffer.concat(parts);

        const { width, height } = this.parseJpegDimensions(jpegData);

        actor.lastFrameId = frameId;
        actor.lastFrameTime = now;
        actor.frameCount++;
        actor.fpsWindowCount++;
        actor.lastSentTime = now;
        actor.resolution = `${width}x${height}`;

        if (now - actor.fpsWindowStart >= FPS_WINDOW_MS) {
            actor.fps = Math.round((actor.fpsWindowCount / (now - actor.fpsWindowStart)) * 1000);
            actor.fpsWindowStart = now;
            actor.fpsWindowCount = 0;
        }

        const isNewActor = actor.frameCount === 1;
        if (isNewActor) {
            this.client?.onActorDiscovered({
                actorId,
                displayName: actor.displayName,
                firstSeen: actor.firstSeen,
                lastFrameId: frameId,
                fps: actor.fps,
                resolution: actor.resolution,
            });
        }

        const frame: VideoFrame = {
            actorId,
            frameId,
            jpegBase64: jpegData.toString('base64'),
            width,
            height,
            jpegSize: jpegData.length,
            timestamp: now,
        };

        try {
            this.client?.onVideoFrame(frame);
        } catch (err: any) {
            console.warn(`[VideoPanel] Failed to push frame to client:`, err?.message);
        }
    }

    private parseJpegDimensions(data: Buffer): { width: number; height: number } {
        let offset = 2;
        while (offset < data.length - 1) {
            if (data[offset] !== 0xFF) break;
            const marker = data[offset + 1];
            if (marker === 0xC0 || marker === 0xC2) {
                const height = data.readUInt16BE(offset + 5);
                const width = data.readUInt16BE(offset + 7);
                return { width, height };
            }
            if (marker === 0xD8 || marker === 0xD9) {
                offset += 2;
                continue;
            }
            const segLen = data.readUInt16BE(offset + 2);
            offset += 2 + segLen;
        }
        return { width: 0, height: 0 };
    }

    private cleanupStaleBuffers(): void {
        const now = Date.now();

        for (const [key, buf] of this.frameBuffers) {
            if (now - buf.receivedAt > STALE_FRAME_TIMEOUT_MS) {
                this.frameBuffers.delete(key);
            }
        }

        for (const [actorId, actor] of this.actors) {
            if (actor.lastFrameTime > 0 && now - actor.lastFrameTime > ACTOR_LOST_TIMEOUT_MS) {
                console.log(`[VideoPanel] Actor lost: ${actorId}`);
                this.client?.onActorLost(actorId);
                this.actors.delete(actorId);
            }
        }
    }

    async getActiveStreams(): Promise<ActorStreamInfo[]> {
        return Array.from(this.actors.values()).map(a => ({
            actorId: a.actorId,
            displayName: a.displayName,
            firstSeen: a.firstSeen,
            lastFrameId: a.lastFrameId,
            fps: a.fps,
            resolution: a.resolution,
        }));
    }

    async getConnectionStatus(): Promise<{ zenohConnected: boolean; topicPattern: string }> {
        return { zenohConnected: this.zenohConnected, topicPattern: this.currentTopic };
    }

    async startStreaming(topicPattern: string): Promise<{ success: boolean; error?: string }> {
        if (!this.zenohClient.isConnected()) {
            return { success: false, error: 'Zenoh not connected' };
        }

        try {
            if (this.subscriber) {
                await this.stopStreaming();
            }
            this.currentTopic = topicPattern;
            this.subscriber = await this.zenohClient.subscribe(
                topicPattern,
                (data, keyexpr) => this.onChunkReceived(data, keyexpr),
            );
            console.log(`[VideoPanel] Subscribed to: ${topicPattern}`);

            const detectionTopic = 'actor/*/detection/result';
            try {
                this.detectionSubscriber = await this.zenohClient.subscribe(
                    detectionTopic,
                    (data) => this.onDetectionReceived(data),
                );
                console.log(`[VideoPanel] Detection subscribed: ${detectionTopic}`);
            } catch (detErr: any) {
                console.warn(`[VideoPanel] Detection subscribe failed (non-fatal):`, detErr?.message);
            }

            return { success: true };
        } catch (err: any) {
            console.error(`[VideoPanel] Subscribe failed:`, err?.message);
            return { success: false, error: err?.message };
        }
    }

    async stopStreaming(): Promise<void> {
        if (this.subscriber && typeof this.subscriber.undeclare === 'function') {
            try {
                await this.subscriber.undeclare();
            } catch { /* ignore */ }
        }
        this.subscriber = null;
        if (this.detectionSubscriber && typeof this.detectionSubscriber.undeclare === 'function') {
            try {
                await this.detectionSubscriber.undeclare();
            } catch { /* ignore */ }
        }
        this.detectionSubscriber = null;
        this.frameBuffers.clear();
        console.log('[VideoPanel] Streaming stopped');
    }

    async setMaxFps(fps: number): Promise<void> {
        this.maxFps = Math.max(1, Math.min(60, fps));
        this.minFrameInterval = 1000 / this.maxFps;
        console.log(`[VideoPanel] Max FPS set to ${this.maxFps}`);
    }

    setClient(client: VideoStreamClient): void {
        this.client = client;
    }

    private onDetectionReceived(rawBytes: Uint8Array): void {
        try {
            const text = new TextDecoder().decode(rawBytes);
            const result: DetectionResult = JSON.parse(text);
            this.client?.onDetectionResult(result);
        } catch {
            // ignore malformed detection payloads
        }
    }

    onStop(): void {
        if (this.cleanupTimer) {
            clearInterval(this.cleanupTimer);
        }
        this.stopStreaming().catch(() => {});
        this.zenohClient.disconnect().catch(() => {});
        console.log('[VideoPanel] Backend service stopped');
    }
}
