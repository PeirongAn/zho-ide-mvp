import * as React from 'react';
import { injectable, postConstruct } from '@theia/core/shared/inversify';
import { ReactWidget } from '@theia/core/lib/browser/widgets/react-widget';
import { Message } from '@theia/core/lib/browser/widgets/widget';
import { ExtractableWidget } from '@theia/core/lib/browser/widgets';
import { HYPERGRAPH_PANEL_ID, HYPERGRAPH_PANEL_LABEL } from '../common/protocol';
import { HypergraphView } from './components/hypergraph-view';

const DEFAULT_BACKEND_URL = 'http://localhost:8000';

@injectable()
export class HypergraphPanelWidget extends ReactWidget implements ExtractableWidget {

    static readonly ID = HYPERGRAPH_PANEL_ID;
    static readonly LABEL = HYPERGRAPH_PANEL_LABEL;

    isExtractable: boolean = true;
    secondaryWindow: Window | undefined = undefined;

    protected backendUrl: string = DEFAULT_BACKEND_URL;

    @postConstruct()
    protected init(): void {
        this.id = HypergraphPanelWidget.ID;
        this.title.label = HypergraphPanelWidget.LABEL;
        this.title.caption = HypergraphPanelWidget.LABEL;
        this.title.closable = true;
        this.title.iconClass = 'codicon codicon-type-hierarchy';
        this.update();
    }

    setBackendUrl(url: string): void {
        this.backendUrl = url;
        this.update();
    }

    protected onActivateRequest(msg: Message): void {
        super.onActivateRequest(msg);
        this.update();
    }

    protected render(): React.ReactNode {
        return <HypergraphView backendUrl={this.backendUrl} />;
    }
}
