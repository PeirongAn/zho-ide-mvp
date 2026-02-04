# Sprint 3: 能力节点

> 时长：1 周 | 状态：✅ 已完成  
> 前置依赖：Sprint 1

## 🎯 Sprint 目标

开发外部能力节点：CLI 执行器、设备模拟器、C# 节点。

---

## 📋 任务清单

| # | 任务 | 优先级 | 工作量 | 状态 |
|---|------|--------|--------|------|
| 3.1 | zho-cli: dotnet 执行器 | P0 | 1d | ✅ |
| 3.2 | zho-cli: 输出解析 | P0 | 0.5d | ✅ |
| 3.3 | device-simulator: 框架 | P0 | 0.5d | ✅ |
| 3.4 | device-simulator: 无人机模拟 | P0 | 1d | ✅ |
| 3.5 | csharp-node: REST 接收 | P0 | 1d | ✅ |
| 3.6 | 节点联调测试 | P0 | 1d | ✅ |

---

## 📝 任务详情

### 3.1 zho-cli: dotnet 执行器

**目标**: 实现 dotnet CLI 命令执行能力

**目录结构**:
```
packages/zho-cli/
├── src/
│   ├── dotnet.ts
│   ├── executor.ts
│   ├── parser.ts
│   └── index.ts
└── package.json
```

**关键代码**: `executor.ts`
```typescript
import { spawn, ChildProcess } from "child_process";
import { EventEmitter } from "events";

export interface ExecuteResult {
    exitCode: number;
    stdout: string;
    stderr: string;
    duration: number;
}

export class CommandExecutor extends EventEmitter {
    private process: ChildProcess | null = null;

    async execute(
        command: string, 
        args: string[], 
        cwd: string
    ): Promise<ExecuteResult> {
        const startTime = Date.now();
        let stdout = "";
        let stderr = "";

        return new Promise((resolve, reject) => {
            this.process = spawn(command, args, { cwd, shell: true });

            this.process.stdout?.on("data", (data) => {
                const text = data.toString();
                stdout += text;
                this.emit("stdout", text);
            });

            this.process.stderr?.on("data", (data) => {
                const text = data.toString();
                stderr += text;
                this.emit("stderr", text);
            });

            this.process.on("close", (code) => {
                resolve({
                    exitCode: code ?? 1,
                    stdout,
                    stderr,
                    duration: Date.now() - startTime
                });
            });

            this.process.on("error", reject);
        });
    }

    kill() {
        this.process?.kill();
    }
}
```

**验收标准**:
- [ ] 可执行任意 shell 命令
- [ ] 实时输出 stdout/stderr
- [ ] 支持取消执行

---

### 3.2 zho-cli: 输出解析

**目标**: 解析 dotnet build 输出，提取错误和警告

**关键代码**: `parser.ts`
```typescript
export interface BuildResult {
    success: boolean;
    errors: BuildMessage[];
    warnings: BuildMessage[];
}

export interface BuildMessage {
    file: string;
    line: number;
    column: number;
    code: string;
    message: string;
}

// MSBuild 输出格式: path(line,col): error CS1234: message
const msbuildPattern = /^(.+)\((\d+),(\d+)\): (error|warning) (\w+): (.+)$/;

export function parseDotnetOutput(output: string): BuildResult {
    const lines = output.split("\n");
    const errors: BuildMessage[] = [];
    const warnings: BuildMessage[] = [];

    for (const line of lines) {
        const match = line.match(msbuildPattern);
        if (match) {
            const msg: BuildMessage = {
                file: match[1],
                line: parseInt(match[2]),
                column: parseInt(match[3]),
                code: match[5],
                message: match[6]
            };
            if (match[4] === "error") {
                errors.push(msg);
            } else {
                warnings.push(msg);
            }
        }
    }

    return {
        success: errors.length === 0,
        errors,
        warnings
    };
}
```

**dotnet 命令封装**: `dotnet.ts`
```typescript
import { CommandExecutor } from "./executor";
import { parseDotnetOutput, BuildResult } from "./parser";

export class DotnetCLI {
    private executor = new CommandExecutor();

    async build(projectPath: string): Promise<BuildResult> {
        const result = await this.executor.execute(
            "dotnet",
            ["build", projectPath],
            projectPath
        );
        return parseDotnetOutput(result.stdout + result.stderr);
    }

    async run(projectPath: string): Promise<void> {
        await this.executor.execute(
            "dotnet",
            ["run", "--project", projectPath],
            projectPath
        );
    }

    async test(projectPath: string): Promise<void> {
        await this.executor.execute(
            "dotnet",
            ["test", projectPath],
            projectPath
        );
    }
}
```

**验收标准**:
- [ ] 正确解析编译错误
- [ ] 正确解析编译警告
- [ ] 返回结构化结果

---

### 3.3 device-simulator: 框架

