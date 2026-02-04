import { injectable } from '@theia/core/shared/inversify';
import { AbstractViewContribution, FrontendApplicationContribution } from '@theia/core/lib/browser';
import { Command, CommandRegistry } from '@theia/core/lib/common';
import { LogPanelWidget } from './log-panel-widget';
import { LOG_PANEL_ID, LOG_PANEL_LABEL, LogPanelCommands } from '../common/protocol';

export const LogPanelToggleCommand: Command = {
    id: LogPanelCommands.TOGGLE.id,
    label: LogPanelCommands.TOGGLE.label
};

@injectable()
export class LogPanelContribution extends AbstractViewContribution<LogPanelWidget> implements FrontendApplicationContribution {

    constructor() {
        super({
            widgetId: LOG_PANEL_ID,
            widgetName: LOG_PANEL_LABEL,
            defaultWidgetOptions: {
                area: 'bottom',
                rank: 200
            },
            toggleCommandId: LogPanelCommands.TOGGLE.id
        });
    }

    async initializeLayout(): Promise<void> {
        // 启动时自动打开面板
        await this.openView({ activate: false, reveal: true });
    }

    registerCommands(commands: CommandRegistry): void {
        super.registerCommands(commands);
        commands.registerCommand(LogPanelToggleCommand, {
            execute: () => this.toggleView()
        });
    }
}
