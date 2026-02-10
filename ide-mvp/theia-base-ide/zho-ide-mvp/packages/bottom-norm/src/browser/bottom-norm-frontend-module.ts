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
    
    // 添加样式来控制底部面板高度
    const styleElement = document.createElement('style');
    styleElement.textContent = `
        /* 设置底部面板的初始高度 */
        .p-BottomPanel {
            min-height: 300px !important;
            max-height: 80vh !important;
        }
        
        /* 确保分割手柄可见 */
        .p-SplitPanel-handle[data-orientation='horizontal'] {
            height: 5px !important;
            background-color: var(--theia-panel-border) !important;
        }
        
        /* 底部面板内容区域 */
        .theia-bottom-content-panel {
            height: 100%;
        }
    `;
    document.head.appendChild(styleElement);
});