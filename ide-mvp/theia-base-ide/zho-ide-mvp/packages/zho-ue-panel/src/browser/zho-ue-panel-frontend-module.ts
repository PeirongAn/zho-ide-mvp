import { ContainerModule } from '@theia/core/shared/inversify';
import { FrontendApplicationContribution, WidgetFactory, bindViewContribution } from '@theia/core/lib/browser';
import { UEViewportWidget } from './ue-viewport-widget';
import { UEPanelContribution } from './ue-panel-contribution';
import { UERemoteControl, UESceneController } from './ue-remote-control';
import { SpatialInputService } from './spatial-input-service';

export default new ContainerModule(bind => {
    // 绑定服务
    bind(UERemoteControl).toSelf().inSingletonScope();
    bind(UESceneController).toSelf().inSingletonScope();
    bind(SpatialInputService).toSelf().inSingletonScope();

    // 绑定 Widget
    bind(UEViewportWidget).toSelf();
    bind(WidgetFactory).toDynamicValue(ctx => ({
        id: UEViewportWidget.ID,
        createWidget: () => ctx.container.get<UEViewportWidget>(UEViewportWidget)
    })).inSingletonScope();

    // 绑定 Contribution
    bindViewContribution(bind, UEPanelContribution);
    bind(FrontendApplicationContribution).toService(UEPanelContribution);
});
