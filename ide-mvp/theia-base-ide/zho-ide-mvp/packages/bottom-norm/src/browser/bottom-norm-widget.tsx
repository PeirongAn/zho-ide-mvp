import { injectable, postConstruct } from '@theia/core/shared/inversify';
import { ReactWidget } from '@theia/core/lib/browser/widgets/react-widget';
import { Message } from '@theia/core/lib/browser/widgets/widget';
import * as React from 'react';
import { BottomNormConstants } from '../common/protocol';

@injectable()
export class BottomNormWidget extends ReactWidget {
    
    static readonly ID = BottomNormConstants.WIDGET_ID;
    static readonly LABEL = BottomNormConstants.WIDGET_LABEL;
    
    private url: string = BottomNormConstants.DEFAULT_URL;
    private inputRef: React.RefObject<HTMLInputElement>;
    
    constructor() {
        super();
        this.id = BottomNormWidget.ID;
        this.title.label = BottomNormWidget.LABEL;
        this.title.caption = BottomNormWidget.LABEL;
        this.title.closable = false; // 防止用户关闭
        this.title.iconClass = 'codicon codicon-globe';
        this.inputRef = React.createRef();
        this.addClass('bottom-norm-widget');
    }
    
    @postConstruct()
    protected init(): void {
        this.update();
    }
    
    protected render(): React.ReactNode {
        return (
            <div className='bottom-norm-container'>
                <div className='bottom-norm-toolbar'>
                    <div className='toolbar-left'>
                        <button 
                            className='theia-button secondary'
                            onClick={() => this.goBack()}
                            title='Go Back'
                        >
                            <i className='codicon codicon-arrow-left'></i>
                        </button>
                        <button 
                            className='theia-button secondary'
                            onClick={() => this.goForward()}
                            title='Go Forward'
                        >
                            <i className='codicon codicon-arrow-right'></i>
                        </button>
                        <button 
                            className='theia-button secondary'
                            onClick={() => this.refresh()}
                            title='Refresh'
                        >
                            <i className='codicon codicon-refresh'></i>
                        </button>
                        <button 
                            className='theia-button secondary'
                            onClick={() => this.home()}
                            title='Go Home'
                        >
                            <i className='codicon codicon-home'></i>
                        </button>
                    </div>
                    <div className='url-input-container'>
                        <input
                            ref={this.inputRef}
                            type='text'
                            className='theia-input'
                            defaultValue={this.url}
                            onKeyDown={(e) => this.handleKeyDown(e)}
                            placeholder='Enter URL...'
                        />
                        <button 
                            className='theia-button'
                            onClick={() => this.navigateToUrl()}
                            title='Go'
                        >
                            Go
                        </button>
                    </div>
                    <div className='toolbar-right'>
                        <button 
                            className='theia-button secondary'
                            onClick={() => this.openInBrowser()}
                            title='Open in External Browser'
                        >
                            <i className='codicon codicon-link-external'></i>
                        </button>
                    </div>
                </div>
                <div className='iframe-container'>
                    <iframe
                        id='bottom-norm-iframe'
                        src={this.url}
                        title='Bottom Panel'
                        sandbox='allow-same-origin allow-scripts allow-popups allow-forms'
                        allowFullScreen
                        style={{
                            width: '100%',
                            height: 'calc(100% - 40px)',
                            border: 'none',
                            backgroundColor: 'white'
                        }}
                    />
                </div>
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
    
    private handleKeyDown(e: React.KeyboardEvent): void {
        if (e.key === 'Enter') {
            this.navigateToUrl();
        }
    }
    
    private navigateToUrl(): void {
        const input = this.inputRef.current;
        if (input) {
            let url = input.value.trim();
            if (!url.startsWith('http://') && !url.startsWith('https://')) {
                url = 'https://' + url;
            }
            this.setUrl(url);
            input.value = url;
        }
    }
    
    private refresh(): void {
        this.update();
    }
    
    private goBack(): void {
        const iframe = document.getElementById('bottom-norm-iframe') as HTMLIFrameElement;
        if (iframe && iframe.contentWindow) {
            try {
                iframe.contentWindow.history.back();
            } catch (e) {
                console.warn('Cannot go back:', e);
            }
        }
    }
    
    private goForward(): void {
        const iframe = document.getElementById('bottom-norm-iframe') as HTMLIFrameElement;
        if (iframe && iframe.contentWindow) {
            try {
                iframe.contentWindow.history.forward();
            } catch (e) {
                console.warn('Cannot go forward:', e);
            }
        }
    }
    
    private home(): void {
        this.setUrl(BottomNormConstants.DEFAULT_URL);
        if (this.inputRef.current) {
            this.inputRef.current.value = BottomNormConstants.DEFAULT_URL;
        }
    }
    
    private openInBrowser(): void {
        window.open(this.url, '_blank');
    }
}