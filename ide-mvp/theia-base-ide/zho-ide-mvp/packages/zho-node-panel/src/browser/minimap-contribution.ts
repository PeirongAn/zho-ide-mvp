import { injectable } from '@theia/core/shared/inversify';
import { AbstractViewContribution } from '@theia/core/lib/browser';
import { Command, CommandRegistry } from '@theia/core/lib/common';
import { MinimapWidget } from './minimap-widget';
import { MINIMAP_ID, MINIMAP_LABEL, MinimapCommands } from '../common/protocol';

export const MinimapToggleCommand: Command = {
    id: MinimapCommands.TOGGLE.id,
    label: MinimapCommands.TOGGLE.label
};

@injectable()
export class MinimapContribution extends AbstractViewContribution<MinimapWidget> {

    constructor() {
        super({
            widgetId: MINIMAP_ID,
            widgetName: MINIMAP_LABEL,
            defaultWidgetOptions: {
                area: 'bottom',
                rank: 600
            },
            toggleCommandId: MinimapCommands.TOGGLE.id
        });
    }

    registerCommands(commands: CommandRegistry): void {
        super.registerCommands(commands);
        commands.registerCommand(MinimapToggleCommand, {
            execute: () => this.toggleView()
        });
    }
}
