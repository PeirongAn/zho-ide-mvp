/**
 * HarmonyOS Panel Contribution
 */

import { injectable } from '@theia/core/shared/inversify';
import { AbstractViewContribution, FrontendApplicationContribution } from '@theia/core/lib/browser';
import { Command, CommandRegistry } from '@theia/core/lib/common';
import { HarmonyOSPanelWidget } from './harmonyos-panel-widget';
import { HARMONYOS_PANEL_ID, HARMONYOS_PANEL_LABEL } from '../common/protocol';

export const HarmonyOSPanelCommand: Command = {
    id: 'zho.harmonyos.toggle',
    label: 'Toggle HarmonyOS Panel'
};

@injectable()
export class HarmonyOSContribution extends AbstractViewContribution<HarmonyOSPanelWidget> implements FrontendApplicationContribution {

    constructor() {
        super({
            widgetId: HARMONYOS_PANEL_ID,
            widgetName: HARMONYOS_PANEL_LABEL,
            defaultWidgetOptions: {
                area: 'right',
                rank: 400
            },
            toggleCommandId: HarmonyOSPanelCommand.id
        });
    }

    async initializeLayout(): Promise<void> {
        // Don't open by default
    }

    registerCommands(commands: CommandRegistry): void {
        super.registerCommands(commands);
        commands.registerCommand(HarmonyOSPanelCommand, {
            execute: () => this.toggleView()
        });
    }
}
