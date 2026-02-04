/**
 * UE5 Connector - Unreal Engine 5 连接器
 */

import { injectable } from '@theia/core/shared/inversify';
import { BaseConnector } from './base-connector';
import {
    ConnectorType,
    Capability,
    Task,
    TaskResult,
    HealthCheckResult,
    ConnectorConfig
} from './types';

/**
 * UE5 Remote Control API 响应类型
 */
interface RemoteControlResponse {
    RequestId?: number;
    ResponseCode?: number;
    ResponseBody?: any;
}

/**
 * Unreal Engine 5 连接器
 * 通过 Remote Control API 和 Pixel Streaming 进行集成
 */
@injectable()
export class UE5Connector extends BaseConnector {
    
    readonly id = 'ue5-main';
    readonly type: ConnectorType = 'ue5';
    readonly name = 'Unreal Engine 5';
    readonly description = 'UE5 3D 场景控制和可视化';
    
    readonly capabilities: Capability[] = [
        {
            id: 'scene-control',
            name: '场景控制',
            taskTypes: ['scene.load', 'scene.weather', 'scene.time', 'scene.focus'],
            priority: 10,
            description: '控制 3D 场景状态'
        },
        {
            id: 'object-control',
            name: '对象控制',
            taskTypes: ['object.spawn', 'object.destroy', 'object.move', 'object.property'],
            priority: 9,
            description: '控制场景中的对象'
        },
        {
            id: 'render-control',
            name: '渲染控制',
            taskTypes: ['render.screenshot', 'render.quality', 'render.camera'],
            priority: 8,
            description: '控制渲染设置'
        }
    ];

    // Remote Control API 配置
    private remoteControlHost = 'localhost';
    private remoteControlPort = 30010;
    
    // Pixel Streaming 配置
    private pixelStreamingHost = 'localhost';
    private pixelStreamingPort = 8080;

    constructor(config?: Partial<ConnectorConfig>) {
        super(config);
    }

    /**
     * 配置 Remote Control API 地址
     */
    setRemoteControlEndpoint(host: string, port: number): void {
        this.remoteControlHost = host;
        this.remoteControlPort = port;
    }

    /**
     * 配置 Pixel Streaming 地址
     */
    setPixelStreamingEndpoint(host: string, port: number): void {
        this.pixelStreamingHost = host;
        this.pixelStreamingPort = port;
    }

    /**
     * 获取 Remote Control API URL
     */
    getRemoteControlUrl(): string {
        return `http://${this.remoteControlHost}:${this.remoteControlPort}`;
    }

    /**
     * 获取 Pixel Streaming URL
     */
    getPixelStreamingUrl(): string {
        return `http://${this.pixelStreamingHost}:${this.pixelStreamingPort}`;
    }

    // ===== 连接管理 =====
    
    protected async doConnect(): Promise<void> {
        // 尝试连接 Remote Control API
        const result = await this.doHealthCheck();
        if (!result.healthy) {
            throw new Error('Failed to connect to UE5 Remote Control API');
        }
        console.log(`[${this.name}] Connected to Remote Control API`);
    }

    protected async doDisconnect(): Promise<void> {
        // UE5 连接是无状态的，无需特殊断开操作
        console.log(`[${this.name}] Disconnected`);
    }

    protected async doHealthCheck(): Promise<HealthCheckResult> {
        try {
            const response = await fetch(`${this.getRemoteControlUrl()}/remote/info`, {
                method: 'GET',
                headers: { 'Content-Type': 'application/json' }
            });
            
            if (response.ok) {
                const data = await response.json();
                return {
                    healthy: true,
                    latencyMs: 0,
                    message: 'UE5 Remote Control API available',
                    details: data
                };
            } else {
                return {
                    healthy: false,
                    latencyMs: 0,
                    message: `HTTP ${response.status}: ${response.statusText}`
                };
            }
        } catch (error) {
            return {
                healthy: false,
                latencyMs: 0,
                message: error instanceof Error ? error.message : String(error)
            };
        }
    }

