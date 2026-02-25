import { ContainerModule } from '@theia/core/shared/inversify';
import { FrontendApplicationContribution, WidgetFactory, bindViewContribution } from '@theia/core/lib/browser';
import { TaskPanelWidget } from './task-panel-widget';
import { TaskPanelContribution } from './task-panel-contribution';
import { TASK_PANEL_ID } from '../common/protocol';

export default new ContainerModule(bind => {
    // 绑定视图贡献
    bindViewContribution(bind, TaskPanelContribution);
    bind(FrontendApplicationContribution).toService(TaskPanelContribution);

    // 绑定 Widget 工厂
    bind(TaskPanelWidget).toSelf();
    bind(WidgetFactory).toDynamicValue(ctx => ({
        id: TASK_PANEL_ID,
        createWidget: () => {
            const widget = ctx.container.get<TaskPanelWidget>(TaskPanelWidget);
            return widget;
        }
    })).inSingletonScope();
});
