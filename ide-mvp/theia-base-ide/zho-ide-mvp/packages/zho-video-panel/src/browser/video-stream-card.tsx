import * as React from 'react';
import { VideoFrame, ActorStreamInfo, DetectionResult, DetectedObject } from '../common/protocol';

interface ActorFeed {
    actorId: string;
    displayName: string;
    lastFrame: VideoFrame | null;
    info: ActorStreamInfo | null;
    paused: boolean;
    detections: DetectionResult | null;
}

interface VideoStreamCardProps {
    feed: ActorFeed;
    isExpanded: boolean;
    /** 为 false 时不绘制检测框与识别标签（画面仍照常显示） */
    showDetectionLabels: boolean;
    onTogglePause: () => void;
    onExpand: () => void;
}

const BBOX_COLORS: Record<string, string> = {
    person: '#ff4444',
    weapon: '#ff0000',
    gun: '#ff0000',
    knife: '#ff6600',
    bomb: '#ff0000',
    'explosive device': '#ff0000',
    grenade: '#ff3300',
    'suspicious package': '#ff9900',
    car: '#44aaff',
    truck: '#44aaff',
};

function getBBoxColor(className: string): string {
    return BBOX_COLORS[className.toLowerCase()] ?? '#00ff88';
}

const BBoxOverlay: React.FC<{ detections: DetectedObject[] }> = ({ detections }) => (
    <>
        {detections.map((det, i) => {
            const [x1, y1, x2, y2] = det.bbox_norm;
            const color = getBBoxColor(det.class);
            return (
                <div
                    key={i}
                    className='vsc-bbox'
                    style={{
                        left: `${x1 * 100}%`,
                        top: `${y1 * 100}%`,
                        width: `${(x2 - x1) * 100}%`,
                        height: `${(y2 - y1) * 100}%`,
                        borderColor: color,
                    }}
                >
                    <span className='vsc-bbox-label' style={{ background: color }}>
                        {det.class} {(det.confidence * 100).toFixed(0)}%
                    </span>
                </div>
            );
        })}
    </>
);

export const VideoStreamCard: React.FC<VideoStreamCardProps> = ({
    feed, isExpanded, showDetectionLabels, onTogglePause, onExpand,
}) => {
    const { actorId, displayName, lastFrame, info, paused, detections } = feed;
    const imgRef = React.useRef<HTMLImageElement>(null);

    React.useEffect(() => {
        if (lastFrame && imgRef.current) {
            imgRef.current.src = `data:image/jpeg;base64,${lastFrame.jpegBase64}`;
        }
    }, [lastFrame?.frameId]);

    const fps = info?.fps ?? 0;
    const resolution = lastFrame
        ? `${lastFrame.width}x${lastFrame.height}`
        : info?.resolution ?? '--';
    const sizeKB = lastFrame ? (lastFrame.jpegSize / 1024).toFixed(1) : '--';
    const detCount = detections?.detections.length ?? 0;

    return (
        <div className={`vsc-card ${isExpanded ? 'expanded' : ''}`}>
            {/* Header */}
            <div className='vsc-header'>
                <span className='vsc-actor-dot' />
                <span className='vsc-display-name' title={actorId}>
                    {displayName}
                </span>
                <span className='vsc-actor-id'>{actorId}</span>

                <div className='vsc-badges'>
                    {fps > 0 && <span className='vsc-badge fps'>{fps} fps</span>}
                    <span className='vsc-badge'>{resolution}</span>
                    {detCount > 0 && <span className='vsc-badge det'>{detCount} det</span>}
                </div>

                <div className='vsc-actions'>
                    <button
                        className='vsc-btn'
                        onClick={e => { e.stopPropagation(); onTogglePause(); }}
                        title={paused ? '继续' : '暂停'}
                    >
                        <span className={`codicon ${paused ? 'codicon-debug-start' : 'codicon-debug-pause'}`} />
                    </button>
                    <button
                        className='vsc-btn'
                        onClick={e => { e.stopPropagation(); onExpand(); }}
                        title={isExpanded ? '退出全屏' : '全屏'}
                    >
                        <span className={`codicon ${isExpanded ? 'codicon-screen-normal' : 'codicon-screen-full'}`} />
                    </button>
                </div>
            </div>

            {/* Viewport */}
            <div className='vsc-viewport'>
                {lastFrame ? (
                    <img
                        ref={imgRef}
                        className='vsc-frame'
                        alt={`${displayName} video`}
                        draggable={false}
                    />
                ) : (
                    <div className='vsc-no-frame'>
                        <span className='codicon codicon-loading codicon-modifier-spin' />
                        <span>等待 {displayName} 的帧数据...</span>
                    </div>
                )}
                {showDetectionLabels && detections && detections.detections.length > 0 && (
                    <div className='vsc-bbox-overlay'>
                        <BBoxOverlay detections={detections.detections} />
                    </div>
                )}
                {paused && (
                    <div className='vsc-paused-overlay'>
                        <span className='codicon codicon-debug-pause' />
                        <span>已暂停</span>
                    </div>
                )}
            </div>

            {/* Footer */}
            <div className='vsc-footer'>
                <span className='vsc-stat'>帧 #{lastFrame?.frameId ?? '--'}</span>
                <span className='vsc-stat'>{sizeKB} KB</span>
                {fps > 0 && <span className='vsc-stat'>{fps} fps</span>}
                {detections && (
                    <span className='vsc-stat'>{detections.inference_ms.toFixed(0)}ms det</span>
                )}
            </div>
        </div>
    );
};
