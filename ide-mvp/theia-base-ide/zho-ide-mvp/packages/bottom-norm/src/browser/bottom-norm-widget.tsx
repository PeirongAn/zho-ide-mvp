import { injectable, postConstruct } from '@theia/core/shared/inversify';
import { ReactWidget } from '@theia/core/lib/browser/widgets/react-widget';
import { Message } from '@theia/core/lib/browser/widgets/widget';
import { ExtractableWidget } from '@theia/core/lib/browser/widgets';
import * as React from 'react';
import { BottomNormConstants } from '../common/protocol';

@injectable()
export class BottomNormWidget extends ReactWidget implements ExtractableWidget {
    
    static readonly ID = BottomNormConstants.WIDGET_ID;
    static readonly LABEL = BottomNormConstants.WIDGET_LABEL;

    isExtractable: boolean = true;
    secondaryWindow: Window | undefined = undefined;
    
    private url: string = BottomNormConstants.DEFAULT_URL;
    
    constructor() {
        super();
        this.id = BottomNormWidget.ID;
        this.title.label = BottomNormWidget.LABEL;
        this.title.caption = BottomNormWidget.LABEL;
        this.title.closable = false;
        this.title.iconClass = 'codicon codicon-globe';
        this.addClass('bottom-norm-widget');
    }
    
    @postConstruct()
    protected init(): void {
        this.update();
    }
    
    protected render(): React.ReactNode {
        return (
            <div className='bottom-norm-container' style={{
                width: '100%',
                height: '100%',
                overflow: 'hidden',
                position: 'relative'
            }}>
                <iframe
                    id='bottom-norm-iframe'
                    src={this.url}
                    title='Bottom Panel'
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