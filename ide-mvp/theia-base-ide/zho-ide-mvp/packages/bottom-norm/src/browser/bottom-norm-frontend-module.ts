import { ContainerModule } from '@theia/core/shared/inversify';
import { 
    WidgetFactory, 
    FrontendApplicationContribution,
    bindViewContribution
} from '@theia/core/lib/browser';
import { CommandContribution } from '@theia/core/lib/common';
import { BottomNormWidget } from './bottom-norm-widget';
import { BottomNormContribution } from './bottom-norm-contribution';
import { BottomNormConstants } from '../common/protocol';

export default new ContainerModule((bind, unbind, isBound, rebind) => {
    // 绑定Widget
    bind(BottomNormWidget).toSelf().inSingletonScope();
    bind(WidgetFactory)
        .toDynamicValue(ctx => ({
            id: BottomNormConstants.WIDGET_ID,
            createWidget: () => ctx.container.get<BottomNormWidget>(BottomNormWidget)
        }))
        .inSingletonScope();
    
    // 绑定Contribution
    bindViewContribution(bind, BottomNormContribution);
    bind(FrontendApplicationContribution).toService(BottomNormContribution);
    bind(CommandContribution).toService(BottomNormContribution);
    
    // 在 frontend-module.ts 的样式部分
    const styleElement = document.createElement('style');
    styleElement.textContent = `
        .bottom-norm-widget {
            display: flex;
            flex-direction: column;
            height: 100%;
            overflow: hidden;
        }
    
        .bottom-norm-container {
            flex: 1;
            overflow: hidden;
        }
    
        /* 隐藏底部面板的标题栏（如果不需要） */
        .p-TabBar.theia-app-bottom .p-TabBar-content {
            display: none;
        }
    `;
    document.head.appendChild(styleElement);
});