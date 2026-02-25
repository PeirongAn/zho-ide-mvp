import { ContainerModule } from '@theia/core/shared/inversify';
import { FrontendApplicationContribution, WidgetFactory, bindViewContribution } from '@theia/core/lib/browser';
import { NodePanelWidget } from './node-panel-widget';
import { NodePanelContribution } from './node-panel-contribution';
import { MinimapWidget } from './minimap-widget';
import { MinimapContribution } from './minimap-contribution';
import { NodePanelService } from './node-panel-service';
import { NODE_PANEL_ID, MINIMAP_ID } from '../common/protocol';

export default new ContainerModule(bind => {
    bind(NodePanelService).toSelf().inSingletonScope();
    bind(FrontendApplicationContribution).toService(NodePanelService);

    bindViewContribution(bind, NodePanelContribution);
    bind(FrontendApplicationContribution).toService(NodePanelContribution);

    bind(NodePanelWidget).toSelf();
    bind(WidgetFactory).toDynamicValue(ctx => ({
        id: NODE_PANEL_ID,
        createWidget: () => ctx.container.get<NodePanelWidget>(NodePanelWidget)
    })).inSingletonScope();

    bindViewContribution(bind, MinimapContribution);
    bind(FrontendApplicationContribution).toService(MinimapContribution);

    bind(MinimapWidget).toSelf();
    bind(WidgetFactory).toDynamicValue(ctx => ({
        id: MINIMAP_ID,
        createWidget: () => ctx.container.get<MinimapWidget>(MinimapWidget)
    })).inSingletonScope();
});
