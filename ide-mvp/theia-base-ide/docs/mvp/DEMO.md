# Zho IDE MVP 演示指南

> 版本：1.0  
> 更新日期：2026-02-03  
> 状态：✅ 可用于演示

---

## 📋 演示准备清单

### 环境要求

| 组件 | 要求 | 验证命令 |
|------|------|----------|
| Node.js | >= 20.x | `node --version` |
| Yarn | >= 1.22 | `yarn --version` |
| .NET SDK | >= 8.0 | `dotnet --version` |
| Zenoh | 已安装 | `zenohd --version` |
| Ollama (可选) | 已安装 | `ollama --version` |
| UE5 (可选) | 5.3+ | - |
| DevEco (可选) | 已安装 | `hvigorw --version` |

### 端口占用

| 端口 | 服务 | 说明 |
|------|------|------|
| 3000 | Theia 前端 | IDE Web 界面 |
| 8081 | WebSocket | 节点通信 |
| 10000 | Zenoh Router | Zenoh 通信 |
| 8080 | Pixel Streaming | UE5 视频流 (可选) |
| 30010 | Remote Control | UE5 控制 (可选) |
| 11434 | Ollama | AI 模型 (可选) |

---

## 🚀 快速启动

### 步骤 1: 启动 Zenoh Router

```powershell
# 终端 1
zenohd -c d:\codes\zho-test\zho-ide-mvp\zenoh-config.json5
```

**验证**: 看到 `Zenoh router started` 日志

---

### 步骤 2: 启动 IDE

```powershell
# 终端 2
cd d:\codes\zho-test\zho-ide-mvp
yarn electron start
```

**验证**: IDE 窗口打开，显示 Theia 界面

---

### 步骤 3: 启动 UAV 模拟器 (可选)

```powershell
# 终端 3
cd d:\codes\zho-test\zho-ide-mvp\external-nodes\device-simulator
node lib/index.js uav-001 ws://localhost:10000
```

**验证**: 终端显示 `Connected to Zenoh`

---

### 步骤 4: 启动 C# 节点 (可选)

```powershell
# 终端 4
cd d:\codes\zho-test\zho-ide-mvp\external-nodes\csharp-node
dotnet run -- csharp-analyzer ws://localhost:8081
```

**验证**: 终端显示 `Connected to Zho IDE`

---

## 🎯 功能演示流程

### 演示 1: 节点监控面板

**目标**: 展示节点注册、状态监控功能

1. **打开节点监控面板**
   - 菜单: `View` → `Node Monitor`
   - 或: `Ctrl+Shift+P` → 输入 `Node Monitor`

2. **验证点**:
   - [ ] 面板显示节点列表
   - [ ] UAV 模拟器节点显示为 "online" (绿色)
   - [ ] C# 节点显示为 "online" (绿色)
   - [ ] 节点信息包含: ID, 类型, 状态, 最后活跃时间

3. **交互测试**:
   - 关闭 UAV 模拟器 → 节点状态变为 "offline"
   - 重新启动 UAV 模拟器 → 节点状态恢复 "online"

---

### 演示 2: 日志聚合面板

**目标**: 展示多节点日志统一查看

1. **打开日志面板**
   - 菜单: `View` → `Log Aggregator`
   - 或: `Ctrl+Shift+P` → 输入 `Log Aggregator`

2. **验证点**:
   - [ ] 面板显示来自不同节点的日志
   - [ ] 日志按时间排序
   - [ ] 可以按节点筛选
   - [ ] 可以按日志级别筛选 (info/warn/error)

3. **交互测试**:
   - UAV 模拟器会定期发送位置日志
   - 日志实时更新显示

---

### 演示 3: 任务中心 (AI 助手)

**目标**: 展示自然语言任务控制

1. **打开任务中心**
   - 菜单: `View` → `Task Center`
   - 或: `Ctrl+Shift+P` → 输入 `Task Center`

2. **测试命令**:

   | 输入命令 | 预期响应 |
   |----------|----------|
   | `帮助` | 显示所有可用命令 |
   | `起飞` | 识别为 UAV 起飞命令 |
   | `降落` | 识别为 UAV 降落命令 |
   | `飞到 100,200,50` | 识别为移动命令，解析坐标 |
   | `编译项目` | 识别为开发任务 |
   | `设置天气为下雨` | 识别为 UE5 场景控制 |
   | `设置时间为傍晚` | 识别为 UE5 场景控制 |
   | `聚焦到 UAV-001` | 识别为摄像机控制 |
   | `查看节点状态` | 显示当前节点状态 |

3. **验证点**:
   - [ ] AI 正确识别意图
   - [ ] 创建对应的任务卡片
   - [ ] 任务状态更新 (pending → running → completed)

---

### 演示 4: UE5 视图面板

**目标**: 展示 UE5 3D 可视化集成

1. **打开 UE5 面板**
   - `Ctrl+Shift+P` → 输入 `Toggle UE5 Viewport`

2. **验证点** (无 UE5 时):
   - [ ] 面板显示连接按钮
   - [ ] 状态显示 "未连接"
   - [ ] 点击连接后显示连接失败提示

3. **验证点** (有 UE5 时):
   - [ ] 点击连接后显示 3D 画面
   - [ ] 可以用鼠标交互
   - [ ] 场景控制按钮可用 (晴天/下雨/早晨/傍晚/夜晚)

---

### 演示 5: AI 配置面板

**目标**: 展示 AI 服务配置

1. **打开 AI 配置面板**
   - `Ctrl+Shift+P` → 输入 `Toggle AI Configuration`

