import { injectable } from '@theia/core/shared/inversify';
import { AbstractViewContribution, FrontendApplicationContribution } from '@theia/core/lib/browser';
import { Command, CommandRegistry } from '@theia/core/lib/common';
import { PerformancePanelWidget } from './performance-panel-widget';
import { PERFORMANCE_PANEL_ID, PERFORMANCE_PANEL_LABEL, PerformancePanelCommands } from '../common/protocol';

export const PerformancePanelToggleCommand: Command = {
    id: PerformancePanelCommands.TOGGLE.id,
    label: PerformancePanelCommands.TOGGLE.label
};

@injectable()
export class PerformancePanelContribution extends AbstractViewContribution<PerformancePanelWidget> implements FrontendApplicationContribution {

    constructor() {
        super({
            widgetId: PERFORMANCE_PANEL_ID,
            widgetName: PERFORMANCE_PANEL_LABEL,
            defaultWidgetOptions: {
                area: 'bottom',
                rank: 100   // 排在日志面板前面
            },
            toggleCommandId: PerformancePanelCommands.TOGGLE.id
        });
    }

    async initializeLayout(): Promise<void> {
        await this.openView({ activate: false, reveal: true });
    }

    registerCommands(commands: CommandRegistry): void {
        super.registerCommands(commands);
        commands.registerCommand(PerformancePanelToggleCommand, {
            execute: () => this.toggleView()
        });
    }
}
