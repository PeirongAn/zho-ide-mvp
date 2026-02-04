import { injectable } from '@theia/core/shared/inversify';
import { AbstractViewContribution, FrontendApplicationContribution } from '@theia/core/lib/browser';
import { Command, CommandRegistry } from '@theia/core/lib/common';
import { TaskPanelWidget } from './task-panel-widget';
import { TASK_PANEL_ID, TASK_PANEL_LABEL, TaskPanelCommands } from '../common/protocol';

export const TaskPanelToggleCommand: Command = {
    id: TaskPanelCommands.TOGGLE.id,
    label: TaskPanelCommands.TOGGLE.label
};

@injectable()
export class TaskPanelContribution extends AbstractViewContribution<TaskPanelWidget> implements FrontendApplicationContribution {

    constructor() {
        super({
            widgetId: TASK_PANEL_ID,
            widgetName: TASK_PANEL_LABEL,
            defaultWidgetOptions: {
                area: 'right',
                rank: 200
            },
            toggleCommandId: TaskPanelCommands.TOGGLE.id
        });
    }

    async initializeLayout(): Promise<void> {
        // 启动时自动打开面板
        await this.openView({ activate: false, reveal: true });
    }

    registerCommands(commands: CommandRegistry): void {
        super.registerCommands(commands);
        commands.registerCommand(TaskPanelToggleCommand, {
            execute: () => this.toggleView()
        });
    }
}
