/**
 * HDC Device Debug Service
 */

import { injectable, inject } from '@theia/core/shared/inversify';
import { ChildProcess } from 'child_process';
import { HarmonyOSCLI } from './harmonyos-cli';
import { CLIResult, DeviceInfo } from '../common/protocol';

@injectable()
export class HdcService {
    @inject(HarmonyOSCLI)
    protected cli!: HarmonyOSCLI;

    /**
     * List connected devices
     */
    async listDevices(): Promise<DeviceInfo[]> {
        const result = await this.cli.execute('hdc', ['list', 'targets']);
        
        if (!result.success && !result.stdout) {
            return [];
        }
        
        return this.parseDeviceList(result.stdout);
    }

    /**
     * Install HAP to device
     */
    async install(hapPath: string, deviceId?: string): Promise<CLIResult> {
        const args = this.withDevice(deviceId, ['install', hapPath]);
        return this.cli.execute('hdc', args);
    }

    /**
     * Uninstall app from device
     */
    async uninstall(bundleName: string, deviceId?: string): Promise<CLIResult> {
        const args = this.withDevice(deviceId, ['uninstall', bundleName]);
        return this.cli.execute('hdc', args);
    }

    /**
     * Start app on device
     */
    async startApp(bundleName: string, abilityName: string, deviceId?: string): Promise<CLIResult> {
        const args = this.withDevice(deviceId, [
            'shell', 'aa', 'start',
            '-a', abilityName,
            '-b', bundleName
        ]);
        return this.cli.execute('hdc', args);
    }

    /**
     * Stop app on device
     */
    async stopApp(bundleName: string, deviceId?: string): Promise<CLIResult> {
        const args = this.withDevice(deviceId, [
            'shell', 'aa', 'force-stop', bundleName
        ]);
        return this.cli.execute('hdc', args);
    }

    /**
     * Push file to device
     */
    async pushFile(localPath: string, remotePath: string, deviceId?: string): Promise<CLIResult> {
        const args = this.withDevice(deviceId, ['file', 'send', localPath, remotePath]);
        return this.cli.execute('hdc', args);
    }

    /**
     * Pull file from device
     */
    async pullFile(remotePath: string, localPath: string, deviceId?: string): Promise<CLIResult> {
        const args = this.withDevice(deviceId, ['file', 'recv', remotePath, localPath]);
        return this.cli.execute('hdc', args);
    }

    /**
     * Execute shell command on device
     */
    async shell(command: string, deviceId?: string): Promise<CLIResult> {
        const args = this.withDevice(deviceId, ['shell', command]);
        return this.cli.execute('hdc', args);
    }

    /**
     * Get device logcat stream
     */
    logcat(deviceId?: string, filter?: string): ChildProcess {
        const args = this.withDevice(deviceId, ['hilog']);
        if (filter) {
            args.push('-T', filter);
        }
        return this.cli.executeStream('hdc', args);
    }

    /**
     * Reboot device
     */
    async reboot(deviceId?: string): Promise<CLIResult> {
        const args = this.withDevice(deviceId, ['shell', 'reboot']);
        return this.cli.execute('hdc', args);
    }

    /**
     * Get device info
     */
    async getDeviceInfo(deviceId: string): Promise<DeviceInfo> {
        const result = await this.cli.execute('hdc', ['-t', deviceId, 'shell', 'getprop']);
        
        let model = 'Unknown';
        let version = 'Unknown';
        
        if (result.success) {
            const modelMatch = result.stdout.match(/\[ro\.product\.model\]:\s*\[(.*?)\]/);
            if (modelMatch) {
                model = modelMatch[1];
            }
            
            const versionMatch = result.stdout.match(/\[hw_sc\.build\.platform\.version\]:\s*\[(.*?)\]/);
            if (versionMatch) {
                version = versionMatch[1];
            }
        }
        
        return {
            id: deviceId,
            status: 'device',
            model,
            version
        };
    }

    /**
     * Check if hdc is available
     */
    async isAvailable(): Promise<boolean> {
        return this.cli.isToolAvailable('hdc');
    }

    protected withDevice(deviceId: string | undefined, args: string[]): string[] {
        if (deviceId) {
            return ['-t', deviceId, ...args];
        }
        return args;
    }

    protected parseDeviceList(output: string): DeviceInfo[] {
        const devices: DeviceInfo[] = [];
        const lines = output.split('\n');
        
        for (const line of lines) {
            const trimmed = line.trim();
            if (!trimmed || trimmed === '[Empty]') {
                continue;
            }
            
            // Format: device_id [status]
            const parts = trimmed.split(/\s+/);
            if (parts.length >= 1) {
                const id = parts[0];
                let status: DeviceInfo['status'] = 'device';
                
                if (parts.length > 1) {
                    const statusStr = parts[1].toLowerCase();
                    if (statusStr.includes('offline')) {
                        status = 'offline';
                    } else if (statusStr.includes('unauthorized')) {
                        status = 'unauthorized';
                    }
                }
                
                devices.push({ id, status });
            }
        }
        
        return devices;
    }
}
