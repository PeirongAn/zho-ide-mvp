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
            toggleKeybinding: 'ctrlcmd+shift+k'
        });
    }

    async initializeLayout(app: FrontendApplication): Promise<void> {
        setTimeout(() => this.ensureWidgetVisible(), 1000);
    }

    async onDidInitializeLayout(app: FrontendApplication): Promise<void> {
        await this.ensureWidgetVisible();
    }

    async onStart(app: FrontendApplication): Promise<void> {
        setTimeout(() => this.ensureWidgetVisible(), 2000);
    }

    private async ensureWidgetVisible(): Promise<void> {
        const widget = await this.getOrCreateWidget();
        if (!widget.isAttached) {
            await this.openView({ activate: false, reveal: true });
        }
        if (widget.isAttached && this.shell.getAreaFor(widget) !== 'right') {
            await this.shell.addWidget(widget, { area: 'right', rank: 1 });
        }
    }

    private async getOrCreateWidget(): Promise<RightWorkflowWidget> {
        return this.widgetManager.getOrCreateWidget<RightWorkflowWidget>(RightWorkflowWidget.ID);
    }

    registerCommands(commands: CommandRegistry): void {
        super.registerCommands(commands);
        commands.registerCommand(RightWorkflowToggleCommand, {
            execute: () => this.toggleView()
        });
    }
}