    // ===== 任务执行 =====
    
    protected async doExecute(task: Task): Promise<Omit<TaskResult, 'taskId' | 'startedAt' | 'completedAt' | 'durationMs'>> {
        switch (task.type) {
            case 'scene.weather':
                return this.executeSetWeather(task);
            case 'scene.time':
                return this.executeSetTime(task);
            case 'scene.focus':
                return this.executeFocusObject(task);
            case 'scene.load':
                return this.executeLoadScene(task);
            case 'object.spawn':
                return this.executeSpawnObject(task);
            case 'object.move':
                return this.executeMoveObject(task);
            case 'object.property':
                return this.executeSetProperty(task);
            case 'render.screenshot':
                return this.executeTakeScreenshot(task);
            default:
                return {
                    status: 'failed',
                    success: false,
                    error: `Unknown task type: ${task.type}`
                };
        }
    }

    protected async doCancel(taskId: string): Promise<void> {
        // UE5 API 调用是同步的，无法取消
        console.warn(`[${this.name}] Task cancellation not supported for UE5 API calls`);
    }

    // ===== Remote Control API 调用 =====
    
    /**
     * 调用 Remote Control API Preset 函数
     */
    private async callPresetFunction(presetName: string, functionName: string, params?: any): Promise<RemoteControlResponse> {
        const url = `${this.getRemoteControlUrl()}/remote/preset/${presetName}/function/${functionName}`;
        
        const response = await fetch(url, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: params ? JSON.stringify({ Parameters: params }) : undefined
        });
        
        if (!response.ok) {
            throw new Error(`Remote Control API error: ${response.status} ${response.statusText}`);
        }
        
