import { injectable } from '@theia/core/shared/inversify';
import {
    AbstractViewContribution,
    FrontendApplicationContribution,
    FrontendApplication,
} from '@theia/core/lib/browser';
import { Command, CommandRegistry } from '@theia/core/lib/common';
import { VideoPanelWidget } from './video-panel-widget';
import { VIDEO_PANEL_WIDGET_ID, VIDEO_PANEL_WIDGET_LABEL, VideoPanelCommands } from '../common/protocol';

const VideoPanelToggleCommand: Command = {
    id: VideoPanelCommands.TOGGLE.id,
    label: VideoPanelCommands.TOGGLE.label,
};

@injectable()
export class VideoPanelContribution extends AbstractViewContribution<VideoPanelWidget>
    implements FrontendApplicationContribution {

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
        await this.openView({ activate: false, reveal: true });
    }

    async onStart(_app: FrontendApplication): Promise<void> {
        await this.openView({ activate: false, reveal: true });
    }
}
