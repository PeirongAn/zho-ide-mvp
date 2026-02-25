/**
 * Zho AI Frontend Module
 */

import { ContainerModule } from '@theia/core/shared/inversify';
import { FrontendApplicationContribution, WidgetFactory, bindViewContribution, WebSocketConnectionProvider } from '@theia/core/lib/browser';
import { AIConfigWidget } from './ai-config-widget';
import { AIContribution } from './ai-contribution';

// Plan RPC Service
import { PlanService, PlanServicePath } from '../common/plan-service';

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

    // ===== Plan RPC Service Proxy =====
    bind(PlanService).toDynamicValue(ctx => {
        const connection = ctx.container.get(WebSocketConnectionProvider);
        return connection.createProxy<PlanService>(PlanServicePath);
    }).inSingletonScope();
});
