import { injectable } from '@theia/core/shared/inversify';
import { AbstractViewContribution, FrontendApplicationContribution } from '@theia/core/lib/browser';
import { Command, CommandRegistry } from '@theia/core/lib/common';
import { HypergraphPanelWidget } from './hypergraph-panel-widget';
import { HYPERGRAPH_PANEL_ID, HYPERGRAPH_PANEL_LABEL, HypergraphPanelCommands } from '../common/protocol';

export const HypergraphPanelToggleCommand: Command = {
    id: HypergraphPanelCommands.TOGGLE.id,
    label: HypergraphPanelCommands.TOGGLE.label,
};

@injectable()
export class HypergraphPanelContribution
    extends AbstractViewContribution<HypergraphPanelWidget>
    implements FrontendApplicationContribution {

    constructor() {
        super({
            widgetId: HYPERGRAPH_PANEL_ID,
            widgetName: HYPERGRAPH_PANEL_LABEL,
            defaultWidgetOptions: {
                area: 'bottom',
                rank: 200,
            },
            toggleCommandId: HypergraphPanelCommands.TOGGLE.id,
        });
    }

    async initializeLayout(): Promise<void> {
        await this.openView({ activate: false, reveal: false });
    }

    registerCommands(commands: CommandRegistry): void {
        super.registerCommands(commands);
        commands.registerCommand(HypergraphPanelToggleCommand, {
            execute: () => this.toggleView(),
        });
    }
}
