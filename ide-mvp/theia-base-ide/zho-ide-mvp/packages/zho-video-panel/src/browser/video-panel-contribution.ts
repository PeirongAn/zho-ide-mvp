import { injectable, inject } from '@theia/core/shared/inversify';
import {
    AbstractViewContribution,
    FrontendApplicationContribution,
    FrontendApplication,
} from '@theia/core/lib/browser';
import { Command, CommandRegistry } from '@theia/core/lib/common';
import { WidgetManager } from '@theia/core/lib/browser/widget-manager';
import { ApplicationShell } from '@theia/core/lib/browser/shell/application-shell';
import { VideoPanelWidget } from './video-panel-widget';
import { VIDEO_PANEL_WIDGET_ID, VIDEO_PANEL_WIDGET_LABEL, VideoPanelCommands } from '../common/protocol';

/** 与 zho-node-panel 中 MINIMAP_ID 保持一致，避免跨包依赖 */
const MINIMAP_WIDGET_ID = 'zho-minimap';

const VideoPanelToggleCommand: Command = {
    id: VideoPanelCommands.TOGGLE.id,
    label: VideoPanelCommands.TOGGLE.label,
};

@injectable()
export class VideoPanelContribution extends AbstractViewContribution<VideoPanelWidget>
    implements FrontendApplicationContribution {

    @inject(WidgetManager)
    protected readonly widgetManager!: WidgetManager;

    @inject(ApplicationShell)
    protected readonly shell!: ApplicationShell;

    constructor() {
        super({
            widgetId: VIDEO_PANEL_WIDGET_ID,
            widgetName: VIDEO_PANEL_WIDGET_LABEL,
            defaultWidgetOptions: {
                area: 'bottom',
                rank: 700,
            },
            toggleCommandId: VideoPanelCommands.TOGGLE.id,
        });
    }

    registerCommands(commands: CommandRegistry): void {
        super.registerCommands(commands);
        commands.registerCommand(VideoPanelToggleCommand, {
            execute: () => this.toggleView(),
        });
    }

    async initializeLayout(_app: FrontendApplication): Promise<void> {
        await this.arrangeSideBySide();
    }

    async onStart(_app: FrontendApplication): Promise<void> {
        // 延迟等待工作区布局恢复完成，再决定是否做初始并排
        setTimeout(() => this.arrangeSideBySide(), 1500);
    }

    /**
     * 将小地图（左）与视频面板（右）并排放在底部。
     * 每次启动都强制执行，防止旧的保存布局覆盖初始排列。
     */
    private async arrangeSideBySide(): Promise<void> {
        try {
            // 1. 确保小地图已挂载到底部
            const minimapWidget = await this.widgetManager.getOrCreateWidget(MINIMAP_WIDGET_ID);
            if (!minimapWidget.isAttached) {
                await this.shell.addWidget(minimapWidget, { area: 'bottom' });
            }

            // 2. 获取/创建视频面板
            const videoWidget = await this.widgetManager.getOrCreateWidget<VideoPanelWidget>(VIDEO_PANEL_WIDGET_ID);

            // 3. 每次启动都强制 split-right（Lumino 对已 attached widget 做 addWidget 是"移动"，不会崩溃）
            await this.shell.addWidget(videoWidget, {
                ref: minimapWidget,
                mode: 'split-right',
            });
        } catch {
            // split-right 不支持时降级普通打开
            await this.openView({ activate: false, reveal: true });
        }
    }
}
