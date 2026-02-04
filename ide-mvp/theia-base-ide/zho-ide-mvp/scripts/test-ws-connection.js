/**
 * 测试 WebSocket 连接
 * 检查 IDE 后端的 WebSocket 服务是否正常
 */

const WebSocket = require('ws');

const WS_URL = 'ws://localhost:8081';

console.log('======================================');
console.log('  WebSocket 连接测试');
console.log('======================================');
console.log(`目标地址: ${WS_URL}`);
console.log('');

const ws = new WebSocket(WS_URL);

ws.on('open', () => {
    console.log('✅ 连接成功!');
    
    // 请求节点列表
    console.log('发送 get_nodes 请求...');
    ws.send(JSON.stringify({ type: 'get_nodes' }));
});

ws.on('message', (data) => {
    try {
        const message = JSON.parse(data.toString());
        console.log('收到消息:', JSON.stringify(message, null, 2));
    } catch (e) {
        console.log('收到原始数据:', data.toString());
    }
});

ws.on('error', (error) => {
    console.error('❌ 连接错误:', error.message);
    console.log('');
    console.log('可能的原因:');
    console.log('1. IDE 后端未启动');
    console.log('2. WebSocket 服务端口 8081 未开放');
    console.log('3. 防火墙阻止连接');
    process.exit(1);
});

ws.on('close', () => {
    console.log('连接已关闭');
});

// 10秒后自动退出
setTimeout(() => {
    console.log('\n测试完成，退出...');
    ws.close();
    process.exit(0);
}, 10000);
