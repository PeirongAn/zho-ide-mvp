/**
 * Zho AI Frontend Module
 */

import { ContainerModule } from '@theia/core/shared/inversify';
import { FrontendApplicationContribution, WidgetFactory, bindViewContribution } from '@theia/core/lib/browser';
import { AIConfigWidget } from './ai-config-widget';
import { AIContribution } from './ai-contribution';

export default new ContainerModule(bind => {
    // Bind Widget
    bind(AIConfigWidget).toSelf();
    bind(WidgetFactory).toDynamicValue(ctx => ({
        id: AIConfigWidget.ID,
        createWidget: () => ctx.container.get<AIConfigWidget>(AIConfigWidget)
    })).inSingletonScope();

    // Bind Contribution
    bindViewContribution(bind, AIContribution);
    bind(FrontendApplicationContribution).toService(AIContribution);
});
