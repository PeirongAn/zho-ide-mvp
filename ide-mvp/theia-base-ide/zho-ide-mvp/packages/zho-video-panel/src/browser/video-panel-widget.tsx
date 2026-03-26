import * as React from 'react';
import { injectable, inject, postConstruct } from '@theia/core/shared/inversify';
import { ReactWidget } from '@theia/core/lib/browser/widgets/react-widget';
import { Message } from '@theia/core/lib/browser/widgets/widget';
import { Disposable, Emitter } from '@theia/core/lib/common';
import {
    VIDEO_PANEL_WIDGET_ID,
    VIDEO_PANEL_WIDGET_LABEL,
    VideoStreamService,
    VideoFrame,
    ActorStreamInfo,
    DetectionResult,
    DetectionResultEmitter,
    VideoStreamFrameEmitter,
    VideoStreamActorEmitter,
    parseActorDisplayName,
    computeGridColumns,
} from '../common/protocol';
import { VideoStreamCard } from './video-stream-card';

interface ActorFeed {
    actorId: string;
    displayName: string;
    lastFrame: VideoFrame | null;
    info: ActorStreamInfo | null;
    paused: boolean;
    detections: DetectionResult | null;
}

interface WidgetState {
    feeds: Map<string, ActorFeed>;
    zenohConnected: boolean;
    topicPattern: string;
    topicInput: string;
    expandedActor: string | null;
    statusText: string;
    showTopicBar: boolean;
    /** 是否在画面上叠加检测框与识别标签 */
    showDetectionLabels: boolean;
}

@injectable()
export class VideoPanelWidget extends ReactWidget {
    static readonly ID = VIDEO_PANEL_WIDGET_ID;
    static readonly LABEL = VIDEO_PANEL_WIDGET_LABEL;

    @inject(VideoStreamService)
    protected readonly streamService!: VideoStreamService;

    @inject(VideoStreamFrameEmitter)
    protected readonly frameEmitter!: Emitter<VideoFrame>;

    @inject(VideoStreamActorEmitter)
    protected readonly actorEmitter!: Emitter<ActorStreamInfo | string>;

    @inject(DetectionResultEmitter)
    protected readonly detectionEmitter!: Emitter<DetectionResult>;

    protected state: WidgetState = {
        feeds: new Map(),
        zenohConnected: false,
        topicPattern: 'actor/*/video/frame',
        topicInput: 'actor/*/video/frame',
        expandedActor: null,
        statusText: '等待连接...',
        showTopicBar: false,
        showDetectionLabels: true,
    };

    protected disposables: Disposable[] = [];

    @postConstruct()
    protected init(): void {
        this.id = VideoPanelWidget.ID;
        this.title.label = VideoPanelWidget.LABEL;
        this.title.caption = VideoPanelWidget.LABEL;
        this.title.closable = true;
        this.title.iconClass = 'codicon codicon-device-camera-video';
        this.addClass('video-panel-widget');

        this.checkConnection();

        const frameSub = this.frameEmitter.event((frame: VideoFrame) => {
            const feed = this.state.feeds.get(frame.actorId);
            if (feed && feed.paused) return;

            if (!feed) {
                this.state.feeds.set(frame.actorId, {
                    actorId: frame.actorId,
                    displayName: parseActorDisplayName(frame.actorId),
                    lastFrame: frame,
                    info: null,
                    paused: false,
                    detections: null,
                });
            } else {
                feed.lastFrame = frame;
            }
            this.update();
        });
        this.disposables.push(frameSub);

        const actorSub = this.actorEmitter.event((evt: ActorStreamInfo | string) => {
            if (typeof evt === 'string') {
                this.state.feeds.delete(evt);
                if (this.state.expandedActor === evt) {
                    this.state.expandedActor = null;
                }
                this.state.statusText = `Actor ${parseActorDisplayName(evt)} 已离线`;
            } else {
                const existing = this.state.feeds.get(evt.actorId);
                if (existing) {
                    existing.info = evt;
                    existing.displayName = evt.displayName;
                } else {
                    this.state.feeds.set(evt.actorId, {
                        actorId: evt.actorId,
                        displayName: evt.displayName,
                        lastFrame: null,
                        info: evt,
                        paused: false,
                        detections: null,
                    });
                }
                this.state.statusText = `发现: ${evt.displayName}`;
            }
            this.update();
        });
        this.disposables.push(actorSub);

        const detSub = this.detectionEmitter.event((result: DetectionResult) => {
            const feed = this.state.feeds.get(result.actor_id);
            if (feed) {
                feed.detections = result;
                this.update();
            }
        });
        this.disposables.push(detSub);

        this.update();
    }

    private async checkConnection(): Promise<void> {
        try {
            const status = await this.streamService.getConnectionStatus();
            this.state.zenohConnected = status.zenohConnected;
            this.state.topicPattern = status.topicPattern;
            this.state.topicInput = status.topicPattern;
            this.state.statusText = status.zenohConnected ? '已连接 Zenoh' : 'Zenoh 未连接';
            this.update();
        } catch {
            this.state.zenohConnected = false;
            this.state.statusText = '服务不可用';
            this.update();
        }
    }

    protected onActivateRequest(msg: Message): void {
        super.onActivateRequest(msg);
        this.checkConnection();
    }

    private handleTogglePause = (actorId: string) => {
        const feed = this.state.feeds.get(actorId);
        if (feed) {
            feed.paused = !feed.paused;
            this.update();
        }
    };

