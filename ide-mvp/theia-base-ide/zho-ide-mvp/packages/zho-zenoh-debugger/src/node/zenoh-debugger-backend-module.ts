import { ContainerModule } from '@theia/core/shared/inversify';
import { BackendApplicationContribution } from '@theia/core/lib/node';
import { ConnectionHandler, JsonRpcConnectionHandler } from '@theia/core';
import { ZenohDebuggerBackendService } from './zenoh-debugger-backend-service';
import { ZENOH_DEBUGGER_PATH, ZenohDebuggerClient } from '../common/protocol';

export default new ContainerModule(bind => {
    bind(ZenohDebuggerBackendService).toSelf().inSingletonScope();
    bind(BackendApplicationContribution).toService(ZenohDebuggerBackendService);

    bind(ConnectionHandler).toDynamicValue(ctx =>
        new JsonRpcConnectionHandler<ZenohDebuggerClient>(ZENOH_DEBUGGER_PATH, client => {
            const server = ctx.container.get(ZenohDebuggerBackendService);
            server.setClient(client);
            return server;
        })
    ).inSingletonScope();
});
