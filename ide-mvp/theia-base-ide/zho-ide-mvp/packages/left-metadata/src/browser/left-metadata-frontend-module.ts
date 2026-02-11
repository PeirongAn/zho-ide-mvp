import { ContainerModule } from '@theia/core/shared/inversify';
import { 
    WidgetFactory, 
    FrontendApplicationContribution,
    bindViewContribution
} from '@theia/core/lib/browser';
import { CommandContribution } from '@theia/core/lib/common';
import { LeftMetadataWidget } from './left-metadata-widget';
import { LeftMetadataContribution } from './left-metadata-contribution';
import { LeftMetadataConstants } from '../common/protocol';

export default new ContainerModule((bind, unbind, isBound, rebind) => {
    // 绑定Widget
    bind(LeftMetadataWidget).toSelf().inSingletonScope();
    bind(WidgetFactory)
        .toDynamicValue(ctx => ({
            id: LeftMetadataConstants.WIDGET_ID,
            createWidget: () => ctx.container.get<LeftMetadataWidget>(LeftMetadataWidget)
        }))
        .inSingletonScope();
    
    // 绑定Contribution
    bindViewContribution(bind, LeftMetadataContribution);
    bind(FrontendApplicationContribution).toService(LeftMetadataContribution);
    bind(CommandContribution).toService(LeftMetadataContribution);
    
    // 左侧面板样式 - 简化版
    const styleElement = document.createElement('style');
    styleElement.textContent = `
        .left-metadata-widget {
            height: 100%;
            overflow: hidden;
        }
    
        .left-metadata-container {
            width: 100%;
            height: 100%;
            padding: 0;
            margin: 0;
            border: 0;
        }
        
        /* 隐藏左侧面板标题栏（标签页） */
        .p-TabBar.theia-app-left [data-id="${LeftMetadataConstants.WIDGET_ID}"] {
            display: none !important;
        }
        
        /* 确保iframe撑满 */
        #left-metadata-iframe {
            width: 100%;
            height: 100%;
            border: none;
        }
    `;
    document.head.appendChild(styleElement);
});