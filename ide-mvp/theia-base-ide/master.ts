import { Session, Config, KeyExpr } from "@eclipse-zenoh/zenoh-ts";
import { spawn, exec, ChildProcess } from 'child_process';
import protobuf from 'protobufjs';

// ========== 节点状态管理 ==========
interface NodeStatus {
    online: boolean;
    lastHeartbeat: number;
    process: ChildProcess | null;
}

const riderNode: NodeStatus = {
    online: false,
    lastHeartbeat: 0,
    process: null
};

const HEARTBEAT_TIMEOUT = 10000; // 10秒心跳超时

async function startManagedZHO() {
    console.log("🛠️ ZHO 深度管控模式启动...");

    // ========== 1. 进程级管控：使用 spawn 获取进程句柄 ==========
    const riderPath = "E:\\Program Files\\JetBrains\\JetBrains Rider 2025.3.1\\bin\\rider64.exe";
    
    // TODO: 修改为你的 C# 项目路径
    const riderProjectPath = "E:\\riderprojects\\ConsoleApp1";  // <-- 修改这里！
    
    console.log("正在启动 Rider 进程...");
    console.log(`项目路径: ${riderProjectPath}`);
    
    try {
        // 使用 exec + start 命令启动 Rider
        const startCmd = `start "" "${riderPath}" "${riderProjectPath}"`;
        
        exec(startCmd, (error) => {
            if (error) {
                console.error(`❌ Rider 启动失败: ${error.message}`);
            }
        });

        console.log(`✅ Rider 启动命令已发送`);
        
        // 注意：使用 start 命令无法获取 Rider 的真实进程句柄
        // Rider 的在线状态将通过心跳机制来判断
        console.log(`💡 Rider 进程监控将通过心跳机制实现`);

    } catch (err) {
        console.log(`💡 提示：Rider 启动失败，但通信验证继续`);
    }

    // ========== 2. Zenoh 通信层 ==========
    console.log("正在连接 Zenoh...");
    const session = await Session.open(new Config("ws/localhost:10000"));
    console.log("✅ Zenoh-TS 已通过 WebSocket 连接");

    // 加载 Protobuf 定义
    const root = await protobuf.load("schema.proto");
    const UINotify = root.lookupType("zho.UINotify");

    // ========== 3. 订阅 Rider 反馈 (心跳/状态) ==========
    const feedbackKey = KeyExpr.autocanonize("zho/rider/feedback");
    await session.declareSubscriber(feedbackKey, {
        handler: (sample) => {
            try {
                // 解码 Protobuf 消息 - 从 ZBytes 获取 Uint8Array
                const zbytes = sample.payload();
                const payload = zbytes.toBytes();
                const feedback = UINotify.decode(payload);
                const msg = (feedback as unknown as { msg: string }).msg;
                const level = (feedback as unknown as { level: number }).level;
                
                // 更新心跳时间
                riderNode.lastHeartbeat = Date.now();
                riderNode.online = true;
                
                console.log(`\n📥 收到 Rider 节点反馈: "${msg}" [Level: ${level}]`);
            } catch (err) {
                console.error("解码反馈消息失败:", err);
            }
        }
    });

    // ========== 4. 心跳超时监控 ==========
    setInterval(() => {
        if (riderNode.online) {
            const elapsed = Date.now() - riderNode.lastHeartbeat;
            if (elapsed > HEARTBEAT_TIMEOUT) {
                console.error(`\n🔴 警告：Rider 节点超过 ${HEARTBEAT_TIMEOUT / 1000} 秒未响应，判定为离线！`);
                riderNode.online = false;
            }
        }
    }, 5000);

    // ========== 5. 向 UE 发送调度指令 ==========
    const uiKey = KeyExpr.autocanonize("zho/ue/ui");
    const pub = await session.declarePublisher(uiKey);

    setInterval(async () => {
        const status = riderNode.online ? "Rider_Online" : "Rider_Offline";
        const payload = { msg: `ZHO Status: ${status}`, level: riderNode.online ? 1 : 2 };
        const buffer = UINotify.encode(UINotify.create(payload)).finish();
        
        await pub.put(buffer);
        console.log(`📤 发送状态: ${status} (${buffer.length} 字节)`);
    }, 3000);

    // ========== 6. 优雅退出（Windows 兼容） ==========
    // Windows 上使用 readline 捕获 Ctrl+C
    if (process.platform === "win32") {
        const readline = await import("readline");
        const rl = readline.createInterface({
            input: process.stdin,
            output: process.stdout
        });
        
        rl.on("close", () => {
            console.log("\n🛑 收到退出信号，正在清理...");
            process.exit(0);
        });
        
        rl.on("SIGINT", () => {
            console.log("\n🛑 收到退出信号，正在清理...");
            process.exit(0);
        });
    } else {
        process.on('SIGINT', () => {
            console.log("\n🛑 收到退出信号，正在清理...");
            process.exit(0);
        });

        process.on('SIGTERM', () => {
            process.exit(0);
        });
    }

    console.log("\n📡 ZHO 调度中枢已就绪");
    console.log("   - 监听 Rider 反馈: zho/rider/feedback");
    console.log("   - 发送 UE 状态: zho/ue/ui");
    console.log("   - 心跳超时: 10 秒");
    console.log("\n按 Ctrl+C 退出...\n");
}

startManagedZHO().catch(console.error);
