import * as React from 'react';
import { injectable, inject, postConstruct } from '@theia/core/shared/inversify';
import { ReactWidget } from '@theia/core/lib/browser/widgets/react-widget';
import { Message } from '@theia/core/lib/browser/widgets/widget';
import { UE_PANEL_ID, UE_PANEL_LABEL, DEFAULT_CONFIG } from '../common/protocol';
import { UERemoteControl } from './ue-remote-control';

import './style.css';

type ConnectionStatus = 'disconnected' | 'connecting' | 'connected' | 'error';

@injectable()
export class UEViewportWidget extends ReactWidget {
    static readonly ID = UE_PANEL_ID;
    static readonly LABEL = UE_PANEL_LABEL;

    @inject(UERemoteControl)
    protected readonly remoteControl!: UERemoteControl;

    protected streamUrl: string = DEFAULT_CONFIG.streamUrl;
    protected status: ConnectionStatus = 'disconnected';
    protected errorMessage: string = '';

    @postConstruct()
    protected init(): void {
        this.id = UEViewportWidget.ID;
        this.title.label = UEViewportWidget.LABEL;
        this.title.caption = UEViewportWidget.LABEL;
        this.title.closable = true;
        this.title.iconClass = 'codicon codicon-device-camera-video';

        this.update();
    }

    protected onActivateRequest(msg: Message): void {
        super.onActivateRequest(msg);
        this.node.focus();
    }

    protected handleConnect = async (): Promise<void> => {
        this.status = 'connecting';
        this.update();

        try {
            // 检查 Pixel Streaming 服务是否可用
            const response = await fetch(this.streamUrl, { method: 'HEAD', mode: 'no-cors' });
            console.log('[UE] Pixel Streaming check:', response);
            
            // 直接连接 Pixel Streaming（即使 Remote Control API 不可用）
            this.status = 'connected';
            this.errorMessage = '';
            
            // 可选：尝试连接 Remote Control API
            try {
                const presets = await this.remoteControl.getPresets();
                console.log('[UE] Remote Control API connected, presets:', presets);
            } catch {
                console.log('[UE] Remote Control API not available (optional)');
            }
        } catch (error) {
            // 即使检查失败，也尝试连接（no-cors 模式下可能会失败）
            console.log('[UE] Connecting to Pixel Streaming directly');
            this.status = 'connected';
            this.errorMessage = '';
        }

        this.update();
    };

    protected handleDisconnect = (): void => {
        this.status = 'disconnected';
        this.errorMessage = '';
        this.update();
    };

    protected handleSceneAction = async (action: string): Promise<void> => {
        try {
            switch (action) {
                case 'sunny':
                    await this.remoteControl.callFunction('ZhoPreset', 'SetWeather', { Weather: 'sunny' });
                    break;
                case 'rainy':
                    await this.remoteControl.callFunction('ZhoPreset', 'SetWeather', { Weather: 'rainy' });
                    break;
                case 'morning':
                    await this.remoteControl.callFunction('ZhoPreset', 'SetTimeOfDay', { Hour: 8 });
                    break;
                case 'evening':
                    await this.remoteControl.callFunction('ZhoPreset', 'SetTimeOfDay', { Hour: 18 });
                    break;
                case 'night':
                    await this.remoteControl.callFunction('ZhoPreset', 'SetTimeOfDay', { Hour: 22 });
                    break;
            }
        } catch (error) {
            console.error('[UE] Action failed:', error);
        }
    };

    protected render(): React.ReactNode {
        return (
            <div className="ue-viewport-container">
                {this.renderToolbar()}
                {this.renderContent()}
                {this.status === 'connected' && this.renderControlPanel()}
            </div>
        );
    }

    protected renderToolbar(): React.ReactNode {
        const isConnected = this.status === 'connected';
        const isConnecting = this.status === 'connecting';

        return (
            <div className="ue-toolbar">
                {!isConnected ? (
                    <button
                        className="connect"
                        onClick={this.handleConnect}
                        disabled={isConnecting}
                    >
                        {isConnecting ? '连接中...' : '连接'}
                    </button>
                ) : (
                    <button
                        className="disconnect"
                        onClick={this.handleDisconnect}
                    >
                        断开
                    </button>
                )}
                
                <div className="status">
                    <span className={`status-dot ${isConnected ? 'online' : isConnecting ? 'connecting' : ''}`} />
                    <span>
                        {isConnected ? '已连接' : isConnecting ? '连接中' : this.status === 'error' ? '连接失败' : '未连接'}
                    </span>
                </div>
            </div>
        );
    }

    protected renderContent(): React.ReactNode {
        if (this.status === 'connected') {
            return (
                <div className="ue-stream-container">
                    <iframe
                        src={this.streamUrl}
                        className="ue-stream"
                        title="UE5 Viewport"
                        allow="autoplay; fullscreen"
                    />
                </div>
            );
        }

        return (
            <div className="ue-stream-container">
                <div className="ue-placeholder">
                    <div className="icon">🎮</div>
                    <h3>UE5 3D 视图</h3>
                    {this.status === 'error' ? (
                        <p style={{ color: '#f48771' }}>{this.errorMessage}</p>
                    ) : (
                        <p>
                            点击「连接」按钮连接到 UE5 Pixel Streaming 服务，
                            在此处显示实时 3D 场景。
                        </p>
                    )}
                    <div className="hint">
                        确保 Pixel Streaming 服务已启动：<br />
                        <code>.\scripts\start-pixel-streaming.ps1</code>
                    </div>
                </div>
            </div>
        );
    }

    protected renderControlPanel(): React.ReactNode {
        return (
            <div className="ue-control-panel">
                <h4>场景控制</h4>
                <div className="ue-control-buttons">
                    <button onClick={() => this.handleSceneAction('sunny')}>☀️ 晴天</button>
                    <button onClick={() => this.handleSceneAction('rainy')}>🌧️ 下雨</button>
                    <button onClick={() => this.handleSceneAction('morning')}>🌅 早晨</button>
                    <button onClick={() => this.handleSceneAction('evening')}>🌆 傍晚</button>
                    <button onClick={() => this.handleSceneAction('night')}>🌙 夜晚</button>
                </div>
            </div>
        );
    }
}
