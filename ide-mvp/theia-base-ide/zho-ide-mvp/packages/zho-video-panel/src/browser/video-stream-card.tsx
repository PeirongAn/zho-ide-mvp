import * as React from 'react';
import { VideoFrame, ActorStreamInfo } from '../common/protocol';

interface ActorFeed {
    actorId: string;
    displayName: string;
    lastFrame: VideoFrame | null;
    info: ActorStreamInfo | null;
    paused: boolean;
}

interface VideoStreamCardProps {
    feed: ActorFeed;
    isExpanded: boolean;
    onTogglePause: () => void;
    onExpand: () => void;
}

export const VideoStreamCard: React.FC<VideoStreamCardProps> = ({
    feed, isExpanded, onTogglePause, onExpand,
}) => {
    const { actorId, displayName, lastFrame, info, paused } = feed;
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
            </div>
        </div>
    );
};
