import { ContainerModule } from '@theia/core/shared/inversify';
import { FrontendApplicationContribution, WidgetFactory, bindViewContribution } from '@theia/core/lib/browser';
import { PerformancePanelWidget } from './performance-panel-widget';
import { PerformancePanelContribution } from './performance-panel-contribution';
import { PERFORMANCE_PANEL_ID } from '../common/protocol';
import { NodePanelService } from 'zho-node-panel/lib/browser/node-panel-service';

export default new ContainerModule(bind => {
    bindViewContribution(bind, PerformancePanelContribution);
    bind(FrontendApplicationContribution).toService(PerformancePanelContribution);

    bind(PerformancePanelWidget).toSelf();
    bind(WidgetFactory).toDynamicValue(ctx => ({
        id: PERFORMANCE_PANEL_ID,
        createWidget: () => {
            const child = ctx.container.createChild();
            if (!child.isBound(NodePanelService)) {
                const parent = ctx.container.get(NodePanelService);
                child.bind(NodePanelService).toConstantValue(parent);
            }
            return child.get<PerformancePanelWidget>(PerformancePanelWidget);
        }
    })).inSingletonScope();
});