        return response.json();
    }

    /**
     * 设置对象属性
     */
    private async setObjectProperty(objectPath: string, propertyName: string, value: any): Promise<RemoteControlResponse> {
        const url = `${this.getRemoteControlUrl()}/remote/object/property`;
        
        const response = await fetch(url, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                objectPath,
                propertyName,
                propertyValue: { [propertyName]: value }
            })
        });
        
        if (!response.ok) {
            throw new Error(`Remote Control API error: ${response.status} ${response.statusText}`);
        }
        
        return response.json();
    }

    /**
     * 调用对象方法
     * @internal 保留供未来使用
     */
    protected async callObjectFunction(objectPath: string, functionName: string, params?: any): Promise<RemoteControlResponse> {
        const url = `${this.getRemoteControlUrl()}/remote/object/call`;
        
        const response = await fetch(url, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                objectPath,
                functionName,
                parameters: params || {}
            })
        });
        
        if (!response.ok) {
            throw new Error(`Remote Control API error: ${response.status} ${response.statusText}`);
        }
        
        return response.json();
    }

    // ===== 具体任务实现 =====
    
    private async executeSetWeather(task: Task): Promise<Omit<TaskResult, 'taskId' | 'startedAt' | 'completedAt' | 'durationMs'>> {
        const weather = task.params.weather || 'sunny';
        
        try {
            // 调用 UE5 中的天气控制蓝图函数
            await this.callPresetFunction('ZhoPreset', 'SetWeather', { Weather: weather });
            
            return {
                status: 'completed',
                success: true,
                data: { weather }
            };
        } catch (error) {
            return {
                status: 'failed',
                success: false,
                error: String(error)
            };
        }
    }

    private async executeSetTime(task: Task): Promise<Omit<TaskResult, 'taskId' | 'startedAt' | 'completedAt' | 'durationMs'>> {
        const timeOfDay = task.params.time || 'noon';
        
        try {
            await this.callPresetFunction('ZhoPreset', 'SetTimeOfDay', { Time: timeOfDay });
            
            return {
                status: 'completed',
                success: true,
                data: { time: timeOfDay }
            };
        } catch (error) {
            return {
                status: 'failed',
                success: false,
                error: String(error)
            };
        }
    }

    private async executeFocusObject(task: Task): Promise<Omit<TaskResult, 'taskId' | 'startedAt' | 'completedAt' | 'durationMs'>> {
        const targetId = task.params.targetId;
        
        if (!targetId) {
            return {
                status: 'failed',
                success: false,
                error: 'targetId is required'
            };
        }
        
        try {
            await this.callPresetFunction('ZhoPreset', 'FocusOnObject', { ObjectId: targetId });
            
            return {
                status: 'completed',
                success: true,
                data: { targetId }
            };
        } catch (error) {
            return {
                status: 'failed',
                success: false,
                error: String(error)
            };
        }
    }

    private async executeLoadScene(task: Task): Promise<Omit<TaskResult, 'taskId' | 'startedAt' | 'completedAt' | 'durationMs'>> {
        const scenePath = task.params.scenePath;
        
        if (!scenePath) {
            return {
                status: 'failed',
                success: false,
                error: 'scenePath is required'
            };
        }
        
        try {
            await this.callPresetFunction('ZhoPreset', 'LoadScene', { ScenePath: scenePath });
            
            return {
                status: 'completed',
                success: true,
                data: { scenePath }
            };
        } catch (error) {
            return {
                status: 'failed',
                success: false,
                error: String(error)
            };
        }
    }

    private async executeSpawnObject(task: Task): Promise<Omit<TaskResult, 'taskId' | 'startedAt' | 'completedAt' | 'durationMs'>> {
        const { objectClass, location, rotation, scale } = task.params;
        
        if (!objectClass) {
            return {
                status: 'failed',
                success: false,
                error: 'objectClass is required'
            };
        }
        
        try {
            const result = await this.callPresetFunction('ZhoPreset', 'SpawnActor', {
                ActorClass: objectClass,
                Location: location || { X: 0, Y: 0, Z: 0 },
                Rotation: rotation || { Pitch: 0, Yaw: 0, Roll: 0 },
                Scale: scale || { X: 1, Y: 1, Z: 1 }
            });
            
            return {
                status: 'completed',
                success: true,
                data: { result }
            };
        } catch (error) {
            return {
                status: 'failed',
                success: false,
                error: String(error)
            };
        }
    }

    private async executeMoveObject(task: Task): Promise<Omit<TaskResult, 'taskId' | 'startedAt' | 'completedAt' | 'durationMs'>> {
        const { objectPath, location } = task.params;
        
        if (!objectPath || !location) {
            return {
                status: 'failed',
                success: false,
                error: 'objectPath and location are required'
            };
        }
        
        try {
            await this.setObjectProperty(objectPath, 'RelativeLocation', location);
            
            return {
                status: 'completed',
                success: true,
                data: { objectPath, location }
            };
        } catch (error) {
            return {
                status: 'failed',
                success: false,
                error: String(error)
            };
        }
    }

    private async executeSetProperty(task: Task): Promise<Omit<TaskResult, 'taskId' | 'startedAt' | 'completedAt' | 'durationMs'>> {
        const { objectPath, propertyName, value } = task.params;
        
        if (!objectPath || !propertyName) {
            return {
                status: 'failed',
                success: false,
                error: 'objectPath and propertyName are required'
            };
        }
        
        try {
            await this.setObjectProperty(objectPath, propertyName, value);
            
            return {
                status: 'completed',
                success: true,
                data: { objectPath, propertyName, value }
            };
        } catch (error) {
            return {
                status: 'failed',
                success: false,
                error: String(error)
            };
        }
    }

    private async executeTakeScreenshot(task: Task): Promise<Omit<TaskResult, 'taskId' | 'startedAt' | 'completedAt' | 'durationMs'>> {
        const filename = task.params.filename || `screenshot_${Date.now()}.png`;
        
        try {
            await this.callPresetFunction('ZhoPreset', 'TakeScreenshot', { Filename: filename });
            
            return {
                status: 'completed',
                success: true,
                data: { filename }
            };
        } catch (error) {
            return {
                status: 'failed',
                success: false,
                error: String(error)
            };
        }
    }
}
