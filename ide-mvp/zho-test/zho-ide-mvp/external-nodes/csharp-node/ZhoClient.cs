using System.Net.Http;
using System.Net.WebSockets;
using System.Text;
using System.Text.Json;

/// <summary>
/// Zho 客户端 - 通过 WebSocket 连接到 IDE
/// </summary>
public class ZhoClient : IDisposable
{
    private readonly string _nodeId;
    private readonly string _wsUrl;
    private ClientWebSocket? _webSocket;
    private CancellationTokenSource? _cts;
    private bool _isConnected;

    public event Action<string>? OnMessage;
    public event Action? OnConnected;
    public event Action? OnDisconnected;

    public ZhoClient(string nodeId, string wsUrl = "ws://localhost:8081")
    {
        _nodeId = nodeId;
        _wsUrl = wsUrl;
    }

    public bool IsConnected => _isConnected;

    /// <summary>
    /// 连接到 Zho IDE WebSocket 服务
    /// </summary>
    public async Task ConnectAsync(CancellationToken ct = default)
    {
        _webSocket = new ClientWebSocket();
        _cts = CancellationTokenSource.CreateLinkedTokenSource(ct);

        try
        {
            Console.WriteLine($"[{_nodeId}] Connecting to {_wsUrl}...");
            await _webSocket.ConnectAsync(new Uri(_wsUrl), _cts.Token);
            _isConnected = true;
            Console.WriteLine($"[{_nodeId}] Connected to Zho IDE");
            OnConnected?.Invoke();

            // 注册节点
            await RegisterAsync();

            // 开始接收消息
            _ = ReceiveLoopAsync(_cts.Token);

            // 开始心跳
            _ = HeartbeatLoopAsync(_cts.Token);
        }
        catch (Exception ex)
        {
            Console.WriteLine($"[{_nodeId}] Connection failed: {ex.Message}");
            _isConnected = false;
            throw;
        }
    }

    /// <summary>
    /// 注册节点
    /// </summary>
    private async Task RegisterAsync()
    {
        var message = new
        {
            type = "register",
            data = new
            {
                nodeId = _nodeId,
                nodeType = "csharp",
                capabilities = new[] { "compile", "analyze", "execute" }
            },
            timestamp = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()
        };

        await SendAsync(message);
        Console.WriteLine($"[{_nodeId}] Registered as csharp node");
    }

    /// <summary>
    /// 发送消息
    /// </summary>
    public async Task SendAsync(object message)
    {
        if (_webSocket?.State != WebSocketState.Open) return;

        var json = JsonSerializer.Serialize(message);
        var bytes = Encoding.UTF8.GetBytes(json);
        await _webSocket.SendAsync(bytes, WebSocketMessageType.Text, true, _cts?.Token ?? default);
    }

    /// <summary>
    /// 发送日志
    /// </summary>
    public async Task SendLogAsync(string level, string message)
    {
        var logMessage = new
        {
            type = "log",
            data = new
            {
                nodeId = _nodeId,
                level,
                message,
                timestamp = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()
            }
        };
        await SendAsync(logMessage);
    }

    /// <summary>
    /// 接收消息循环
    /// </summary>
    private async Task ReceiveLoopAsync(CancellationToken ct)
    {
        var buffer = new byte[4096];

        try
        {
            while (_webSocket?.State == WebSocketState.Open && !ct.IsCancellationRequested)
            {
                var result = await _webSocket.ReceiveAsync(buffer, ct);
                
                if (result.MessageType == WebSocketMessageType.Close)
                {
                    Console.WriteLine($"[{_nodeId}] Server closed connection");
                    break;
                }

                if (result.MessageType == WebSocketMessageType.Text)
                {
                    var message = Encoding.UTF8.GetString(buffer, 0, result.Count);
                    OnMessage?.Invoke(message);
                }
            }
        }
        catch (OperationCanceledException)
        {
            // 正常取消
        }
        catch (Exception ex)
        {
            Console.WriteLine($"[{_nodeId}] Receive error: {ex.Message}");
        }
        finally
        {
            _isConnected = false;
            OnDisconnected?.Invoke();
        }
    }

    /// <summary>
    /// 心跳循环
    /// </summary>
    private async Task HeartbeatLoopAsync(CancellationToken ct)
    {
        try
        {
            while (!ct.IsCancellationRequested && _isConnected)
            {
                await Task.Delay(3000, ct);
                
                if (_webSocket?.State == WebSocketState.Open)
                {
                    await SendAsync(new { type = "ping" });
                }
            }
        }
        catch (OperationCanceledException)
        {
            // 正常取消
        }
    }

    public void Dispose()
    {
        _cts?.Cancel();
        _webSocket?.Dispose();
        _isConnected = false;
    }
}
