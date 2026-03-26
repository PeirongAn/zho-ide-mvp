import { ContainerModule } from '@theia/core/shared/inversify';
import { FrontendApplicationContribution, WidgetFactory, bindViewContribution } from '@theia/core/lib/browser';
import { HypergraphPanelWidget } from './hypergraph-panel-widget';
import { HypergraphPanelContribution } from './hypergraph-panel-contribution';
import { HYPERGRAPH_PANEL_ID } from '../common/protocol';

export default new ContainerModule(bind => {
    bindViewContribution(bind, HypergraphPanelContribution);
    bind(FrontendApplicationContribution).toService(HypergraphPanelContribution);

    bind(HypergraphPanelWidget).toSelf();
    bind(WidgetFactory).toDynamicValue(ctx => ({
        id: HYPERGRAPH_PANEL_ID,
        createWidget: () => {
            const child = ctx.container.createChild();
            return child.get<HypergraphPanelWidget>(HypergraphPanelWidget);
        },
    })).inSingletonScope();
});