**目标**: 创建设备模拟器基础框架

**目录结构**:
```
external-nodes/device-simulator/
├── src/
│   ├── base-device.ts
│   ├── uav-simulator.ts
│   └── index.ts
└── package.json
```

**基础设备类**: `base-device.ts`
```typescript
import { Session, Config } from "@eclipse-zenoh/zenoh-ts";
import protobuf from "protobufjs";

export abstract class BaseDevice {
    protected session: Session | null = null;
    protected deviceId: string;
    protected deviceType: string;

    constructor(deviceId: string, deviceType: string) {
        this.deviceId = deviceId;
        this.deviceType = deviceType;
    }

    async connect(zenohUrl: string = "ws://localhost:10000") {
        const config = new Config(zenohUrl.replace("ws://", "ws/"));
        this.session = await Session.open(config);
        await this.register();
        this.startHeartbeat();
    }

    protected async register() {
        const topic = `zho/node/${this.deviceId}/register`;
        const payload = {
            nodeId: this.deviceId,
            nodeType: this.deviceType,
            capabilities: this.getCapabilities()
        };
        await this.session?.put(topic, JSON.stringify(payload));
    }

    protected startHeartbeat() {
        setInterval(async () => {
            const topic = `zho/node/${this.deviceId}/heartbeat`;
            await this.session?.put(topic, String(Date.now()));
        }, 3000);
    }

    abstract getCapabilities(): string[];
    abstract simulate(): void;
}
```

**验收标准**:
- [ ] 设备可连接 Zenoh
- [ ] 自动注册和心跳
- [ ] 可扩展的设备基类

---

### 3.4 device-simulator: 无人机模拟

**目标**: 模拟无人机遥测数据

**关键代码**: `uav-simulator.ts`
```typescript
import { BaseDevice } from "./base-device";

interface UAVState {
    x: number;
    y: number;
    z: number;
    yaw: number;
    battery: number;
    state: "idle" | "flying" | "landing";
}

export class UAVSimulator extends BaseDevice {
    private state: UAVState = {
        x: 0, y: 0, z: 0,
        yaw: 0,
        battery: 1.0,
        state: "idle"
    };
    
    private targetX = 0;
    private targetY = 0;
    private speed = 1.0; // m/s

    constructor(deviceId: string) {
        super(deviceId, "uav");
    }

    getCapabilities(): string[] {
        return ["fly", "land", "move_to", "return_home"];
    }

    simulate() {
        // 每 100ms 更新状态
        setInterval(() => {
            this.updatePosition();
            this.publishState();
        }, 100);

        // 监听指令
        this.subscribeCommands();
    }

    private updatePosition() {
        if (this.state.state !== "flying") return;

        // 简单的线性移动
        const dx = this.targetX - this.state.x;
        const dy = this.targetY - this.state.y;
        const dist = Math.sqrt(dx * dx + dy * dy);

        if (dist > 0.1) {
            const step = Math.min(this.speed * 0.1, dist);
            this.state.x += (dx / dist) * step;
            this.state.y += (dy / dist) * step;
            this.state.yaw = Math.atan2(dy, dx);
        }

        // 电量消耗
        this.state.battery -= 0.0001;
    }

    private async publishState() {
        const topic = `zho/device/${this.deviceId}/state`;
        const payload = {
            deviceId: this.deviceId,
            pose: {
                x: this.state.x,
                y: this.state.y,
                z: this.state.z,
                yaw: this.state.yaw
            },
            battery: this.state.battery,
            state: this.state.state,
            timestamp: Date.now()
        };
        await this.session?.put(topic, JSON.stringify(payload));
    }

    private subscribeCommands() {
        const topic = `zho/device/${this.deviceId}/cmd`;
        this.session?.declareSubscriber(topic, {
            callback: (sample) => {
                const cmd = JSON.parse(sample.payload.toString());
                this.handleCommand(cmd);
            }
        });
    }

    private handleCommand(cmd: { command: string; params?: any }) {
        switch (cmd.command) {
            case "takeoff":
                this.state.z = 10;
                this.state.state = "flying";
                break;
            case "land":
                this.state.z = 0;
                this.state.state = "idle";
                break;
            case "move_to":
                this.targetX = cmd.params.x;
                this.targetY = cmd.params.y;
                break;
            case "return_home":
                this.targetX = 0;
                this.targetY = 0;
                break;
        }
    }
}
```

**启动脚本**: `index.ts`
```typescript
import { UAVSimulator } from "./uav-simulator";

async function main() {
    const uav = new UAVSimulator("uav-001");
    await uav.connect();
    uav.simulate();
    console.log("UAV Simulator started: uav-001");
}

main();
```

**验收标准**:
- [ ] 模拟无人机位置变化
- [ ] 响应移动指令
- [ ] 电量逐渐下降
- [ ] 遥测数据发布到 Zenoh

---

