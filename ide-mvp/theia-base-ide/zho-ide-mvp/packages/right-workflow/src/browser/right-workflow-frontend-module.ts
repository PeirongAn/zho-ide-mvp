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

export default new ContainerModule((bind, unbind, isBound, rebind) => {
    // 绑定Widget
    bind(RightWorkflowWidget).toSelf().inSingletonScope();
    bind(WidgetFactory)
        .toDynamicValue(ctx => ({
            id: RightWorkflowConstants.WIDGET_ID,
            createWidget: () => ctx.container.get<RightWorkflowWidget>(RightWorkflowWidget)
        }))
        .inSingletonScope();
    
    // 绑定Contribution
    bindViewContribution(bind, RightWorkflowContribution);
    bind(FrontendApplicationContribution).toService(RightWorkflowContribution);
    bind(CommandContribution).toService(RightWorkflowContribution);
    
    // 右侧面板样式 - 简化版
    const styleElement = document.createElement('style');
    styleElement.textContent = `
        /* 1. 确保widget根容器高度占满 */
        .right-workflow-widget {
            height: 100%;
            overflow: hidden;
            display: flex; /* 新增：启用flex布局，便于子元素管理 */
            flex-direction: column;
        }
    
        /* 2. 中间容器设置，去除内外边距 */
        .right-workflow-container {
            width: 100%;
            height: 100%;
            padding: 0;
            margin: 0;
            border: 0;
            display: flex; /* 新增：同样启用flex，作为iframe的直接父容器 */
            flex: 1; /* 新增：占据所有可用空间 */
            min-height: 0; /* 关键：防止flex容器在内容溢出时无限扩张 */
        }
        
        /* 3. 【核心修正】隐藏右侧面板标题栏（标签页）*/
        /* 原选择器针对的是.theia-app-left（左侧），现修正为.theia-app-right（右侧）*/
        .p-TabBar.theia-app-right [data-id="${RightWorkflowConstants.WIDGET_ID}"] {
            display: none !important;
        }
        
        /* 4. 确保iframe撑满整个容器 */
        #right-workflow-iframe {
            width: 100%;
            height: 100%;
            border: none;
            display: block; /* 确保iframe作为块元素 */
            flex: 1; /* 新增：填充flex容器的全部空间 */
            min-height: 0; /* 关键：与父容器的min-height: 0配合，实现正确收缩 */
        }
    `;
    document.head.appendChild(styleElement);
});