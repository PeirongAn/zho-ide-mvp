import { ContainerModule } from '@theia/core/shared/inversify';
import {
    WidgetFactory,
    FrontendApplicationContribution,
    bindViewContribution
} from '@theia/core/lib/browser';
import { CommandContribution } from '@theia/core/lib/common';
import { RightWorkflowWidget } from './right-workflow-widget';
import { RightWorkflowContribution } from './right-workflow-contribution';
import { RightWorkflowConstants } from '../common/protocol';
import { NodePanelService } from 'zho-node-panel/lib/browser/node-panel-service';

export default new ContainerModule((bind, unbind, isBound, rebind) => {
    bind(RightWorkflowWidget).toSelf().inSingletonScope();
    bind(WidgetFactory)
        .toDynamicValue(ctx => ({
            id: RightWorkflowConstants.WIDGET_ID,
            createWidget: () => {
                const child = ctx.container.createChild();
                if (!child.isBound(NodePanelService)) {
                    const parent = ctx.container.get(NodePanelService);
                    child.bind(NodePanelService).toConstantValue(parent);
                }
                return child.get<RightWorkflowWidget>(RightWorkflowWidget);
            }
        }))
        .inSingletonScope();

    bindViewContribution(bind, RightWorkflowContribution);
    bind(FrontendApplicationContribution).toService(RightWorkflowContribution);
    bind(CommandContribution).toService(RightWorkflowContribution);
});
