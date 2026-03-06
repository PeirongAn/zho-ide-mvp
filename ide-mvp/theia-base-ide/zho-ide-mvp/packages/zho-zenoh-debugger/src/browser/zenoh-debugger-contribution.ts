import { injectable } from '@theia/core/shared/inversify';
import {
    AbstractViewContribution,
    FrontendApplicationContribution,
    FrontendApplication,
} from '@theia/core/lib/browser';
import { ZenohDebuggerWidget } from './zenoh-debugger-widget';
import { ZENOH_DEBUGGER_WIDGET_ID, ZENOH_DEBUGGER_WIDGET_LABEL, ZenohDebuggerCommands } from '../common/protocol';

@injectable()
export class ZenohDebuggerContribution extends AbstractViewContribution<ZenohDebuggerWidget>
    implements FrontendApplicationContribution {

    constructor() {
        super({
            widgetId: ZENOH_DEBUGGER_WIDGET_ID,
            widgetName: ZENOH_DEBUGGER_WIDGET_LABEL,
            defaultWidgetOptions: {
                area: 'bottom',
                rank: 800,
            },
            toggleCommandId: ZenohDebuggerCommands.TOGGLE.id,
        });
    }

    async initializeLayout(_app: FrontendApplication): Promise<void> {
        // 不默认打开，用户需要时手动打开
    }
}
