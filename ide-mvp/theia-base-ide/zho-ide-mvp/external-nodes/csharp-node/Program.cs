using System.Text.Json;

Console.WriteLine("========================================");
Console.WriteLine("   Zho C# Node");
Console.WriteLine("========================================");

var nodeId = args.Length > 0 ? args[0] : "csharp-analyzer";
var wsUrl = args.Length > 1 ? args[1] : "ws://localhost:8081";

Console.WriteLine($"Node ID: {nodeId}");
Console.WriteLine($"WebSocket URL: {wsUrl}");
Console.WriteLine();

using var client = new ZhoClient(nodeId, wsUrl);
using var cts = new CancellationTokenSource();

Console.CancelKeyPress += (_, e) =>
{
    e.Cancel = true;
    Console.WriteLine("\nShutting down...");
    cts.Cancel();
};

// 处理收到的消息
client.OnMessage += async (message) =>
{
    try
    {
        var doc = JsonDocument.Parse(message);
        var root = doc.RootElement;
        
        if (root.TryGetProperty("type", out var typeElement))
        {
            var type = typeElement.GetString();
            Console.WriteLine($"[{nodeId}] Received: {type}");

            // 处理命令
            if (type == "command" && root.TryGetProperty("data", out var data))
            {
                await HandleCommandAsync(client, data);
            }
        }
    }
    catch (Exception ex)
    {
        Console.WriteLine($"[{nodeId}] Error processing message: {ex.Message}");
    }
};

client.OnConnected += () =>
{
    Console.WriteLine($"[{nodeId}] Ready to receive commands");
};

client.OnDisconnected += () =>
{
    Console.WriteLine($"[{nodeId}] Disconnected from server");
};

try
{
    await client.ConnectAsync(cts.Token);
    
    Console.WriteLine();
    Console.WriteLine("C# Node is running!");
    Console.WriteLine("Press Ctrl+C to stop");
    Console.WriteLine();

    // 发送测试日志
    await client.SendLogAsync("info", "C# Node started successfully");

    // 保持运行
    await Task.Delay(Timeout.Infinite, cts.Token);
}
catch (OperationCanceledException)
{
    Console.WriteLine("Shutdown complete.");
}
catch (Exception ex)
{
    Console.WriteLine($"Error: {ex.Message}");
    return 1;
}

return 0;

/// <summary>
/// 处理命令
/// </summary>
async Task HandleCommandAsync(ZhoClient client, JsonElement data)
{
    if (!data.TryGetProperty("command", out var cmdElement))
        return;

    var command = cmdElement.GetString();
    Console.WriteLine($"[{nodeId}] Executing command: {command}");

    switch (command)
    {
        case "analyze":
            await HandleAnalyzeAsync(client, data);
            break;
        
        case "compile":
            await HandleCompileAsync(client, data);
            break;
        
        case "status":
            await HandleStatusAsync(client);
            break;
        
        default:
            await client.SendLogAsync("warn", $"Unknown command: {command}");
            break;
    }
}

async Task HandleAnalyzeAsync(ZhoClient client, JsonElement data)
{
    await client.SendLogAsync("info", "Starting code analysis...");
    
    // 模拟分析过程
    await Task.Delay(1000);
    
    var result = new
    {
        type = "command_result",
        data = new
        {
            command = "analyze",
            success = true,
            result = new
            {
                issues = 0,
                warnings = 2,
                suggestions = 5
            }
        }
    };
    
    await client.SendAsync(result);
    await client.SendLogAsync("info", "Analysis complete: 0 issues, 2 warnings, 5 suggestions");
}

async Task HandleCompileAsync(ZhoClient client, JsonElement data)
{
    await client.SendLogAsync("info", "Starting compilation...");
    
    // 模拟编译过程
    await Task.Delay(2000);
    
    var result = new
    {
        type = "command_result",
        data = new
        {
            command = "compile",
            success = true,
            result = new
            {
                outputPath = "bin/Debug/net8.0/output.dll",
                duration = 1850
            }
        }
    };
    
    await client.SendAsync(result);
    await client.SendLogAsync("info", "Compilation successful");
}

async Task HandleStatusAsync(ZhoClient client)
{
    var status = new
    {
        type = "command_result",
        data = new
        {
            command = "status",
            success = true,
            result = new
            {
                nodeId,
                status = "running",
                uptime = Environment.TickCount64 / 1000,
                memory = GC.GetTotalMemory(false) / 1024 / 1024
            }
        }
    };
    
    await client.SendAsync(status);
}
