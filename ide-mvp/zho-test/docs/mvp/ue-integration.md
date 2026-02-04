# UE5 集成方案分析

> 状态：📋 规划中  
> 创建日期：2026-02-02

## 🎯 核心需求

在 IDE 中支持 UE 的完整功能（3D 编辑、蓝图、材质等）。

---

## 📊 方案对比

### 方案 A：在 Theia 中重新实现 UE 功能

| 工作量 | 可行性 | 说明 |
|--------|--------|------|
| 巨大 | ❌ 不可行 | UE 是 Epic 几十年积累的 C++ 引擎 |

需要重新实现：3D 渲染引擎、场景编辑器、蓝图系统、材质编辑器、动画系统、物理引擎、C++ 编译系统等。

**结论**：不现实

---

### 方案 B：UE Editor 作为基座

```
┌─────────────────────────────────────────────────────────┐
│               UE Editor (作为基座)                       │
│                                                         │
│  ┌─────────────────────────────────────────────────┐   │
│  │              UE 原生功能                          │   │
│  │  3D 编辑 | 蓝图 | 材质 | 动画 | 渲染 | C++       │   │
│  └─────────────────────────────────────────────────┘   │
│                                                         │
│  ┌─────────────────────────────────────────────────┐   │
│  │            Zho 插件 (Editor Extension)           │   │
│  │  ┌──────────┐ ┌──────────┐ ┌──────────────────┐ │   │
│  │  │ 节点监控  │ │ AI 任务  │ │ Zenoh 通信        │ │   │
│  │  └──────────┘ └──────────┘ └──────────────────┘ │   │
│  │  ┌──────────────────────────────────────────┐   │   │
│  │  │         WebUI (嵌入 Web 界面)            │   │   │
│  │  └──────────────────────────────────────────┘   │   │
│  └─────────────────────────────────────────────────┘   │
└─────────────────────────────────────────────────────────┘
```

**优点**：
- 保留 UE 所有原生功能
- 完整的 3D 编辑能力
- 成熟稳定

**缺点**：
- 需要 C++ 开发能力
- 开发迭代速度慢
- 编译时间长

---

### 方案 C：Theia + Pixel Streaming（推荐 MVP）

```
┌─────────────────────────────────────────────────────────┐
│                    Zho IDE (Theia)                       │
│              TypeScript 开发，快速迭代                    │
│                                                         │
│  ┌─────────────┐  ┌─────────────┐  ┌─────────────────┐ │
│  │  节点监控    │  │  AI 任务    │  │   UE 视图       │ │
│  └─────────────┘  └─────────────┘  │ (Pixel Stream)  │ │
│                                    │   WebRTC        │ │
│                                    └─────────────────┘ │
└────────────────────────┬────────────────────────────────┘
                         │ WebSocket / HTTP
                         ▼
┌─────────────────────────────────────────────────────────┐
│                  UE5 应用 (渲染后端)                     │
│  ┌─────────────┐  ┌─────────────┐  ┌─────────────────┐ │
│  │ 3D 场景渲染  │  │ Remote API  │  │ Zenoh 节点      │ │
│  └─────────────┘  └─────────────┘  └─────────────────┘ │
└─────────────────────────────────────────────────────────┘
```

**优点**：
- 主要用 TypeScript 开发
- 快速迭代
- UE 只作为渲染后端
- 不需要深入 UE C++

**缺点**：
- 需要网络传输
- 有一定延迟

---

## 🔧 开发难度分析

### C++ 要求对比

| 开发方式 | C++ 要求 | 开发速度 | 能力范围 |
|----------|----------|----------|----------|
| **Theia (TypeScript)** | ❌ 不需要 | ⚡⚡⚡ 最快 | 完全自定义 |
| **UE 纯蓝图** | ❌ 不需要 | ⚡⚡ 快 | 有限 |
| **UE Python 脚本** | ❌ 不需要 | ⚡⚡ 快 | 自动化 |
| **UE WebUI 嵌入** | ❌ 不需要 | ⚡⚡ 快 | 显示 Web |
| **UE C++ 插件** | ✅ 需要 | 🐢 慢 | 完全控制 |

### 开发效率对比

```
开发效率（修改 -> 测试 周期）：

Theia (TypeScript)
├── 修改代码
├── 热重载 (1-2秒)
└── 查看结果
    总计: ~5秒

UE C++ 插件
├── 修改代码
├── 编译 (2-10分钟)
├── 重启编辑器 (30秒-2分钟)
└── 查看结果
    总计: 5-15分钟
```

### UE 开发痛点

| 问题 | 说明 |
|------|------|
| **编译时间** | C++ 修改后需要编译，大项目 5-10 分钟 |
| **调试困难** | C++ 调试比 TypeScript 复杂 |
| **学习曲线** | UE API 庞大，需要时间熟悉 |
| **热重载** | 有限支持，很多改动需要重启 |
| **跨平台** | 需要分别构建不同平台 |

---

## 📋 推荐策略

### 短期（MVP 阶段）

**保持 Theia 作为基座**

