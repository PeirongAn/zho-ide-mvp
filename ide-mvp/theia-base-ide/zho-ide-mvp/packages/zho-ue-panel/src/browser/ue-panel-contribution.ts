import { injectable } from '@theia/core/shared/inversify';
import { AbstractViewContribution, FrontendApplicationContribution, FrontendApplication } from '@theia/core/lib/browser';
import { Command, CommandRegistry } from '@theia/core/lib/common';
import { UEViewportWidget } from './ue-viewport-widget';
import { UE_PANEL_ID, UE_PANEL_LABEL, UEPanelCommands } from '../common/protocol';

export const UEPanelToggleCommand: Command = {
    id: UEPanelCommands.TOGGLE.id,
    label: UEPanelCommands.TOGGLE.label
};

@injectable()
export class UEPanelContribution extends AbstractViewContribution<UEViewportWidget> implements FrontendApplicationContribution {
    constructor() {
        super({
            widgetId: UE_PANEL_ID,
            widgetName: UE_PANEL_LABEL,
            defaultWidgetOptions: {
                area: 'main',
                rank: 500
            },
            toggleCommandId: UEPanelCommands.TOGGLE.id
        });
    }

    /**
     * 首次启动时（无存储布局）初始化布局，打开并激活 UE 面板
     */
    async initializeLayout(_app: FrontendApplication): Promise<void> {
        await this.openView({ activate: false, reveal: true });
    }

    private async delayedActivate(): Promise<void> {
        setTimeout(async () => {
            await this.openView({ activate: true, reveal: true });
        }, 2000);
    }
    /**
     * 在所有 contribution 的 initializeLayout 都完成后调用，
     * 确保 UE 面板处于激活状态（覆盖 welcome 页面的激活）
     */
    async onDidInitializeLayout(_app: FrontendApplication): Promise<void> {
        await this.delayedActivate();
    }

    registerCommands(commands: CommandRegistry): void {
        super.registerCommands(commands);
        commands.registerCommand(UEPanelToggleCommand, {
            execute: () => this.toggleView()
        });
    }
}
