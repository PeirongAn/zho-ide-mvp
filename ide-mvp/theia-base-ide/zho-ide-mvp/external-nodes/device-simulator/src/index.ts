/**
 * 设备模拟器入口
 */

import { UAVSimulator } from './uav-simulator.js';

async function main() {
    const deviceId = process.argv[2] || 'uav-001';
    const zenohUrl = process.argv[3] || 'ws://localhost:10000';

    console.log('========================================');
    console.log('   Zho Device Simulator - UAV');
    console.log('========================================');
    console.log(`Device ID: ${deviceId}`);
    console.log(`Zenoh URL: ${zenohUrl}`);
    console.log('');

    const uav = new UAVSimulator(deviceId);

    // 处理退出信号
    process.on('SIGINT', async () => {
        console.log('\nShutting down...');
        await uav.disconnect();
        process.exit(0);
    });

    process.on('SIGTERM', async () => {
        await uav.disconnect();
        process.exit(0);
    });

    try {
        // 连接到 Zenoh
        await uav.connect(zenohUrl);
        
        // 开始模拟
        uav.simulate();

        console.log('');
        console.log('UAV Simulator is running!');
        console.log('Press Ctrl+C to stop');
        console.log('');

        // 演示：5秒后自动起飞
        setTimeout(() => {
            console.log('[Demo] Auto takeoff in 5 seconds...');
            uav.handleCommand({ command: 'takeoff', params: { altitude: 10 } });
        }, 5000);

        // 演示：15秒后移动到新位置
        setTimeout(() => {
            console.log('[Demo] Moving to (50, 30, 15)...');
            uav.handleCommand({ command: 'move_to', params: { x: 50, y: 30, z: 15 } });
        }, 15000);

    } catch (error) {
        console.error('Failed to start simulator:', error);
        process.exit(1);
    }
}

main();

export { UAVSimulator } from './uav-simulator.js';
export { BaseDevice } from './base-device.js';
