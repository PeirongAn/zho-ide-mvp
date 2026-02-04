/**
 * UE Remote Control API 客户端
 */

import { injectable } from '@theia/core/shared/inversify';
import { DEFAULT_CONFIG, Vector3, Rotator } from '../common/protocol';

export interface RemotePreset {
    name: string;
    path: string;
}

export interface RemoteFunction {
    name: string;
    description?: string;
}

@injectable()
export class UERemoteControl {
    protected baseUrl: string = DEFAULT_CONFIG.remoteControlUrl;
    protected timeout: number = 5000;

    /**
     * 设置 Remote Control API 地址
     */
    setBaseUrl(url: string): void {
        this.baseUrl = url;
    }

    /**
     * 获取所有 Preset
     */
    async getPresets(): Promise<string[]> {
        const response = await this.fetch('/remote/presets');
        const data = await response.json();
        return data.Presets || [];
    }

    /**
     * 获取 Preset 详情
     */
    async getPreset(name: string): Promise<RemotePreset> {
        const response = await this.fetch(`/remote/preset/${name}`);
        return response.json();
    }

    /**
     * 调用 Preset 中的函数
     */
    async callFunction(preset: string, functionName: string, params?: object): Promise<unknown> {
        const response = await this.fetch(`/remote/preset/${preset}/function/${functionName}`, {
            method: 'PUT',
            body: JSON.stringify({ Parameters: params || {} })
        });
        return response.json();
    }

    /**
     * 设置 Actor 属性
     */
    async setActorProperty(actorPath: string, property: string, value: unknown): Promise<void> {
        await this.fetch('/remote/object/property', {
            method: 'PUT',
            body: JSON.stringify({
                ObjectPath: actorPath,
                PropertyName: property,
                PropertyValue: value
            })
        });
    }

    /**
     * 获取 Actor 属性
     */
    async getActorProperty(actorPath: string, property: string): Promise<unknown> {
        const response = await this.fetch('/remote/object/property', {
            method: 'PUT',
            body: JSON.stringify({
                ObjectPath: actorPath,
                PropertyName: property,
                Access: 'READ_ACCESS'
            })
        });
        return response.json();
    }

    /**
     * 调用 Actor 方法
     */
    async callActorMethod(actorPath: string, method: string, params?: object): Promise<unknown> {
        const response = await this.fetch('/remote/object/call', {
            method: 'PUT',
            body: JSON.stringify({
                ObjectPath: actorPath,
                FunctionName: method,
                Parameters: params || {}
            })
        });
        return response.json();
    }

    /**
     * 检查连接状态
     */
    async checkConnection(): Promise<boolean> {
        try {
            await this.getPresets();
            return true;
        } catch {
            return false;
        }
    }

    /**
     * 封装的 fetch 方法
     */
    protected async fetch(path: string, options: RequestInit = {}): Promise<Response> {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), this.timeout);

        try {
            const response = await fetch(`${this.baseUrl}${path}`, {
                ...options,
                headers: {
                    'Content-Type': 'application/json',
                    ...options.headers
                },
                signal: controller.signal
            });

            if (!response.ok) {
                throw new Error(`HTTP ${response.status}: ${response.statusText}`);
            }

            return response;
        } finally {
            clearTimeout(timeoutId);
        }
    }
}

/**
 * UE 场景控制器
 * 提供更高级的场景控制接口
 */
@injectable()
export class UESceneController {
    protected remoteControl: UERemoteControl;

    constructor() {
        this.remoteControl = new UERemoteControl();
    }

    /**
     * 设置 Remote Control 实例
     */
    setRemoteControl(rc: UERemoteControl): void {
        this.remoteControl = rc;
    }

    /**
     * 创建 Actor
     */
    async spawnActor(className: string, location: Vector3, rotation?: Rotator): Promise<string> {
        const result = await this.remoteControl.callFunction('ZhoPreset', 'SpawnActor', {
            ClassName: className,
            Location: { X: location.x, Y: location.y, Z: location.z },
            Rotation: rotation ? { Pitch: rotation.pitch, Yaw: rotation.yaw, Roll: rotation.roll } : { Pitch: 0, Yaw: 0, Roll: 0 }
        });
        return result as string;
    }

    /**
     * 移动 Actor
     */
    async moveActor(actorId: string, location: Vector3): Promise<void> {
        await this.remoteControl.callFunction('ZhoPreset', 'MoveActor', {
            ActorId: actorId,
            Location: { X: location.x, Y: location.y, Z: location.z }
        });
    }

    /**
     * 旋转 Actor
     */
    async rotateActor(actorId: string, rotation: Rotator): Promise<void> {
        await this.remoteControl.callFunction('ZhoPreset', 'RotateActor', {
            ActorId: actorId,
            Rotation: { Pitch: rotation.pitch, Yaw: rotation.yaw, Roll: rotation.roll }
        });
    }

    /**
     * 删除 Actor
     */
    async destroyActor(actorId: string): Promise<void> {
        await this.remoteControl.callFunction('ZhoPreset', 'DestroyActor', {
            ActorId: actorId
        });
    }

    /**
     * 聚焦到 Actor
     */
    async focusActor(actorId: string): Promise<void> {
        await this.remoteControl.callFunction('ZhoPreset', 'FocusActor', {
            ActorId: actorId
        });
    }

    /**
     * 设置天气
     */
    async setWeather(weather: 'sunny' | 'cloudy' | 'rainy' | 'snowy'): Promise<void> {
        await this.remoteControl.callFunction('ZhoPreset', 'SetWeather', {
            Weather: weather
        });
    }

    /**
     * 设置时间
     */
    async setTimeOfDay(hour: number): Promise<void> {
        await this.remoteControl.callFunction('ZhoPreset', 'SetTimeOfDay', {
            Hour: Math.max(0, Math.min(23, hour))
        });
    }

    /**
     * 获取所有设备 Actor
     */
    async getDeviceActors(): Promise<string[]> {
        const result = await this.remoteControl.callFunction('ZhoPreset', 'GetDeviceActors', {});
        return result as string[];
    }
}
