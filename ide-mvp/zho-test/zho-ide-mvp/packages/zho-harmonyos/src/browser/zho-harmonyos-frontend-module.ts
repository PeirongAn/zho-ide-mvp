/**
 * HarmonyOS Frontend Module
 */

import { ContainerModule } from '@theia/core/shared/inversify';
import { FrontendApplicationContribution, WidgetFactory, bindViewContribution } from '@theia/core/lib/browser';
import { HarmonyOSPanelWidget } from './harmonyos-panel-widget';
import { HarmonyOSContribution } from './harmonyos-contribution';

export default new ContainerModule(bind => {
    // Bind Widget
    bind(HarmonyOSPanelWidget).toSelf();
    bind(WidgetFactory).toDynamicValue(ctx => ({
        id: HarmonyOSPanelWidget.ID,
        createWidget: () => ctx.container.get<HarmonyOSPanelWidget>(HarmonyOSPanelWidget)
    })).inSingletonScope();

    // Bind Contribution
    bindViewContribution(bind, HarmonyOSContribution);
    bind(FrontendApplicationContribution).toService(HarmonyOSContribution);
});
