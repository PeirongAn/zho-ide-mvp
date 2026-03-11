import { ContainerModule } from '@theia/core/shared/inversify';
import { BackendApplicationContribution } from '@theia/core/lib/node';
import { ConnectionHandler, JsonRpcConnectionHandler } from '@theia/core';
import { VideoBackendService } from './video-backend-service';
import { VIDEO_PANEL_SERVICE_PATH, VideoStreamClient } from '../common/protocol';

export default new ContainerModule(bind => {
    bind(VideoBackendService).toSelf().inSingletonScope();
    bind(BackendApplicationContribution).toService(VideoBackendService);

    bind(ConnectionHandler).toDynamicValue(ctx =>
        new JsonRpcConnectionHandler<VideoStreamClient>(VIDEO_PANEL_SERVICE_PATH, client => {
            const server = ctx.container.get(VideoBackendService);
            server.setClient(client);
            return server;
        })
    ).inSingletonScope();
});
