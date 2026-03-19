export const VIDEO_PANEL_SERVICE_PATH = '/services/video-panel';
export const VIDEO_PANEL_WIDGET_ID = 'zho-video-panel';
export const VIDEO_PANEL_WIDGET_LABEL = '视频流';

/**
 * Chunk header layout (little-endian, 16 bytes total):
 *   FrameId     u32  (4 bytes)
 *   ChunkIndex  u16  (2 bytes)
 *   TotalChunks u16  (2 bytes)
 *   ChunkSize   u32  (4 bytes)
 *   TotalSize   u32  (4 bytes)
 */
export const CHUNK_HEADER_SIZE = 16;

export interface VideoFrame {
    actorId: string;
    frameId: number;
    /** base64-encoded JPEG data */
    jpegBase64: string;
    width: number;
    height: number;
    jpegSize: number;
    timestamp: number;
}

export interface ActorStreamInfo {
    actorId: string;
    displayName: string;
    firstSeen: number;
    lastFrameId: number;
    fps: number;
    resolution: string;
}

export const VideoStreamService = Symbol('VideoStreamService');

export interface VideoStreamService {
    getActiveStreams(): Promise<ActorStreamInfo[]>;
    getConnectionStatus(): Promise<{ zenohConnected: boolean; topicPattern: string }>;
    startStreaming(topicPattern: string): Promise<{ success: boolean; error?: string }>;
    stopStreaming(): Promise<void>;
    setMaxFps(fps: number): Promise<void>;
    setClient(client: VideoStreamClient): void;
}

export const VideoStreamClient = Symbol('VideoStreamClient');

export interface VideoStreamClient {
    onVideoFrame(frame: VideoFrame): void;
    onActorDiscovered(info: ActorStreamInfo): void;
    onActorLost(actorId: string): void;
    onDetectionResult(result: DetectionResult): void;
}

export interface DetectedObject {
    class: string;
    class_id: number;
    confidence: number;
    bbox: [number, number, number, number];
    bbox_norm: [number, number, number, number];
}

export interface DetectionResult {
    frame_id: number;
    timestamp: number;
    actor_id: string;
    detections: DetectedObject[];
    image_size: [number, number];
    model: string;
    inference_ms: number;
}

export const VideoStreamFrameEmitter = Symbol('VideoStreamFrameEmitter');
export const VideoStreamActorEmitter = Symbol('VideoStreamActorEmitter');
export const DetectionResultEmitter = Symbol('DetectionResultEmitter');

export const VideoPanelCommands = {
    TOGGLE: {
        id: 'zho.videoPanel.toggle',
        label: 'Toggle Video Panel',
    },
};

/**
 * Parse a UE actor ID into a human-friendly display name.
 *   "BP_Warhound_C-16"  →  "Warhound #16"
 *   "BP_Drone_C-3"      →  "Drone #3"
 *   "dog1"              →  "dog1"
 */
export function parseActorDisplayName(actorId: string): string {
    const m = actorId.match(/^BP_(\w+?)_C[-_](\d+)$/i);
    if (m) {
        return `${m[1]} #${m[2]}`;
    }
    const m2 = actorId.match(/^BP_(\w+?)_C$/i);
    if (m2) {
        return m2[1];
    }
    return actorId;
}

/**
 * Compute optimal grid columns based on stream count.
 */
export function computeGridColumns(count: number): number {
    if (count <= 1) return 1;
    if (count <= 2) return 2;
    if (count <= 4) return 2;
    if (count <= 6) return 3;
    if (count <= 9) return 3;
    return 4;
}