### 3.5 csharp-node: REST 接收

**目标**: 实现 C# 节点通过 REST 接收指令

**目录结构**:
```
external-nodes/csharp-node/
├── Program.cs
├── ZhoClient.cs
└── CsharpNode.csproj
```

**关键代码**: `ZhoClient.cs`
```csharp
using System.Net.Http;
using System.Text;
using System.Text.Json;

public class ZhoClient : IDisposable
{
    private readonly HttpClient _httpClient;
    private readonly string _nodeId;
    private readonly string _restUrl;
    private CancellationTokenSource? _cts;

    public ZhoClient(string nodeId, string restUrl = "http://localhost:8080")
    {
        _nodeId = nodeId;
        _restUrl = restUrl;
        _httpClient = new HttpClient();
        _httpClient.Timeout = Timeout.InfiniteTimeSpan;
    }

    public async Task RegisterAsync()
    {
        var payload = new {
            nodeId = _nodeId,
            nodeType = "csharp",
            capabilities = new[] { "compile", "analyze" }
        };
        var content = new StringContent(
            JsonSerializer.Serialize(payload),
            Encoding.UTF8,
            "application/json"
        );
        await _httpClient.PutAsync(
            $"{_restUrl}/zho/node/{_nodeId}/register",
            content
        );
    }

    public async Task SubscribeAsync(
        string topic, 
        Action<string> onMessage,
        CancellationToken ct = default)
    {
        using var request = new HttpRequestMessage(HttpMethod.Get, $"{_restUrl}/{topic}");
        request.Headers.Add("Accept", "text/event-stream");

        using var response = await _httpClient.SendAsync(
            request, 
            HttpCompletionOption.ResponseHeadersRead, 
            ct
        );
        
        await using var stream = await response.Content.ReadAsStreamAsync(ct);
        using var reader = new StreamReader(stream);

        while (!ct.IsCancellationRequested)
        {
            var line = await reader.ReadLineAsync(ct);
            if (line?.StartsWith("data:") == true)
            {
                onMessage(line[5..].Trim());
            }
        }
    }

    public void Dispose()
    {
        _cts?.Cancel();
        _httpClient.Dispose();
    }
}
```

**主程序**: `Program.cs`
```csharp
using System.Text.Json;

Console.WriteLine("🚀 ZHO C# 节点启动...");

var nodeId = "csharp-analyzer";
var client = new ZhoClient(nodeId);

await client.RegisterAsync();
Console.WriteLine($"✅ 节点已注册: {nodeId}");

var cts = new CancellationTokenSource();
Console.CancelKeyPress += (_, e) => {
    e.Cancel = true;
    cts.Cancel();
};

Console.WriteLine("📡 等待指令...");
await client.SubscribeAsync(
    $"zho/node/{nodeId}/cmd",
    (message) => {
        Console.WriteLine($"收到指令: {message}");
        // 处理指令...
    },
    cts.Token
);
```

**验收标准**:
- [ ] C# 节点成功注册
- [ ] 通过 SSE 接收指令
- [ ] 指令执行反馈

---

### 3.6 节点联调测试

**目标**: 验证所有节点协同工作

**测试场景**:

1. **启动中枢**
   ```bash
   # 启动 zenohd
   zenohd --config zenoh-config.json5
   
   # 启动 Theia
   yarn start:electron
   ```

2. **启动外部节点**
   ```bash
   # CLI 节点
   cd packages/zho-cli && yarn start
   
   # 设备模拟器
   cd external-nodes/device-simulator && yarn start
   
   # C# 节点
   cd external-nodes/csharp-node && dotnet run
   ```

3. **验证节点发现**
   - Theia 节点面板显示 3 个节点
   - 状态均为在线

4. **发送测试指令**
   - 向 CLI 节点发送 build 指令
   - 向无人机发送 takeoff 指令
   - 向 C# 节点发送 analyze 指令

5. **验证日志聚合**
   - 所有节点日志汇聚到日志面板

**验收标准**:
- [ ] 所有节点正确注册
- [ ] 心跳正常更新
- [ ] 指令正确送达
- [ ] 日志正确聚合

---

## 🎁 Sprint 交付物

- [ ] dotnet CLI 节点（可执行编译）
- [ ] 模拟无人机节点（发送遥测数据）
- [ ] C# 节点（接收指令）
- [ ] 节点联调验证通过

---

## 📊 技术验证点

本 Sprint 需要验证：

- [ ] 外部节点接入流程是否顺畅？
- [ ] Zenoh 跨语言通信是否正常？
- [ ] 设备抽象接口是否合理？

---

## 🔗 依赖关系

```
Sprint 1 (zho-core)
    │
    ▼
Sprint 3 (能力节点) ──► Sprint 5 (AI + 联调)
                   ──► Sprint 4 (UE5 集成)
```

---

*更新时间: 2026-01-30*
