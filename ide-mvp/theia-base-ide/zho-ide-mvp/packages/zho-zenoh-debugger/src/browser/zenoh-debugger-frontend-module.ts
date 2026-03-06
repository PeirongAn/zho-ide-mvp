import { ContainerModule } from '@theia/core/shared/inversify';
import {
    WidgetFactory,
    FrontendApplicationContribution,
    bindViewContribution,
    WebSocketConnectionProvider,
} from '@theia/core/lib/browser';
import { Emitter } from '@theia/core/lib/common';
import { CommandContribution } from '@theia/core/lib/common';
import { ZenohDebuggerWidget } from './zenoh-debugger-widget';
import { ZenohDebuggerContribution } from './zenoh-debugger-contribution';
import {
    ZENOH_DEBUGGER_WIDGET_ID,
    ZENOH_DEBUGGER_PATH,
    ZenohDebuggerService,
    ZenohDebuggerClient,
    ZenohDebuggerMessageEmitter,
    DebugMessage,
} from '../common/protocol';

import './style.css';

export default new ContainerModule((bind) => {
    const messageEmitter = new Emitter<DebugMessage>();
    bind(ZenohDebuggerMessageEmitter).toConstantValue(messageEmitter);

    bind(ZenohDebuggerWidget).toSelf().inSingletonScope();
    bind(WidgetFactory)
        .toDynamicValue(ctx => ({
            id: ZENOH_DEBUGGER_WIDGET_ID,
            createWidget: () => ctx.container.get(ZenohDebuggerWidget),
        }))
        .inSingletonScope();

    bindViewContribution(bind, ZenohDebuggerContribution);
    bind(FrontendApplicationContribution).toService(ZenohDebuggerContribution);
    bind(CommandContribution).toService(ZenohDebuggerContribution);

    bind(ZenohDebuggerService).toDynamicValue(ctx => {
        const provider = ctx.container.get(WebSocketConnectionProvider);
        const clientImpl: ZenohDebuggerClient = {
            onDebugMessage: (msg: DebugMessage) => {
                messageEmitter.fire(msg);
            },
        };
        return provider.createProxy<ZenohDebuggerService>(ZENOH_DEBUGGER_PATH, clientImpl);
    }).inSingletonScope();
});
