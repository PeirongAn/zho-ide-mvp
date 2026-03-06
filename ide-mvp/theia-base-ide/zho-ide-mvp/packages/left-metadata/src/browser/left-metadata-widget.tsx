import { injectable, postConstruct } from '@theia/core/shared/inversify';
import { ReactWidget } from '@theia/core/lib/browser/widgets/react-widget';
import { Message } from '@theia/core/lib/browser/widgets/widget';
import { ExtractableWidget } from '@theia/core/lib/browser/widgets';
import * as React from 'react';
import { LeftMetadataConstants } from '../common/protocol';

@injectable()
export class LeftMetadataWidget extends ReactWidget implements ExtractableWidget {
    
    static readonly ID = LeftMetadataConstants.WIDGET_ID;
    static readonly LABEL = LeftMetadataConstants.WIDGET_LABEL;

    isExtractable: boolean = true;
    secondaryWindow: Window | undefined = undefined;
    
    private url: string = LeftMetadataConstants.DEFAULT_URL;
    
    constructor() {
        super();
        this.id = LeftMetadataWidget.ID;
        this.title.label = LeftMetadataWidget.LABEL;
        this.title.caption = LeftMetadataWidget.LABEL;
        this.title.closable = false;
        this.title.iconClass = 'codicon codicon-globe';
        this.addClass('left-metadata-widget');
    }
    
    @postConstruct()
    protected init(): void {
        this.update();
    }
    
    protected render(): React.ReactNode {
        return (
            <div className='left-metadata-container' style={{
                width: '100%',
                height: '100%',
                overflow: 'hidden',
                position: 'relative'
            }}>
                <iframe
                    id='left-metadata-iframe'
                    src={this.url}
                    title='Left Metadata'
                    sandbox='allow-same-origin allow-scripts allow-popups allow-forms'
                    allowFullScreen
                    style={{
                        width: '100%',
                        height: '100%',
                        border: 'none',
                        backgroundColor: 'white'
                    }}
                />
            </div>
        );
    }
    
    protected onActivateRequest(msg: Message): void {
        super.onActivateRequest(msg);
        this.update();
    }
    
    public setUrl(url: string): void {
        this.url = url;
        this.update();
    }
    
    public getUrl(): string {
        return this.url;
    }
}