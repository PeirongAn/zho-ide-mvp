// WebSocket 客户端测试脚本
// 用于验证 zho-core WebSocket 服务

const WebSocket = require('ws');

const WS_URL = 'ws://localhost:8081';

console.log('='.repeat(50));
console.log('Zho IDE WebSocket Client Test');
console.log('='.repeat(50));
console.log(`Connecting to ${WS_URL}...`);

const ws = new WebSocket(WS_URL);

ws.on('open', () => {
    console.log('[OK] Connected to Zho IDE WebSocket server');
    
    // 发送 ping 消息
    console.log('[->] Sending ping...');
    ws.send(JSON.stringify({ type: 'ping' }));
    
    // 请求节点列表
    setTimeout(() => {
        console.log('[->] Requesting node list...');
        ws.send(JSON.stringify({ type: 'get_nodes' }));
    }, 1000);
    
    // 5秒后断开
    setTimeout(() => {
        console.log('[!] Closing connection...');
        ws.close();
    }, 5000);
});

ws.on('message', (data) => {
    try {
        const msg = JSON.parse(data.toString());
        console.log('[<-] Received:', JSON.stringify(msg, null, 2));
    } catch (e) {
        console.log('[<-] Raw data:', data.toString());
    }
});

ws.on('error', (error) => {
    console.error('[ERROR]', error.message);
    console.log('');
    console.log('Hint: Make sure Theia IDE is running with:');
    console.log('  yarn electron start');
});

ws.on('close', () => {
    console.log('[OK] Connection closed');
    console.log('='.repeat(50));
    console.log('Test complete!');
});