    private handleExpand = (actorId: string) => {
        this.state.expandedActor = this.state.expandedActor === actorId ? null : actorId;
        this.update();
    };

    private handleToggleTopicBar = () => {
        this.state.showTopicBar = !this.state.showTopicBar;
        this.update();
    };

    private handleToggleDetectionLabels = () => {
        this.state.showDetectionLabels = !this.state.showDetectionLabels;
        this.update();
    };

    private handleTopicChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        this.state.topicInput = e.target.value;
        this.update();
    };

    private handleApplyTopic = async () => {
        const pattern = this.state.topicInput.trim();
        if (!pattern) return;
        this.state.statusText = `切换 topic: ${pattern}...`;
        this.state.feeds.clear();
        this.state.expandedActor = null;
        this.update();

        const result = await this.streamService.startStreaming(pattern);
        if (result.success) {
            this.state.topicPattern = pattern;
            this.state.statusText = `已订阅: ${pattern}`;
        } else {
            this.state.statusText = `订阅失败: ${result.error}`;
        }
        this.update();
    };

    private handleTopicKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
        if (e.key === 'Enter') {
            this.handleApplyTopic();
        }
    };

    protected render(): React.ReactNode {
        const { feeds, zenohConnected, expandedActor, statusText, showTopicBar, showDetectionLabels, topicInput, topicPattern } = this.state;
        const feedList = Array.from(feeds.values());

        const isExpanded = expandedActor !== null;
        const visibleFeeds = isExpanded
            ? feedList.filter(f => f.actorId === expandedActor)
            : feedList;

        const gridCols = isExpanded ? 1 : computeGridColumns(visibleFeeds.length);

        return (
            <div className='vp-root'>
                {/* Toolbar */}
                <div className='vp-toolbar'>
                    <span className='vp-toolbar-title'>
                        <span className='codicon codicon-device-camera-video' />
                        <span>视频流 ({feedList.length})</span>
                    </span>

                    {isExpanded && (
                        <button
                            className='vp-toolbar-btn-text'
                            onClick={() => this.handleExpand(expandedActor!)}
                            title='返回网格视图'
                        >
                            <span className='codicon codicon-close' />
                            <span>退出全屏</span>
                        </button>
                    )}

                    <div className='vp-toolbar-actions'>
                        <button
                            className={`vp-toolbar-btn ${showDetectionLabels ? 'active' : ''}`}
                            onClick={this.handleToggleDetectionLabels}
                            title={showDetectionLabels ? '隐藏识别标签与检测框' : '显示识别标签与检测框'}
                        >
                            <span className={`codicon ${showDetectionLabels ? 'codicon-tag' : 'codicon-eye-closed'}`} />
                        </button>
                        <button
                            className={`vp-toolbar-btn ${showTopicBar ? 'active' : ''}`}
                            onClick={this.handleToggleTopicBar}
                            title='配置订阅 topic'
                        >
                            <span className='codicon codicon-settings-gear' />
                        </button>
                    </div>
                </div>

                {/* Topic config bar */}
                {showTopicBar && (
                    <div className='vp-topic-bar'>
                        <label className='vp-topic-label'>Topic:</label>
                        <input
                            className='vp-topic-input'
                            value={topicInput}
                            onChange={this.handleTopicChange}
                            onKeyDown={this.handleTopicKeyDown}
                            placeholder='actor/*/video/frame'
                            spellCheck={false}
                        />
                        <button
                            className='vp-topic-apply'
                            onClick={this.handleApplyTopic}
                            disabled={topicInput.trim() === topicPattern}
                        >
                            应用
                        </button>
                        <span className='vp-topic-hint'>
                            当前: {topicPattern}
                        </span>
                    </div>
                )}

                {/* Grid */}
                <div
                    className={`vp-grid ${isExpanded ? 'single' : ''}`}
                    style={!isExpanded ? { gridTemplateColumns: `repeat(${gridCols}, 1fr)` } : undefined}
                >
                    {visibleFeeds.length === 0 ? (
                        <div className='vp-empty'>
                            <span className='codicon codicon-device-camera-video' style={{ fontSize: 40, opacity: 0.3 }} />
                            <p>暂无视频流</p>
                            <p className='vp-empty-hint'>
                                订阅 <code>{topicPattern}</code>，等待 actor 发布视频帧...
                            </p>
                        </div>
                    ) : (
                        visibleFeeds.map(feed => (
                            <VideoStreamCard
                                key={feed.actorId}
                                feed={feed}
                                isExpanded={expandedActor === feed.actorId}
                                showDetectionLabels={showDetectionLabels}
                                onTogglePause={() => this.handleTogglePause(feed.actorId)}
                                onExpand={() => this.handleExpand(feed.actorId)}
                            />
                        ))
                    )}
                </div>

                {/* Status bar */}
                <div className='vp-statusbar'>
                    <span className={`vp-status-dot ${zenohConnected ? 'connected' : 'disconnected'}`} />
                    <span>Zenoh: {zenohConnected ? '已连接' : '未连接'}</span>
                    <span className='vp-status-sep'>|</span>
                    <span>流: {feedList.length}</span>
                    {feedList.length > 0 && (
                        <>
                            <span className='vp-status-sep'>|</span>
                            <span>{feedList.map(f => f.displayName).join(', ')}</span>
                        </>
                    )}
                    <span className='vp-status-sep'>|</span>
                    <span>{statusText}</span>
                </div>
            </div>
        );
    }

    dispose(): void {
        this.disposables.forEach(d => d.dispose());
        this.disposables = [];
        super.dispose();
    }
}
