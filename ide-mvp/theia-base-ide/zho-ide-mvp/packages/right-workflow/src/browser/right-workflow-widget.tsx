import { injectable, postConstruct } from '@theia/core/shared/inversify';
import { ReactWidget } from '@theia/core/lib/browser/widgets/react-widget';
import { Message } from '@theia/core/lib/browser/widgets/widget';
import * as React from 'react';
import { RightWorkflowConstants } from '../common/protocol';

@injectable()
export class RightWorkflowWidget extends ReactWidget {
    
    static readonly ID = RightWorkflowConstants.WIDGET_ID;
    static readonly LABEL = RightWorkflowConstants.WIDGET_LABEL;
    
    private url: string = RightWorkflowConstants.DEFAULT_URL;
    
    constructor() {
        super();
        this.id = RightWorkflowWidget.ID;
        this.title.label = RightWorkflowWidget.LABEL;
        this.title.caption = RightWorkflowWidget.LABEL;
        this.title.closable = false;
        this.title.iconClass = 'codicon codicon-globe';
        this.addClass('right-workflow-widget');
    }
    
    @postConstruct()
    protected init(): void {
        this.update();
    }
    
    protected render(): React.ReactNode {
        return (
            <div className='right-workflow-container' style={{
                width: '100%',
                height: '100%',
                overflow: 'hidden',
                position: 'relative'
            }}>
                <iframe
                    id='right-workflow-iframe'
                    src={this.url}
                    title='Right Workfloe'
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