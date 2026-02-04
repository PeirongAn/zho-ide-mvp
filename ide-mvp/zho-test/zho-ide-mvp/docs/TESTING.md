# Zho IDE MVP 测试指南

本文档提供完整的端到端测试步骤。

---

## 📋 前置条件

### 1. 软件要求
- Node.js 18+
- Yarn
- .NET 8.0 SDK
- Zenoh 1.7.2+ (带 remote_api 插件)
- UE5 5.3+ (可选，用于 3D 可视化)

### 2. 确认依赖已安装
```powershell
# 在项目根目录
cd d:\codes\zho-test\zho-ide-mvp
yarn install
```

---

## 🚀 启动顺序

请按以下顺序启动各组件：

### 步骤 1: 启动 Zenoh 路由器

```powershell
# 终端 1
zenohd -c d:\codes\zho-test\zho-ide-mvp\zenoh-config.json5
```

**预期输出**:
```
INFO zenoh::api::loader: Loading plugin "remote_api"
INFO zenoh::api::loader: Successfully started plugin remote_api
INFO zenoh::net::runtime::orchestrator: Zenoh can be reached at: tcp/...
```

### 步骤 2: 构建并启动 IDE

```powershell
# 终端 2
cd d:\codes\zho-test\zho-ide-mvp

# 构建（首次或代码变更后）
yarn build:dev

# 启动 Electron 版本
yarn electron start
```

**预期结果**:
- IDE 窗口打开
- 左侧显示「节点监控」面板
- 底部显示「日志聚合」面板
- 右侧显示「任务中心」面板

### 步骤 3: 启动 UAV 模拟器

```powershell
# 终端 3
cd d:\codes\zho-test\zho-ide-mvp\external-nodes\device-simulator

# 首次需要安装依赖
npm install

# 启动模拟器
node lib/index.js uav-001 ws://localhost:10000
```

**预期输出**:
```
========================================
   Zho Device Simulator
========================================
Device ID: uav-001
Device Type: uav
Zenoh URL: ws://localhost:10000

[uav-001] Connecting to Zenoh...
[uav-001] Connected to Zenoh
[uav-001] Registered with IDE
[uav-001] Starting simulation...
```

### 步骤 4: 启动 C# 节点

```powershell
# 终端 4
cd d:\codes\zho-test\zho-ide-mvp\external-nodes\csharp-node

# 启动节点
dotnet run -- csharp-analyzer ws://localhost:8081
```

**预期输出**:
```
========================================
   Zho C# Node
========================================
Node ID: csharp-analyzer
WebSocket URL: ws://localhost:8081

[csharp-analyzer] Connecting to ws://localhost:8081...
[csharp-analyzer] Connected to Zho IDE
[csharp-analyzer] Ready to receive commands
```

---

## ✅ 功能测试

### 测试 1: 节点监控面板

**步骤**:
1. 确保 UAV 模拟器和 C# 节点已启动
2. 在 IDE 中查看左侧「节点监控」面板

**预期结果**:
- 显示 `uav-001` 节点，状态为绿色（在线）
- 显示 `csharp-analyzer` 节点，状态为绿色
- 显示心跳时间在更新

### 测试 2: 日志聚合面板

**步骤**:
1. 查看底部「日志聚合」面板
2. 观察各节点发送的日志

**预期结果**:
- 显示来自 `uav-001` 的状态日志
- 显示来自 `csharp-analyzer` 的启动日志
- 可以按节点和级别筛选日志

### 测试 3: AI 任务中心

**步骤**:
1. 在右侧「任务中心」的输入框中输入命令
2. 测试以下命令：

| 输入 | 预期响应 |
|------|----------|
| `让无人机起飞` | 识别意图: takeoff，执行起飞命令 |
| `飞到 100, 200, 50` | 识别意图: move_to，移动到指定坐标 |
| `降落` | 识别意图: land，执行降落命令 |
| `编译项目` | 识别意图: build，调用 C# 节点编译 |
| `查看节点状态` | 显示当前所有节点列表 |

### 测试 4: UAV 模拟器命令

**步骤**:
1. 在 UAV 模拟器终端观察输出
2. 通过 AI 发送命令后，查看模拟器响应

**预期结果**:
- 收到 takeoff 命令后显示 `Executing takeoff...`
- 状态从 `landed` 变为 `flying`
- 位置坐标开始更新

### 测试 5: Zenoh 通信验证

