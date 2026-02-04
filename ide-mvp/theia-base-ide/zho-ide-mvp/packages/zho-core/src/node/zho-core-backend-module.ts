import { ContainerModule } from '@theia/core/shared/inversify';
import { ZhoCoreBackendService } from './zho-core-backend-service';
import { BackendApplicationContribution } from '@theia/core/lib/node';
import { ConnectionHandler, RpcConnectionHandler } from '@theia/core';

export const ZHO_CORE_PATH = '/services/zho-core';

export default new ContainerModule(bind => {
    // 绑定后端服务
    bind(ZhoCoreBackendService).toSelf().inSingletonScope();

    // 注册为后端应用贡献，确保在启动时初始化
    bind(BackendApplicationContribution).toService(ZhoCoreBackendService);

    // 创建 RPC 连接处理器（用于前后端通信）
    bind(ConnectionHandler).toDynamicValue(ctx =>
        new RpcConnectionHandler(ZHO_CORE_PATH, () =>
            ctx.container.get(ZhoCoreBackendService)
        )
    ).inSingletonScope();
});
