import { injectable } from '@theia/core/shared/inversify';
import { AbstractViewContribution, FrontendApplicationContribution } from '@theia/core/lib/browser';
import { Command, CommandRegistry, MenuModelRegistry } from '@theia/core/lib/common';
import { NodePanelWidget } from './node-panel-widget';
import { NODE_PANEL_ID, NODE_PANEL_LABEL, NodePanelCommands } from '../common/protocol';

export const NodePanelToggleCommand: Command = {
    id: NodePanelCommands.TOGGLE.id,
    label: NodePanelCommands.TOGGLE.label
};

@injectable()
export class NodePanelContribution extends AbstractViewContribution<NodePanelWidget> implements FrontendApplicationContribution {

    constructor() {
        super({
            widgetId: NODE_PANEL_ID,
            widgetName: NODE_PANEL_LABEL,
            defaultWidgetOptions: {
                area: 'left',
                rank: 500
            },
            toggleCommandId: NodePanelCommands.TOGGLE.id
        });
    }

    async initializeLayout(): Promise<void> {
        // 启动时自动打开面板
        await this.openView({ activate: false, reveal: true });
    }

    registerCommands(commands: CommandRegistry): void {
        super.registerCommands(commands);
        commands.registerCommand(NodePanelToggleCommand, {
            execute: () => this.toggleView()
        });
    }

    registerMenus(menus: MenuModelRegistry): void {
        super.registerMenus(menus);
        // 可以在这里添加菜单项
    }
}
