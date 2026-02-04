/**
 * 无人机模拟器
 * 模拟无人机的飞行和遥测
 */

import { BaseDevice } from './base-device.js';

export interface UAVState {
    x: number;
    y: number;
    z: number;
    yaw: number;
    pitch: number;
    roll: number;
    battery: number;
    state: 'idle' | 'takeoff' | 'flying' | 'landing' | 'emergency';
    speed: number;
}

export interface UAVTarget {
    x: number;
    y: number;
    z: number;
}

export class UAVSimulator extends BaseDevice {
    private state: UAVState = {
        x: 0,
        y: 0,
        z: 0,
        yaw: 0,
        pitch: 0,
        roll: 0,
        battery: 1.0,
        state: 'idle',
        speed: 0
    };

    private target: UAVTarget = { x: 0, y: 0, z: 0 };
    private maxSpeed: number = 5.0; // m/s
    private homePosition: UAVTarget = { x: 0, y: 0, z: 0 };

    constructor(deviceId: string) {
        super(deviceId, 'uav');
    }

    getCapabilities(): string[] {
        return ['takeoff', 'land', 'move_to', 'return_home', 'hover', 'emergency_stop'];
    }

    handleCommand(cmd: { command: string; params?: any }): void {
        console.log(`[${this.deviceId}] Handling command: ${cmd.command}`);
        
        switch (cmd.command) {
            case 'takeoff':
                this.takeoff(cmd.params?.altitude || 10);
                break;
            case 'land':
                this.land();
                break;
            case 'move_to':
                if (cmd.params) {
                    this.moveTo(cmd.params.x, cmd.params.y, cmd.params.z);
                }
                break;
            case 'return_home':
                this.returnHome();
                break;
            case 'hover':
                this.hover();
                break;
            case 'emergency_stop':
                this.emergencyStop();
                break;
            default:
                console.warn(`[${this.deviceId}] Unknown command: ${cmd.command}`);
        }
    }

    simulate(): void {
        console.log(`[${this.deviceId}] Starting UAV simulation`);
        
        // 每 100ms 更新状态
        this.simulationInterval = setInterval(() => {
            this.updatePhysics();
            this.publishState();
        }, 100);

        this.emit('simulation:started');
    }

    private takeoff(altitude: number): void {
        if (this.state.state === 'idle') {
            console.log(`[${this.deviceId}] Taking off to ${altitude}m`);
            this.state.state = 'takeoff';
            this.target.z = altitude;
            this.sendLog('info', `Taking off to ${altitude}m`);
        }
    }

    private land(): void {
        if (this.state.state === 'flying' || this.state.state === 'takeoff') {
            console.log(`[${this.deviceId}] Landing`);
            this.state.state = 'landing';
            this.target.z = 0;
            this.sendLog('info', 'Landing initiated');
        }
    }

    private moveTo(x: number, y: number, z?: number): void {
        if (this.state.state === 'flying') {
            console.log(`[${this.deviceId}] Moving to (${x}, ${y}, ${z ?? this.state.z})`);
            this.target.x = x;
            this.target.y = y;
            if (z !== undefined) {
                this.target.z = z;
            }
            this.sendLog('info', `Moving to (${x}, ${y}, ${z ?? this.state.z})`);
        }
    }

    private returnHome(): void {
        if (this.state.state === 'flying') {
            console.log(`[${this.deviceId}] Returning home`);
            this.target.x = this.homePosition.x;
            this.target.y = this.homePosition.y;
            this.target.z = this.homePosition.z || 10;
            this.sendLog('info', 'Returning to home position');
        }
    }

    private hover(): void {
        if (this.state.state === 'flying') {
            console.log(`[${this.deviceId}] Hovering at current position`);
            this.target.x = this.state.x;
            this.target.y = this.state.y;
            this.target.z = this.state.z;
        }
    }

    private emergencyStop(): void {
        console.log(`[${this.deviceId}] EMERGENCY STOP!`);
        this.state.state = 'emergency';
        this.state.speed = 0;
        this.sendLog('error', 'Emergency stop activated!');
    }

    private updatePhysics(): void {
        const dt = 0.1; // 100ms
        
        // 电量消耗
        if (this.state.state !== 'idle') {
            this.state.battery -= 0.00005;
            if (this.state.battery < 0) this.state.battery = 0;
            
            // 低电量警告
            if (this.state.battery < 0.2 && this.state.battery > 0.195) {
                this.sendLog('warn', `Low battery: ${(this.state.battery * 100).toFixed(1)}%`);
            }
        }

        // 状态机
        switch (this.state.state) {
            case 'takeoff':
                // 上升到目标高度
                if (this.state.z < this.target.z) {
                    this.state.z += 2 * dt; // 2 m/s 上升速度
                    this.state.speed = 2;
                } else {
                    this.state.z = this.target.z;
                    this.state.state = 'flying';
                    this.sendLog('info', 'Takeoff complete, now flying');
                }
                break;

            case 'flying':
                this.moveTowardsTarget(dt);
                break;

            case 'landing':
                // 下降
                if (this.state.z > 0.1) {
                    this.state.z -= 1.5 * dt; // 1.5 m/s 下降速度
                    this.state.speed = 1.5;
                } else {
                    this.state.z = 0;
                    this.state.state = 'idle';
                    this.state.speed = 0;
                    this.sendLog('info', 'Landing complete');
                }
                break;

            case 'emergency':
                // 紧急状态下快速下降
                if (this.state.z > 0) {
                    this.state.z -= 3 * dt;
                    if (this.state.z < 0) this.state.z = 0;
                }
                break;
        }
    }

    private moveTowardsTarget(dt: number): void {
        const dx = this.target.x - this.state.x;
        const dy = this.target.y - this.state.y;
        const dz = this.target.z - this.state.z;
        const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);

        if (dist > 0.1) {
            const speed = Math.min(this.maxSpeed, dist / dt);
            const factor = (speed * dt) / dist;
            
            this.state.x += dx * factor;
            this.state.y += dy * factor;
            this.state.z += dz * factor;
            this.state.speed = speed;
            
            // 更新朝向
            this.state.yaw = Math.atan2(dy, dx) * (180 / Math.PI);
        } else {
            this.state.speed = 0;
        }
    }

    private async publishState(): Promise<void> {
        const topic = `zho/device/${this.deviceId}/state`;
        const payload = JSON.stringify({
            deviceId: this.deviceId,
            deviceType: 'uav',
            pose: {
                x: Math.round(this.state.x * 100) / 100,
                y: Math.round(this.state.y * 100) / 100,
                z: Math.round(this.state.z * 100) / 100,
                yaw: Math.round(this.state.yaw * 10) / 10,
                pitch: this.state.pitch,
                roll: this.state.roll
            },
            battery: Math.round(this.state.battery * 1000) / 1000,
            state: this.state.state,
            speed: Math.round(this.state.speed * 100) / 100,
            timestamp: Date.now()
        });

        await this.publish(topic, payload);
    }

    getState(): UAVState {
        return { ...this.state };
    }
}