2. **验证点**:
   - [ ] 可以选择 AI 提供者 (Local/Ollama/OpenAI/Coze)
   - [ ] 可以配置 Ollama 地址
   - [ ] 可以选择模型
   - [ ] 测试连接按钮可用

3. **交互测试** (有 Ollama 时):
   - 选择 "Ollama" 提供者
   - 点击 "Test Connection"
   - 应显示 "Connected! X models available"

---

### 演示 6: HarmonyOS 面板

**目标**: 展示 HarmonyOS 开发集成

1. **打开 HarmonyOS 面板**
   - `Ctrl+Shift+P` → 输入 `Toggle HarmonyOS Panel`

2. **验证点**:
   - [ ] 显示 Build 按钮 (Debug/Release/Clean)
   - [ ] 显示设备列表区域
   - [ ] 显示工具状态 (hvigorw/ohpm/hdc)
   - [ ] 显示输出日志区域

3. **交互测试** (有 DevEco 时):
   - 点击 "Refresh Devices" 扫描设备
   - 点击 "Build HAP" 编译项目

---

## 🔄 完整演示脚本

### 场景: 无人机态势监控

**时长**: 约 5 分钟

```
1. [0:00] 启动 IDE，展示整体界面
   "这是 Zho IDE，一个人机协同开发与指挥平台"

2. [0:30] 打开节点监控面板
   "我们可以看到当前连接的所有节点"

3. [1:00] 启动 UAV 模拟器
   "现在启动一个无人机模拟器"
   → 观察节点列表自动更新

4. [1:30] 打开日志面板
   "所有节点的日志都会统一汇聚到这里"
   → 观察 UAV 位置日志实时更新

5. [2:00] 打开任务中心
   "我们可以用自然语言控制设备"

6. [2:30] 输入命令: "让无人机起飞"
   → AI 识别意图并创建任务

7. [3:00] 输入命令: "飞到 100,200,50"
   → AI 解析坐标并下发移动命令

8. [3:30] 输入命令: "查看节点状态"
   → 显示当前所有节点状态

9. [4:00] 打开 UE5 面板 (可选)
   "我们还可以在 3D 场景中查看实时态势"

10. [4:30] 输入命令: "设置天气为下雨"
    → UE5 场景天气变化

11. [5:00] 总结
    "Zho IDE 集成了节点管理、日志聚合、AI 任务编排、
     3D 可视化和 HarmonyOS 开发能力"
```

---

## ✅ 验收检查清单

### 核心功能

| 功能 | 验证方法 | 状态 |
|------|----------|------|
| IDE 启动 | 执行 `yarn electron start` | ⬜ |
| 节点监控 | 打开面板，查看节点列表 | ⬜ |
| 日志聚合 | 打开面板，查看日志流 | ⬜ |
| 任务中心 | 输入命令，查看响应 | ⬜ |
| AI 意图识别 | 测试多种命令类型 | ⬜ |
| UE5 面板 | 打开面板，查看连接状态 | ⬜ |
| AI 配置 | 打开面板，测试连接 | ⬜ |
| HarmonyOS | 打开面板，查看工具状态 | ⬜ |

### 外部节点

| 节点 | 验证方法 | 状态 |
|------|----------|------|
| UAV 模拟器 | 启动后在节点列表显示 | ⬜ |
| C# 节点 | 启动后在节点列表显示 | ⬜ |

### 可选功能

| 功能 | 前置条件 | 状态 |
|------|----------|------|
| Ollama AI | 安装 Ollama + 模型 | ⬜ |
| UE5 视图 | UE5 + Pixel Streaming | ⬜ |
| HarmonyOS 编译 | DevEco Studio | ⬜ |

---

## 🛠️ 常见问题排查

### 问题 1: IDE 启动失败

```powershell
# 清理并重建
cd d:\codes\zho-test\zho-ide-mvp
yarn
yarn build:dev
yarn electron start
```

### 问题 2: 节点无法连接

1. 检查 Zenoh 是否运行: `zenohd --version`
2. 检查端口占用: `netstat -an | findstr 10000`
3. 检查防火墙设置

### 问题 3: UAV 模拟器连接失败

```powershell
# 确保先编译
cd external-nodes/device-simulator
npx tsc -b
node lib/index.js uav-001 ws://localhost:10000
```

### 问题 4: AI 命令无响应

1. 检查任务中心面板是否正确打开
2. 尝试输入 `帮助` 查看是否有响应
3. 查看浏览器控制台是否有错误

---

## 📊 MVP 功能总结

| Sprint | 功能模块 | 状态 |
|--------|----------|------|
| Sprint 1-2 | Theia 基础 + zho-core | ✅ |
| Sprint 3 | 节点管理 + 外部节点 | ✅ |
| Sprint 4 | UE5 客户端 (C++) | ✅ |
| Sprint 5 | AI 集成 + 测试 | ✅ |
| Sprint 6 | UE5 深度集成 | ✅ |
| Sprint 7 | Coze AI Agent | ✅ |
| Sprint 8 | HarmonyOS 集成 | ✅ |

---

## 🎬 演示视频脚本 (可选)

如需录制演示视频，建议按以下顺序：

1. **开场** (30s): 项目介绍，架构图
2. **启动流程** (1min): 启动各服务
3. **核心功能** (3min): 节点/日志/任务
4. **AI 交互** (2min): 自然语言控制
5. **扩展功能** (2min): UE5/HarmonyOS
6. **总结** (30s): 未来规划

**总时长**: 约 9 分钟
