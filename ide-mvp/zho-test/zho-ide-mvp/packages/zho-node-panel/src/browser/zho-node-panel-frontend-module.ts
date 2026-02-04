import { ContainerModule } from '@theia/core/shared/inversify';
import { FrontendApplicationContribution, WidgetFactory, bindViewContribution } from '@theia/core/lib/browser';
import { NodePanelWidget } from './node-panel-widget';
import { NodePanelContribution } from './node-panel-contribution';
import { NodePanelService } from './node-panel-service';
import { NODE_PANEL_ID } from '../common/protocol';

export default new ContainerModule(bind => {
    // 绑定节点服务（单例，立即初始化）
    bind(NodePanelService).toSelf().inSingletonScope();
    // 将 NodePanelService 注册为 FrontendApplicationContribution 以确保启动时初始化
    bind(FrontendApplicationContribution).toService(NodePanelService);

    // 绑定视图贡献
    bindViewContribution(bind, NodePanelContribution);
    bind(FrontendApplicationContribution).toService(NodePanelContribution);

    // 绑定 Widget 工厂
    bind(NodePanelWidget).toSelf();
    bind(WidgetFactory).toDynamicValue(ctx => ({
        id: NODE_PANEL_ID,
        createWidget: () => ctx.container.get<NodePanelWidget>(NodePanelWidget)
    })).inSingletonScope();
});
