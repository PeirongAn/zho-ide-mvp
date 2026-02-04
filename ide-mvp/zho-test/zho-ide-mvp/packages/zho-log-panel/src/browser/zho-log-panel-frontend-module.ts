import { ContainerModule } from '@theia/core/shared/inversify';
import { FrontendApplicationContribution, WidgetFactory, bindViewContribution } from '@theia/core/lib/browser';
import { LogPanelWidget } from './log-panel-widget';
import { LogPanelContribution } from './log-panel-contribution';
import { LogAggregator } from './log-aggregator';
import { LOG_PANEL_ID } from '../common/protocol';

export default new ContainerModule(bind => {
    // 绑定日志聚合服务（单例）
    bind(LogAggregator).toSelf().inSingletonScope();

    // 绑定视图贡献
    bindViewContribution(bind, LogPanelContribution);
    bind(FrontendApplicationContribution).toService(LogPanelContribution);

    // 绑定 Widget 工厂
    bind(LogPanelWidget).toSelf();
    bind(WidgetFactory).toDynamicValue(ctx => ({
        id: LOG_PANEL_ID,
        createWidget: () => ctx.container.get<LogPanelWidget>(LogPanelWidget)
    })).inSingletonScope();
});