**步骤**:
使用 Zenoh CLI 工具验证消息流：

```powershell
# 订阅所有节点消息
zenoh-sub -e tcp/localhost:7447 -k "zho/**"
```

**预期结果**:
- 看到 `zho/nodes/uav-001/heartbeat` 心跳消息
- 看到 `zho/nodes/uav-001/state` 状态消息
- 看到 `zho/logs/**` 日志消息

---

## 🎮 UE5 测试 (可选)

### 步骤 1: 打开 UE5 项目

1. 启动 Unreal Engine 5.3+
2. 打开 `ue5-client/ZhoClient.uproject`
3. 等待项目编译完成

### 步骤 2: 创建测试地图

1. 创建新地图 `Content/Maps/MainMap`
2. 添加一个地面平面 (Plane)
3. 添加 Player Start

### 步骤 3: 配置 GameMode

1. 打开 World Settings
2. 设置 GameMode Override 为 `ZhoGameMode`
3. 在 ZhoGameMode 中设置 `ServerUrl` 为 `ws://localhost:8081`

### 步骤 4: 运行测试

1. 点击 Play
2. 确保 IDE 后端正在运行

**预期结果**:
- 控制台显示 `Connected to Zho IDE`
- UAV 设备在场景中自动生成
- UAV 模型跟随模拟器数据移动

---

## 🐛 常见问题排查

### 问题 1: Zenoh 连接失败

**错误**: `Remote api request timeout`

**解决方案**:
1. 确认 zenohd 启动时加载了 `remote_api` 插件
2. 检查 `zenoh_plugin_remote_api.dll` 是否在 zenohd.exe 同目录
3. 确认配置文件中 `plugins.remote_api.websocket_port` 设置正确

### 问题 2: IDE 面板不显示

**解决方案**:
1. 菜单 View → 勾选对应面板
2. 重新构建: `yarn build:dev`
3. 清理缓存: `yarn clean && yarn build:dev`

### 问题 3: UAV 模拟器无法连接

**解决方案**:
1. 确认 zenohd 正在运行
2. 检查端口 10000 是否被占用: `netstat -an | findstr 10000`
3. 尝试重启 zenohd

### 问题 4: C# 节点连接失败

**解决方案**:
1. 确认 IDE 后端 WebSocket 服务在 8081 端口运行
2. 检查防火墙设置
3. 查看 IDE 控制台日志

---

## 📊 测试检查清单

| # | 测试项 | 状态 |
|---|--------|------|
| 1 | zenohd 启动，remote_api 插件加载 | ☐ |
| 2 | IDE 启动，三个面板显示 | ☐ |
| 3 | UAV 模拟器连接成功 | ☐ |
| 4 | C# 节点连接成功 | ☐ |
| 5 | 节点监控面板显示节点 | ☐ |
| 6 | 日志面板显示日志 | ☐ |
| 7 | AI 命令「起飞」生效 | ☐ |
| 8 | AI 命令「移动」生效 | ☐ |
| 9 | AI 命令「降落」生效 | ☐ |
| 10 | UE5 场景显示设备 (可选) | ☐ |

---

## 🔄 快速重启脚本

创建 `start-all.ps1`:

```powershell
# 启动所有组件的脚本
$Host.UI.RawUI.WindowTitle = "Zho IDE Launcher"

Write-Host "Starting Zho IDE MVP..." -ForegroundColor Cyan

# 1. 启动 Zenohd
Start-Process powershell -ArgumentList "-NoExit", "-Command", "zenohd -c d:\codes\zho-test\zho-ide-mvp\zenoh-config.json5"
Start-Sleep 2

# 2. 启动 IDE
Start-Process powershell -ArgumentList "-NoExit", "-Command", "cd d:\codes\zho-test\zho-ide-mvp; yarn electron start"
Start-Sleep 5

# 3. 启动 UAV 模拟器
Start-Process powershell -ArgumentList "-NoExit", "-Command", "cd d:\codes\zho-test\zho-ide-mvp\external-nodes\device-simulator; node lib/index.js uav-001 ws://localhost:10000"
Start-Sleep 2

# 4. 启动 C# 节点
Start-Process powershell -ArgumentList "-NoExit", "-Command", "cd d:\codes\zho-test\zho-ide-mvp\external-nodes\csharp-node; dotnet run -- csharp-analyzer ws://localhost:8081"

Write-Host "All components started!" -ForegroundColor Green
```

运行方式:
```powershell
.\start-all.ps1
```
