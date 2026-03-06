import { inject, injectable } from '@theia/core/shared/inversify';
import { CommandRegistry, CommandContribution, Command } from '@theia/core/lib/common/command';
import { codicon } from '@theia/core/lib/browser/widgets';
import { TabBarToolbarContribution, TabBarToolbarRegistry } from '@theia/core/lib/browser/shell/tab-bar-toolbar';
import { ApplicationShell } from '@theia/core/lib/browser/shell/application-shell';
import { Widget } from '@theia/core/lib/browser/widgets/widget';

export const MAXIMIZE_PANEL = Command.toLocalizedCommand({
    id: 'zho.panel.toggleMaximize',
    label: '最大化/还原面板',
}, 'zho/panel/toggleMaximize');

@injectable()
export class PanelMaximizeContribution implements CommandContribution, TabBarToolbarContribution {

    @inject(ApplicationShell)
    protected readonly shell: ApplicationShell;

    private maximizedWidget: Widget | undefined;
    private savedArea: string | undefined;
    private savedState: {
        leftVisible: boolean;
        rightVisible: boolean;
        bottomVisible: boolean;
        leftSize: number;
        rightSize: number;
    } | undefined;

    registerCommands(commands: CommandRegistry): void {
        commands.registerCommand(MAXIMIZE_PANEL, {
            execute: (widget: Widget) => {
                if (widget) {
                    this.toggleMaximize(widget);
                }
            },
            isVisible: (widget: Widget) => widget instanceof Widget,
            isEnabled: (widget: Widget) => widget instanceof Widget,
        });
    }

    registerToolbarItems(registry: TabBarToolbarRegistry): void {
        registry.registerItem({
            id: MAXIMIZE_PANEL.id,
            command: MAXIMIZE_PANEL.id,
            icon: codicon('screen-full'),
            tooltip: '最大化/还原面板',
            priority: -1,
        });
    }

    private toggleMaximize(widget: Widget): void {
        if (this.maximizedWidget === widget) {
            this.restore();
        } else {
            this.maximize(widget);
        }
    }

    private getLeftPanelSize(): number {
        const handler = this.shell.leftPanelHandler as any;
        return handler.getPanelSize?.() ?? handler.dockPanel?.node?.offsetWidth ?? 300;
    }

    private getRightPanelSize(): number {
        const handler = this.shell.rightPanelHandler as any;
        return handler.getPanelSize?.() ?? handler.dockPanel?.node?.offsetWidth ?? 300;
    }

    private getTotalWidth(): number {
        return this.shell.node.offsetWidth;
    }

    private maximize(widget: Widget): void {
        if (this.maximizedWidget) {
            this.restore();
        }

        const area = this.shell.getAreaFor(widget);
        if (!area) return;

        this.savedState = {
            leftVisible: this.shell.leftPanelHandler.state.expansion !== 'collapsed',
            rightVisible: this.shell.rightPanelHandler.state.expansion !== 'collapsed',
            bottomVisible: this.shell.bottomPanel.isVisible,
            leftSize: this.getLeftPanelSize(),
            rightSize: this.getRightPanelSize(),
        };
        this.savedArea = area;

        const totalWidth = this.getTotalWidth();
        const sidebarWidth = 48;
        const maxPanelSize = totalWidth - sidebarWidth;

        if (area === 'left') {
            this.shell.rightPanelHandler.collapse();
            this.shell.bottomPanel.hide();
            requestAnimationFrame(() => {
                this.shell.leftPanelHandler.resize(maxPanelSize);
            });
        } else if (area === 'right') {
            this.shell.leftPanelHandler.collapse();
            this.shell.bottomPanel.hide();
            requestAnimationFrame(() => {
                this.shell.rightPanelHandler.resize(maxPanelSize);
            });
        } else if (area === 'bottom') {
            this.shell.leftPanelHandler.collapse();
            this.shell.rightPanelHandler.collapse();
            this.shell.bottomPanel.setHidden(false);
            if ('toggleMaximized' in this.shell.bottomPanel) {
                (this.shell.bottomPanel as any).toggleMaximized();
            }
        } else if (area === 'main') {
            this.shell.leftPanelHandler.collapse();
            this.shell.rightPanelHandler.collapse();
            this.shell.bottomPanel.hide();
        }

        this.maximizedWidget = widget;
    }

    private restore(): void {
        if (!this.savedState) {
            this.maximizedWidget = undefined;
            this.savedArea = undefined;
            return;
        }

        if (this.savedArea === 'bottom' && 'toggleMaximized' in this.shell.bottomPanel) {
            (this.shell.bottomPanel as any).toggleMaximized();
        }

        if (this.savedArea === 'left') {
            this.shell.leftPanelHandler.resize(this.savedState.leftSize);
        }
        if (this.savedArea === 'right') {
            this.shell.rightPanelHandler.resize(this.savedState.rightSize);
        }

        if (this.savedState.leftVisible) {
            this.shell.leftPanelHandler.expand();
            if (this.savedArea !== 'left') {
                requestAnimationFrame(() => {
                    this.shell.leftPanelHandler.resize(this.savedState!.leftSize);
                });
            }
        }
        if (this.savedState.rightVisible) {
            this.shell.rightPanelHandler.expand();
            if (this.savedArea !== 'right') {
                requestAnimationFrame(() => {
                    this.shell.rightPanelHandler.resize(this.savedState!.rightSize);
                });
            }
        }
        if (this.savedState.bottomVisible) {
            this.shell.bottomPanel.setHidden(false);
            this.shell.bottomPanel.show();
        }

        this.savedState = undefined;
        this.savedArea = undefined;
        this.maximizedWidget = undefined;
    }
}