1. 快速验证核心功能
2. 通过 Pixel Streaming 嵌入 UE 3D 画面
3. 通过 Remote Control API 控制 UE 场景
4. 通过 WebSocket 进行节点通信

### 中期

**增强 UE 集成**

1. 开发 UE 端 Zho 插件（简单 C++ + 蓝图）
2. 实现双向通信
3. 在 UE 中嵌入 WebUI 显示 Zho 面板

### 长期

**评估是否需要切换基座**

根据实际需求决定：
- 如果 3D 编辑是核心需求 → UE Editor 基座
- 如果代码开发是核心需求 → 保持 Theia
- 如果两者并重 → 双基座方案

---

## 🔌 Pixel Streaming 集成

### 架构

```
┌──────────────────────────────────────────────────────┐
│                   Zho IDE (Theia)                     │
│  ┌────────────────────────────────────────────────┐  │
│  │           UE Viewport Widget                    │  │
│  │  ┌──────────────────────────────────────────┐  │  │
│  │  │          <iframe> / WebView              │  │  │
│  │  │     Pixel Streaming 客户端页面            │  │  │
│  │  │                                          │  │  │
│  │  │     ┌────────────────────────────────┐   │  │  │
│  │  │     │      UE5 3D 场景实时画面        │   │  │  │
│  │  │     │                                │   │  │  │
│  │  │     │     [鼠标/键盘事件转发]         │   │  │  │
│  │  │     └────────────────────────────────┘   │  │  │
│  │  └──────────────────────────────────────────┘  │  │
│  └────────────────────────────────────────────────┘  │
└──────────────────────────────────────────────────────┘
                         ▲
                         │ WebRTC (视频流)
                         │ WebSocket (信令)
                         ▼
┌──────────────────────────────────────────────────────┐
│                 Pixel Streaming 服务                  │
│  ┌─────────────┐        ┌─────────────────────────┐  │
│  │ 信令服务器   │◀──────▶│     UE5 应用            │  │
│  │ (Node.js)   │        │  -PixelStreamingIP=...  │  │
│  └─────────────┘        └─────────────────────────┘  │
└──────────────────────────────────────────────────────┘
```

### 部署步骤

```powershell
# 1. 启动 UE5 应用（带 Pixel Streaming）
YourGame.exe -AudioMixer -PixelStreamingIP=localhost -PixelStreamingPort=8888

# 2. 启动信令服务器
cd PixelStreamingInfrastructure/SignallingWebServer
npm start -- --HttpPort 8080 --StreamerPort 8888

# 3. IDE 中嵌入
# 在 Theia Widget 中加载 http://localhost:8080
```

---

## 🔗 Remote Control API

### 功能

通过 HTTP/WebSocket 远程控制 UE Editor：

| 功能 | API |
|------|-----|
| 获取 Preset 列表 | `GET /remote/presets` |
| 获取 Preset 内容 | `GET /remote/preset/{name}` |
| 调用函数 | `PUT /remote/preset/{name}/function/{func}` |
| 设置属性 | `PUT /remote/object/property` |
| 调用对象方法 | `PUT /remote/object/call` |

### 示例

```typescript
// 在 Zho IDE 中调用 UE 函数
async function callUEFunction(presetName: string, functionName: string, params: object) {
    const response = await fetch(`http://localhost:30010/remote/preset/${presetName}/function/${functionName}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ Parameters: params })
    });
    return response.json();
}

// 示例：移动 Actor
await callUEFunction('MyPreset', 'MoveActor', {
    ActorName: 'UAV_001',
    Location: { X: 100, Y: 200, Z: 50 }
});
```

---

## 📝 待办事项

### MVP 阶段
- [ ] 创建 UE Viewport Widget（嵌入 Pixel Streaming）
- [ ] 实现 Remote Control API 客户端
- [ ] 测试 IDE ↔ UE 通信

### 后续阶段
- [ ] 开发 UE 端 Zho 插件
- [ ] 实现 WebUI 嵌入（UE 中显示 Zho 面板）
- [ ] 评估基座切换可行性

---

## 📚 参考资源

- [Pixel Streaming 官方文档](https://docs.unrealengine.com/5.0/en-US/pixel-streaming-in-unreal-engine/)
- [PixelStreamingInfrastructure](https://github.com/EpicGames/PixelStreamingInfrastructure)
- [Remote Control API](https://docs.unrealengine.com/5.0/en-US/remote-control-api-for-unreal-engine/)
- [WebUI 插件](https://github.com/nickelcoin/WebUI-UE5)
- [UE 编辑器扩展文档](https://docs.unrealengine.com/5.0/en-US/editor-extensions-in-unreal-engine/)

---

## 🎯 结论

| 场景 | 推荐方案 |
|------|----------|
| 团队以 Web/TS 开发为主 | **保持 Theia**，UE 通过 Pixel Streaming 嵌入 |
| 团队有 UE C++ 经验 | **UE Editor 基座 + WebUI 插件** |
| 需要快速 MVP | **保持 Theia**，先验证核心功能 |
| 3D 编辑是核心需求 | 长期考虑 **UE Editor 基座** |

**当前 MVP 建议**：保持 Theia，通过 Pixel Streaming + Remote Control API 集成 UE。
