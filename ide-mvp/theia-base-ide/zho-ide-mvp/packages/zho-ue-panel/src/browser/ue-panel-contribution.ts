import { injectable } from '@theia/core/shared/inversify';
import { AbstractViewContribution, FrontendApplicationContribution } from '@theia/core/lib/browser';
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
                rank: 100
            },
            toggleCommandId: UEPanelCommands.TOGGLE.id
        });
    }

    async initializeLayout(): Promise<void> {
        // UE 面板默认不自动打开，需要用户手动打开
        // await this.openView({ activate: false, reveal: true });
    }

    registerCommands(commands: CommandRegistry): void {
        super.registerCommands(commands);
        commands.registerCommand(UEPanelToggleCommand, {
            execute: () => this.toggleView()
        });
    }
}
