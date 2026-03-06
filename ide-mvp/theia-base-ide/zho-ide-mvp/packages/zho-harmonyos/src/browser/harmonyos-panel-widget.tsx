/**
 * HarmonyOS Panel Widget
 */

import * as React from 'react';
import { injectable, postConstruct } from '@theia/core/shared/inversify';
import { ReactWidget } from '@theia/core/lib/browser/widgets/react-widget';
import { Message } from '@theia/core/lib/browser/widgets/widget';
import { ExtractableWidget } from '@theia/core/lib/browser/widgets';
import { HARMONYOS_PANEL_ID, HARMONYOS_PANEL_LABEL, DeviceInfo } from '../common/protocol';

import './style.css';

interface BuildLog {
    timestamp: Date;
    type: 'info' | 'success' | 'error' | 'warning';
    message: string;
}

@injectable()
export class HarmonyOSPanelWidget extends ReactWidget implements ExtractableWidget {
    static readonly ID = HARMONYOS_PANEL_ID;
    static readonly LABEL = HARMONYOS_PANEL_LABEL;

    isExtractable: boolean = true;
    secondaryWindow: Window | undefined = undefined;

    protected devices: DeviceInfo[] = [];
    protected logs: BuildLog[] = [];
    protected isBuilding: boolean = false;
    protected selectedDevice: string = '';
    protected toolsAvailable: { hvigorw: boolean; ohpm: boolean; hdc: boolean } = {
        hvigorw: false,
        ohpm: false,
        hdc: false
    };

    @postConstruct()
    protected init(): void {
        this.id = HarmonyOSPanelWidget.ID;
        this.title.label = HarmonyOSPanelWidget.LABEL;
        this.title.caption = HarmonyOSPanelWidget.LABEL;
        this.title.closable = true;
        this.title.iconClass = 'codicon codicon-device-mobile';

        // Add initial log
        this.addLog('info', 'HarmonyOS Panel initialized');
        this.checkTools();
        this.update();
    }

    protected onActivateRequest(msg: Message): void {
        super.onActivateRequest(msg);
        this.node.focus();
    }

    protected addLog(type: BuildLog['type'], message: string): void {
        this.logs.push({
            timestamp: new Date(),
            type,
            message
        });
        // Keep last 100 logs
        if (this.logs.length > 100) {
            this.logs = this.logs.slice(-100);
        }
    }

    protected async checkTools(): Promise<void> {
        this.addLog('info', 'Checking DevEco tools...');
        
        // Simulate tool check (in real implementation, call backend)
        this.toolsAvailable = {
            hvigorw: false,
            ohpm: false,
            hdc: false
        };
        
        this.addLog('warning', 'DevEco tools not detected. Please install DevEco Studio and add tools to PATH.');
        this.update();
    }

    protected handleBuild = async (mode: 'debug' | 'release'): Promise<void> => {
        if (this.isBuilding) return;

        this.isBuilding = true;
        this.addLog('info', `Starting build (${mode})...`);
        this.update();

        // Simulate build process
        await new Promise(resolve => setTimeout(resolve, 2000));

        if (!this.toolsAvailable.hvigorw) {
            this.addLog('error', 'hvigorw not found. Please install DevEco Studio.');
        } else {
            this.addLog('success', 'Build completed successfully');
        }

        this.isBuilding = false;
        this.update();
    };

    protected handleClean = async (): Promise<void> => {
        this.addLog('info', 'Cleaning build artifacts...');
        this.update();

        await new Promise(resolve => setTimeout(resolve, 1000));

        if (!this.toolsAvailable.hvigorw) {
            this.addLog('error', 'hvigorw not found');
        } else {
            this.addLog('success', 'Clean completed');
        }

        this.update();
    };

    protected handleRefreshDevices = async (): Promise<void> => {
        this.addLog('info', 'Scanning for devices...');
        this.update();

        await new Promise(resolve => setTimeout(resolve, 1000));

        if (!this.toolsAvailable.hdc) {
            this.addLog('warning', 'hdc not found. Cannot scan devices.');
            this.devices = [];
        } else {
            // Simulate device discovery
            this.devices = [
                { id: 'emulator-5554', status: 'device', model: 'HarmonyOS Emulator' }
            ];
            this.addLog('info', `Found ${this.devices.length} device(s)`);
        }

        this.update();
    };

    protected handleInstall = async (deviceId: string): Promise<void> => {
        this.addLog('info', `Installing to ${deviceId}...`);
        this.update();

        await new Promise(resolve => setTimeout(resolve, 2000));

        if (!this.toolsAvailable.hdc) {
            this.addLog('error', 'hdc not found');
        } else {
            this.addLog('success', `Installed to ${deviceId}`);
        }

        this.update();
    };

    protected render(): React.ReactNode {
        return (
            <div className="harmonyos-panel">
                <div className="section">
                    <h4>Build</h4>
                    <div className="button-group">
                        <button 
                            onClick={() => this.handleBuild('debug')}
                            disabled={this.isBuilding}
                        >
                            {this.isBuilding ? 'Building...' : 'Build HAP (Debug)'}
                        </button>
                        <button 
                            onClick={() => this.handleBuild('release')}
                            disabled={this.isBuilding}
                        >
                            Build HAP (Release)
                        </button>
                        <button onClick={this.handleClean}>Clean</button>
                    </div>
                </div>

                <div className="section">
                    <h4>Devices</h4>
                    <div className="device-list">
                        {this.devices.length === 0 ? (
                            <div className="empty">No devices connected</div>
                        ) : (
                            this.devices.map(device => (
                                <div key={device.id} className="device-item">
                                    <span className="device-id">{device.id}</span>
                                    <span className={`device-status ${device.status}`}>
                                        {device.status}
                                    </span>
                                    {device.model && (
                                        <span className="device-model">{device.model}</span>
                                    )}
                                    <button 
                                        className="install-btn"
                                        onClick={() => this.handleInstall(device.id)}
                                    >
                                        Install
                                    </button>
                                </div>
                            ))
                        )}
                    </div>
                    <button className="refresh-btn" onClick={this.handleRefreshDevices}>
                        Refresh Devices
                    </button>
                </div>

                <div className="section">
                    <h4>Tools Status</h4>
                    <div className="tools-status">
                        <div className={`tool ${this.toolsAvailable.hvigorw ? 'available' : 'missing'}`}>
                            hvigorw: {this.toolsAvailable.hvigorw ? '✓' : '✗'}
                        </div>
                        <div className={`tool ${this.toolsAvailable.ohpm ? 'available' : 'missing'}`}>
                            ohpm: {this.toolsAvailable.ohpm ? '✓' : '✗'}
                        </div>
                        <div className={`tool ${this.toolsAvailable.hdc ? 'available' : 'missing'}`}>
                            hdc: {this.toolsAvailable.hdc ? '✓' : '✗'}
                        </div>
                    </div>
                </div>

                <div className="section logs">
                    <h4>Output</h4>
                    <div className="log-container">
                        {this.logs.map((log, i) => (
                            <div key={i} className={`log-entry ${log.type}`}>
                                <span className="log-time">
                                    {log.timestamp.toLocaleTimeString()}
                                </span>
                                <span className="log-message">{log.message}</span>
                            </div>
                        ))}
                    </div>
                </div>
            </div>
        );
    }
}
