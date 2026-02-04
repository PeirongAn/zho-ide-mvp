// 节点注册服务测试脚本
// 独立测试 NodeRegistry 功能

console.log('='.repeat(50));
console.log('Node Registry Test');
console.log('='.repeat(50));

// 模拟 NodeRegistry 逻辑
class NodeRegistry {
    constructor(heartbeatTimeout = 10000) {
        this.nodes = new Map();
        this.heartbeatTimeout = heartbeatTimeout;
    }

    register(node) {
        const now = Date.now();
        const nodeInfo = {
            ...node,
            online: true,
            lastHeartbeat: now
        };
        this.nodes.set(node.nodeId, nodeInfo);
        console.log(`[+] Node registered: ${node.nodeId} (${node.nodeType})`);
        return nodeInfo;
    }

    updateHeartbeat(nodeId) {
        const node = this.nodes.get(nodeId);
        if (node) {
            node.lastHeartbeat = Date.now();
            node.online = true;
            console.log(`[♥] Heartbeat: ${nodeId}`);
            return true;
        }
        return false;
    }

    checkTimeouts() {
        const now = Date.now();
        for (const [nodeId, node] of this.nodes) {
            if (node.online && (now - node.lastHeartbeat > this.heartbeatTimeout)) {
                node.online = false;
                console.log(`[!] Node offline (timeout): ${nodeId}`);
            }
        }
    }

    getAllNodes() {
        return Array.from(this.nodes.values());
    }

    getOnlineCount() {
        return Array.from(this.nodes.values()).filter(n => n.online).length;
    }
}

// 测试
const registry = new NodeRegistry(3000); // 3秒超时用于测试

console.log('\n--- Test 1: Register nodes ---');
registry.register({ nodeId: 'ue5-node-1', nodeType: 'UE5', capabilities: ['render'] });
registry.register({ nodeId: 'python-node-1', nodeType: 'Python', capabilities: ['compute'] });
registry.register({ nodeId: 'ros-node-1', nodeType: 'ROS', capabilities: ['navigation'] });

console.log('\n--- Test 2: Query nodes ---');
console.log('All nodes:', registry.getAllNodes().map(n => n.nodeId));
console.log('Online count:', registry.getOnlineCount());

console.log('\n--- Test 3: Heartbeat update ---');
registry.updateHeartbeat('ue5-node-1');

console.log('\n--- Test 4: Simulate timeout (waiting 4 seconds) ---');
setTimeout(() => {
    registry.checkTimeouts();
    
    console.log('\n--- Test 5: After timeout ---');
    console.log('Online count:', registry.getOnlineCount());
    registry.getAllNodes().forEach(n => {
        console.log(`  ${n.nodeId}: ${n.online ? 'online' : 'offline'}`);
    });
    
    console.log('\n' + '='.repeat(50));
    console.log('Test complete!');
}, 4000);
