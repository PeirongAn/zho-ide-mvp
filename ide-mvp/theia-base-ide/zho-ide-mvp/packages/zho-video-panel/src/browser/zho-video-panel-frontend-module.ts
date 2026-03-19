import { ContainerModule } from '@theia/core/shared/inversify';
import {
    WidgetFactory,
    FrontendApplicationContribution,
    bindViewContribution,
    WebSocketConnectionProvider,
} from '@theia/core/lib/browser';
import { Emitter } from '@theia/core/lib/common';
import { VideoPanelWidget } from './video-panel-widget';
import { VideoPanelContribution } from './video-panel-contribution';
import {
    VIDEO_PANEL_WIDGET_ID,
    VIDEO_PANEL_SERVICE_PATH,
    VideoStreamService,
    VideoStreamClient,
    VideoStreamFrameEmitter,
    VideoStreamActorEmitter,
    DetectionResultEmitter,
    DetectionResult,
    VideoFrame,
    ActorStreamInfo,
} from '../common/protocol';

import './style.css';

export default new ContainerModule(bind => {
    const frameEmitter = new Emitter<VideoFrame>();
    const actorEmitter = new Emitter<ActorStreamInfo | string>();
    const detectionEmitter = new Emitter<DetectionResult>();

    bind(VideoStreamFrameEmitter).toConstantValue(frameEmitter);
    bind(VideoStreamActorEmitter).toConstantValue(actorEmitter);
    bind(DetectionResultEmitter).toConstantValue(detectionEmitter);

    bind(VideoPanelWidget).toSelf().inSingletonScope();
    bind(WidgetFactory)
        .toDynamicValue(ctx => ({
            id: VIDEO_PANEL_WIDGET_ID,
            createWidget: () => ctx.container.get(VideoPanelWidget),
        }))
        .inSingletonScope();

    bindViewContribution(bind, VideoPanelContribution);
    bind(FrontendApplicationContribution).toService(VideoPanelContribution);

    bind(VideoStreamService).toDynamicValue(ctx => {
        const provider = ctx.container.get(WebSocketConnectionProvider);
        const clientImpl: VideoStreamClient = {
            onVideoFrame: (frame: VideoFrame) => {
                frameEmitter.fire(frame);
            },
            onActorDiscovered: (info: ActorStreamInfo) => {
                actorEmitter.fire(info);
            },
            onActorLost: (actorId: string) => {
                actorEmitter.fire(actorId);
            },
            onDetectionResult: (result: DetectionResult) => {
                detectionEmitter.fire(result);
            },
        };
        return provider.createProxy<VideoStreamService>(VIDEO_PANEL_SERVICE_PATH, clientImpl);
    }).inSingletonScope();
});
