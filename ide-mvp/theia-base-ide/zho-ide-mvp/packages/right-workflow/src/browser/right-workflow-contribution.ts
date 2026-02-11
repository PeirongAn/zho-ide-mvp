import { injectable, inject } from '@theia/core/shared/inversify';
import { 
    AbstractViewContribution, 
    FrontendApplicationContribution, 
    FrontendApplication 
} from '@theia/core/lib/browser';
import { Command, CommandRegistry } from '@theia/core/lib/common';
import { RightWorkflowWidget } from './right-workflow-widget';
import { 
    RightWorkflowConstants, 
    RightWorkflowCommands 
} from '../common/protocol';
import { WidgetManager } from '@theia/core/lib/browser/widget-manager';
import { ApplicationShell } from '@theia/core/lib/browser/shell/application-shell';

export const RightWorkflowToggleCommand: Command = {
    id: RightWorkflowCommands.TOGGLE.id,
    label: RightWorkflowCommands.TOGGLE.label,
    category: 'View'
};

export const RightWorkflowSetUrlCommand: Command = {
    id: RightWorkflowCommands.SET_URL.id,
    label: RightWorkflowCommands.SET_URL.label,
    category: 'View'
};

@injectable()
export class RightWorkflowContribution extends AbstractViewContribution<RightWorkflowWidget> 
    implements FrontendApplicationContribution {
    
    @inject(WidgetManager)
    protected readonly widgetManager!: WidgetManager;
    
    @inject(ApplicationShell)
    protected readonly shell!: ApplicationShell;
    
    constructor() {
        super({
            widgetId: RightWorkflowConstants.WIDGET_ID,
            widgetName: RightWorkflowConstants.WIDGET_LABEL,
            defaultWidgetOptions: {
                area: 'right',
                rank: 1 
            },
            toggleCommandId: RightWorkflowCommands.TOGGLE.id,
            toggleKeybinding: 'ctrlcmd+shift+k' // 快捷键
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
        if (widget.isAttached && this.shell.getAreaFor(widget) !== 'right') {
            await this.shell.addWidget(widget, {
                area: 'right',
                rank: 1
            });
        }
    }
    
    /**
     * 获取或创建widget
     */
    private async getOrCreateWidget(): Promise<RightWorkflowWidget> {
        return this.widgetManager.getOrCreateWidget<RightWorkflowWidget>(RightWorkflowWidget.ID);
    }
    
    /**
     * 注册命令
     */
    registerCommands(commands: CommandRegistry): void {
        super.registerCommands(commands);
        
        // 注册切换命令
        commands.registerCommand(RightWorkflowToggleCommand, {
            execute: () => this.toggleView()
        });
        
        // 注册设置URL命令
        commands.registerCommand(RightWorkflowSetUrlCommand, {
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