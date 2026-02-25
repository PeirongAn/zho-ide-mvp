/**
 * Spatial Input Service
 *
 * 通过 Zenoh WebSocket 监听 UE5 空间打点事件
 * Topic: zho/input/spatial/point
 */

import { injectable, postConstruct } from '@theia/core/shared/inversify';
import { Emitter, Event, Disposable } from '@theia/core/lib/common';

export interface SpatialPoint {
    x: number;
    y: number;
    z: number;
}

export interface SpatialPointEvent {
    source: 'ring' | 'controller' | 'mouse' | 'touch' | 'gaze';
    point: SpatialPoint;
    hitActor?: string;
    hitNormal?: SpatialPoint;
    targetEntity?: string;
    targetEntityType?: string;
    timestamp: number;
}

export interface SpatialPointRecord extends SpatialPointEvent {
    id: string;
    internalPoint: SpatialPoint;
}

const UE5_SCALE = 100.0;

function convertUE5ToInternal(ue5Point: SpatialPoint): SpatialPoint {
    return {
        x: ue5Point.x / UE5_SCALE,
        y: ue5Point.y / UE5_SCALE,
        z: ue5Point.z / UE5_SCALE,
    };
}

@injectable()
export class SpatialInputService implements Disposable {

    protected ws: WebSocket | null = null;
    protected wsUrl: string = 'ws://localhost:10000';
    protected connected: boolean = false;
    protected points: SpatialPointRecord[] = [];
    protected pointIdCounter = 0;

    protected readonly onPointReceivedEmitter = new Emitter<SpatialPointRecord>();
    readonly onPointReceived: Event<SpatialPointRecord> = this.onPointReceivedEmitter.event;

    protected readonly onConnectionChangedEmitter = new Emitter<boolean>();
    readonly onConnectionChanged: Event<boolean> = this.onConnectionChangedEmitter.event;

    @postConstruct()
    protected init(): void {
        // 不自动连接，等 UE 面板 connect 时触发
    }

    get isConnected(): boolean {
        return this.connected;
    }

    get recentPoints(): SpatialPointRecord[] {
        return [...this.points];
    }

    setWsUrl(url: string): void {
        this.wsUrl = url;
    }

    connect(): void {
        if (this.ws) {
            this.disconnect();
        }

        try {
            this.ws = new WebSocket(this.wsUrl);

            this.ws.onopen = () => {
                console.log('[SpatialInput] Zenoh WebSocket connected');
                this.connected = true;
                this.onConnectionChangedEmitter.fire(true);

                // 订阅空间打点 topic
                this.subscribe('zho/input/spatial/point');
            };

            this.ws.onmessage = (event) => {
                this.handleMessage(event.data);
            };

            this.ws.onerror = (error) => {
                console.warn('[SpatialInput] WebSocket error:', error);
            };

            this.ws.onclose = () => {
                console.log('[SpatialInput] WebSocket disconnected');
                this.connected = false;
                this.onConnectionChangedEmitter.fire(false);
            };
        } catch (error) {
            console.error('[SpatialInput] Failed to connect:', error);
        }
    }

    disconnect(): void {
        if (this.ws) {
            this.ws.close();
            this.ws = null;
        }
        this.connected = false;
        this.onConnectionChangedEmitter.fire(false);
    }

    clearPoints(): void {
        this.points = [];
    }

    /**
     * 手动添加打点（测试用/鼠标点击模拟）
     */
    addSimulatedPoint(x: number, y: number, z: number): SpatialPointRecord {
        const record = this.createRecord({
            source: 'mouse',
            point: { x, y, z },
            timestamp: Date.now(),
        });
        this.points.push(record);
        if (this.points.length > 50) {
            this.points.shift();
        }
        this.onPointReceivedEmitter.fire(record);
        return record;
    }

    dispose(): void {
        this.disconnect();
        this.onPointReceivedEmitter.dispose();
        this.onConnectionChangedEmitter.dispose();
    }

    // ===== 内部方法 =====

    protected subscribe(topic: string): void {
        if (this.ws && this.ws.readyState === WebSocket.OPEN) {
            // Zenoh WebSocket 订阅协议
            this.ws.send(JSON.stringify({
                type: 'subscribe',
                key: topic,
            }));
            console.log(`[SpatialInput] Subscribed to ${topic}`);
        }
    }

    protected handleMessage(data: string | ArrayBuffer): void {
        try {
            const text = typeof data === 'string' ? data : new TextDecoder().decode(data);
            const msg = JSON.parse(text);

            // Zenoh WebSocket 消息格式
            if (msg.key === 'zho/input/spatial/point' && msg.value) {
                const event = typeof msg.value === 'string' ? JSON.parse(msg.value) : msg.value;
                this.handleSpatialPoint(event as SpatialPointEvent);
            } else if (msg.source || msg.point) {
                // 直连格式
                this.handleSpatialPoint(msg as SpatialPointEvent);
            }
        } catch (error) {
            console.warn('[SpatialInput] Failed to parse message:', error);
        }
    }

    protected handleSpatialPoint(event: SpatialPointEvent): void {
        const record = this.createRecord(event);
        this.points.push(record);

        if (this.points.length > 50) {
            this.points.shift();
        }

        console.log(`[SpatialInput] Point: (${record.internalPoint.x.toFixed(2)}, ${record.internalPoint.y.toFixed(2)}, ${record.internalPoint.z.toFixed(2)}) [${event.source}]`);
        this.onPointReceivedEmitter.fire(record);
    }

    protected createRecord(event: SpatialPointEvent): SpatialPointRecord {
        return {
            ...event,
            id: `sp-${++this.pointIdCounter}`,
            internalPoint: convertUE5ToInternal(event.point),
        };
    }
}
