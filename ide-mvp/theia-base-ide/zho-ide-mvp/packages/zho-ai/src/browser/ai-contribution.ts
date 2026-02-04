/**
 * AI Panel Contribution
 */

import { injectable } from '@theia/core/shared/inversify';
import { AbstractViewContribution, FrontendApplicationContribution } from '@theia/core/lib/browser';
import { Command, CommandRegistry } from '@theia/core/lib/common';
import { AIConfigWidget } from './ai-config-widget';

export const AIConfigCommand: Command = {
    id: 'zho.ai.config.toggle',
    label: 'Toggle AI Configuration'
};

@injectable()
export class AIContribution extends AbstractViewContribution<AIConfigWidget> implements FrontendApplicationContribution {

    constructor() {
        super({
            widgetId: AIConfigWidget.ID,
            widgetName: AIConfigWidget.LABEL,
            defaultWidgetOptions: {
                area: 'right',
                rank: 500
            },
            toggleCommandId: AIConfigCommand.id
        });
    }

    async initializeLayout(): Promise<void> {
        // Don't open by default
    }

    registerCommands(commands: CommandRegistry): void {
        super.registerCommands(commands);
        commands.registerCommand(AIConfigCommand, {
            execute: () => this.toggleView()
        });
    }
}
