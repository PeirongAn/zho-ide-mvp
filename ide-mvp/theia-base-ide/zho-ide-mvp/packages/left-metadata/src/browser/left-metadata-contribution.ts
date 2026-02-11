import { injectable, inject } from '@theia/core/shared/inversify';
import { 
    AbstractViewContribution, 
    FrontendApplicationContribution, 
    FrontendApplication 
} from '@theia/core/lib/browser';
import { Command, CommandRegistry } from '@theia/core/lib/common';
import { LeftMetadataWidget } from './left-metadata-widget';
import { 
    LeftMetadataConstants, 
    LeftMetadataCommands 
} from '../common/protocol';
import { WidgetManager } from '@theia/core/lib/browser/widget-manager';
import { ApplicationShell } from '@theia/core/lib/browser/shell/application-shell';

export const LeftMetadataToggleCommand: Command = {
    id: LeftMetadataCommands.TOGGLE.id,
    label: LeftMetadataCommands.TOGGLE.label,
    category: 'View'
};

export const LeftMetadataSetUrlCommand: Command = {
    id: LeftMetadataCommands.SET_URL.id,
    label: LeftMetadataCommands.SET_URL.label,
    category: 'View'
};

@injectable()
export class LeftMetadataContribution extends AbstractViewContribution<LeftMetadataWidget> 
    implements FrontendApplicationContribution {
    
    @inject(WidgetManager)
    protected readonly widgetManager!: WidgetManager;
    
    @inject(ApplicationShell)
    protected readonly shell!: ApplicationShell;
    
    constructor() {
        super({
            widgetId: LeftMetadataConstants.WIDGET_ID,
            widgetName: LeftMetadataConstants.WIDGET_LABEL,
            defaultWidgetOptions: {
                area: 'left',
                rank: 1 
            },
            toggleCommandId: LeftMetadataCommands.TOGGLE.id,
            toggleKeybinding: 'ctrlcmd+shift+l' // 快捷键
        });
    }
    
    /**
     * 在应用启动时初始化布局
     */
    async initializeLayout(app: FrontendApplication): Promise<void> {
        // 延迟打开，确保布局系统已就绪
        setTimeout(() => this.ensureWidgetVisible(), 1000);
    }
    
    /**
     * 在布局初始化完成后确保widget可见
     */
    async onDidInitializeLayout(app: FrontendApplication): Promise<void> {
        // 再次确保widget可见
        await this.ensureWidgetVisible();
    }
    
    /**
     * 应用启动完成时
     */
    async onStart(app: FrontendApplication): Promise<void> {
        // 最终检查并确保widget显示
        setTimeout(() => this.ensureWidgetVisible(), 2000);
    }
    
    /**
     * 确保widget可见
     */
    private async ensureWidgetVisible(): Promise<void> {
        const widget = await this.getOrCreateWidget();
        if (!widget.isAttached) {
            await this.openView({
                activate: false, // 不激活，只是打开
                reveal: true
            });
        }
        
        // 确保widget在底部区域
        if (widget.isAttached && this.shell.getAreaFor(widget) !== 'left') {
            await this.shell.addWidget(widget, {
                area: 'left',
                rank: 700
            });
        }
    }
    
    /**
     * 获取或创建widget
     */
    private async getOrCreateWidget(): Promise<LeftMetadataWidget> {
        return this.widgetManager.getOrCreateWidget<LeftMetadataWidget>(LeftMetadataWidget.ID);
    }
    
    /**
     * 注册命令
     */
    registerCommands(commands: CommandRegistry): void {
        super.registerCommands(commands);
        
        // 注册切换命令
        commands.registerCommand(LeftMetadataToggleCommand, {
            execute: () => this.toggleView()
        });
        
        // 注册设置URL命令
        commands.registerCommand(LeftMetadataSetUrlCommand, {
            execute: (url?: string) => this.setUrl(url)
        });
    }
    
    /**
     * 设置widget的URL
     */
    private async setUrl(url?: string): Promise<void> {
        const widget = await this.getOrCreateWidget();
        
        if (!url) {
            // 如果没有提供URL，弹出一个输入框
            const newUrl = prompt('Enter URL:', widget.getUrl());
            if (newUrl) {
                widget.setUrl(newUrl);
            }
        } else {
            widget.setUrl(url);
        }
    }
}