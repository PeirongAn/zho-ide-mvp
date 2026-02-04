# ZHO MVP 计划

> MVP 目标：构建 IDE 雏形，验证整体架构可行性

## 1. MVP 定义

### 1.1 MVP 不是什么
- ❌ 不是一个简单的通信 Demo
- ❌ 不是独立的脚本工具
- ❌ 不是功能不完整的半成品

### 1.2 MVP 是什么
- ✅ 一个可运行的 IDE 应用（Theia 桌面版）
- ✅ 具备核心功能闭环的最小系统
- ✅ 能够验证所有关键技术决策的原型

---

## 2. MVP 核心功能

```
┌──────────────────────────────────────────────────────────────────────────────┐
│                          ZHO IDE MVP 功能架构                                 │
├──────────────────────────────────────────────────────────────────────────────┤
│                                                                              │
│  ┌─────────────────────────────────┐    ┌─────────────────────────────────┐ │
│  │      开发视图 (Theia IDE)        │    │      态势视图 (UE5)              │ │
│  │  ┌────────┐ ┌────────┐ ┌──────┐ │    │  ┌─────────────────────────────┐│ │
│  │  │代码编辑│ │节点面板│ │任务  │ │    │  │                             ││ │
│  │  │Monaco │ │状态监控│ │AI对话│ │    │  │    3D 态势感知地图          ││ │
│  │  └────────┘ └────────┘ └──────┘ │    │  │    • 设备位置可视化         ││ │
│  │  ┌────────┐ ┌─────────────────┐ │    │  │    • 任务状态展示           ││ │
│  │  │日志面板│ │ UE 预览窗口     │ │    │  │    • 实时遥测数据           ││ │
│  │  │输出流 │ │ (可选嵌入)      │ │    │  │                             ││ │
│  │  └────────┘ └─────────────────┘ │    │  └─────────────────────────────┘│ │
│  └─────────────────────────────────┘    └─────────────────────────────────┘ │
│                    │                                    │                    │
│  ┌─────────────────────────────────────────────────────────────────────────┐│
│  │                        服务层 (Node.js)                                 ││
│  │  ┌────────────┐ ┌────────────┐ ┌────────────┐ ┌────────────────────┐   ││
│  │  │ Zenoh 通信  │ │ 节点管理   │ │ UE 通信桥   │ │ Coze 代理          │   ││
│  │  │ + Protobuf │ │ 注册/心跳  │ │ WebSocket  │ │ 任务理解/分发      │   ││
│  │  └────────────┘ └────────────┘ └────────────┘ └────────────────────┘   ││
│  └─────────────────────────────────────────────────────────────────────────┘│
│                                    │                                        │
│                              Zenoh Bus                                      │
│                                    │                                        │
│    ┌──────────────┬────────────────┼────────────────┬──────────────────┐   │
│    │              │                │                │                  │   │
│    ▼              ▼                ▼                ▼                  ▼   │
│ ┌────────┐  ┌────────┐      ┌──────────┐     ┌────────┐         ┌────────┐│
│ │ CLI    │  │ 模拟   │      │ UE5      │     │ C#     │         │ Web    ││
│ │ 节点   │  │ 设备   │      │ 客户端   │     │ 节点   │         │ 监控   ││
│ │ dotnet │  │ 无人机  │      │ 渲染引擎  │     │ REST   │         │ SSE    ││
│ └────────┘  └────────┘      └──────────┘     └────────┘         └────────┘│
│                                                                              │
└──────────────────────────────────────────────────────────────────────────────┘
```

### 2.1 功能清单

| 模块 | 功能 | MVP 必需 | 说明 |
|------|------|----------|------|
| **IDE 框架** | Theia 桌面应用 | ✅ | 基础 IDE 外壳 |
| **代码编辑** | Monaco 编辑器 | ✅ | Theia 自带 |
| **节点面板** | 查看所有节点状态 | ✅ | 自定义面板 |
| **任务面板** | AI 对话 + 任务列表 | ✅ | 自定义面板 |
| **日志面板** | 聚合日志输出 | ✅ | 自定义面板 |
| **Zenoh 通信** | 消息发布/订阅 | ✅ | 核心通信 |
| **节点注册** | 节点上线/下线管理 | ✅ | 服务发现 |
| **CLI 执行** | dotnet build/check | ✅ | 验证构建能力 |
| **设备模拟** | 模拟无人机节点 | ✅ | 验证设备接入 |
| **Coze 集成** | 自然语言任务分发 | ✅ | 验证 AI 编排 |
| **C# 节点** | REST 接收指令 | ✅ | 跨语言验证 |
| **UE5 客户端** | 3D 态势感知 | ✅ | 可视化渲染 |
| **UE5 通信** | WebSocket/REST 桥接 | ✅ | UE-Zenoh 通信 |
| **Web 监控** | SSE 实时监控 | ⚪ | 可选 |

### 2.2 通信架构优化

**问题**：WebSocket 较重，真实设备使用 ROS1

**解决方案**：使用 Zenoh 原生通信 + ROS1 桥接

```
┌──────────────────────────────────────────────────────────────────────────────┐
│                          ZHO 统一通信架构                                     │
├──────────────────────────────────────────────────────────────────────────────┤
│                                                                              │
│                           Zenoh Router (zenohd)                              │
│                    ┌─────────────────────────────────┐                       │
│                    │  • zenoh-plugin-remote-api      │                       │
│                    │  • zenoh-plugin-ros1bridge      │  ◄── ROS1 桥接        │
│                    │  • zenoh-plugin-rest            │                       │
│                    └─────────────────────────────────┘                       │
│                                    │                                         │
│              ┌─────────────────────┼─────────────────────┐                   │
│              │                     │                     │                   │
│              ▼                     ▼                     ▼                   │
│     ┌────────────────┐   ┌────────────────┐   ┌────────────────┐            │
│     │  Theia IDE     │   │   UE5 客户端   │   │  ROS1 设备     │            │
│     │  ───────────── │   │  ───────────── │   │  ───────────── │            │
│     │  zenoh-ts      │   │  zenoh-c/cpp   │   │  rosbridge     │            │
│     │  (WebSocket)   │   │  (原生协议)    │   │  (自动桥接)    │            │
│     │  Protobuf      │   │  Protobuf      │   │  ROS Messages  │            │
│     └────────────────┘   └────────────────┘   └────────────────┘            │
│                                                                              │
└──────────────────────────────────────────────────────────────────────────────┘
```

### 2.3 UE5 通信方案对比

| 方案 | 延迟 | 复杂度 | 推荐场景 |
|------|------|--------|---------|
| **Zenoh C++ 原生** | ~1ms | 高 | 生产环境、高频数据 |
| **Zenoh REST + SSE** | ~50ms | 低 | 快速验证、低频数据 |
| **WebSocket + JSON** | ~10ms | 中 | 原型开发 |
| **共享内存** | <1ms | 高 | 同机部署 |

**MVP 推荐**：先用 **Zenoh REST + SSE**（最简单），后续升级到 **Zenoh C++ 原生**

### 2.4 ROS1 设备接入

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                         ROS1 设备接入架构                                    │
├─────────────────────────────────────────────────────────────────────────────┤
│                                                                             │
│   ROS1 设备                    Zenoh Router                  ZHO 中枢       │
│   ┌─────────┐                 ┌─────────────┐              ┌─────────────┐ │
│   │ /odom   │ ───────────────►│ ros1bridge  │─────────────►│ Node.js    │ │
│   │ /cmd_vel│ ◄───────────────│             │◄─────────────│ Theia/UE5  │ │
│   │ /sensor │ ───────────────►│             │─────────────►│            │ │
│   └─────────┘                 └─────────────┘              └─────────────┘ │
│                                                                             │
│   ROS Topic 自动映射为 Zenoh Key:                                           │
│   • /robot1/odom      →  ros1/robot1/odom                                  │
│   • /robot1/cmd_vel   ←  ros1/robot1/cmd_vel                               │
│   • /robot1/scan      →  ros1/robot1/scan                                  │
│                                                                             │
└─────────────────────────────────────────────────────────────────────────────┘
```

**zenoh-plugin-ros1bridge 配置：**
```json5
{
  plugins: {
    ros1bridge: {
      ros_master_uri: "http://localhost:11311",
      subscriber_bridging_mode: "auto",
      publisher_bridging_mode: "auto"
    }
  }
}
```

### 2.5 UE5 集成方案

```
┌──────────────────────────────────────────────────────────────────────────┐
│                         UE5 态势感知客户端                                │
├──────────────────────────────────────────────────────────────────────────┤
│                                                                          │
│   ┌─────────────────┐  ┌─────────────────┐  ┌─────────────────────────┐ │
│   │   场景渲染       │  │   UI 层 (UMG)    │  │   数据层               │ │
│   │   ───────────   │  │   ───────────   │  │   ─────────────        │ │
│   │   • 3D 地图     │  │   • 状态面板    │  │   • Zenoh C++ 客户端   │ │
│   │   • 设备模型    │  │   • 指令输入    │  │   • Protobuf 解码      │ │
│   │   • 轨迹线     │  │   • 告警弹窗    │  │   • 状态缓存           │ │
│   │   • 区域标注    │  │   • 任务列表    │  │   • 订阅/发布          │ │
│   └─────────────────┘  └─────────────────┘  └─────────────────────────┘ │
│                                                                          │
│   ┌──────────────────────────────────────────────────────────────────┐  │
│   │                      ZHO 通信插件 (C++)                           │  │
│   │   • 使用 zenoh-c 或 zenoh-cpp 库                                 │  │
│   │   • 直接连接 Zenoh Router (无需 WebSocket 中转)                  │  │
│   │   • Protobuf 序列化/反序列化                                     │  │
│   │   • 订阅: zho/**, ros1/**                                        │  │
│   │   • 发布: zho/cmd/**, zho/ue/**                                  │  │
│   └──────────────────────────────────────────────────────────────────┘  │
│                                                                          │
└──────────────────────────────────────────────────────────────────────────┘
```

**UE5 MVP 功能：**

| 功能 | 说明 | 优先级 | 通信方式 |
|------|------|--------|---------|
| 3D 地图场景 | 基础地形 + 天空盒 | P0 | - |
| 设备位置显示 | 根据遥测数据移动模型 | P0 | Zenoh 订阅 |
| Zenoh 通信 | 直接连接 Zenoh Router | P0 | zenoh-c |
| Protobuf 解码 | 解析设备状态消息 | P0 | protobuf-c |
| ROS1 数据显示 | 显示 /odom, /scan 等 | P1 | ros1bridge |
| 状态面板 | 显示节点在线状态 | P1 | Zenoh 订阅 |
| 指令发送 | 发送 /cmd_vel 等 | P2 | Zenoh 发布 |

---

## 3. 技术验证点

MVP 需要验证以下关键技术决策：

### 3.1 Theia 可行性
- [ ] Theia 能否快速搭建自定义 IDE？
- [ ] 自定义面板开发复杂度如何？
- [ ] 与 Node.js 后端集成是否顺畅？

### 3.2 Zenoh 在 IDE 中的集成
- [ ] zenoh-ts 能否在 Theia 后端稳定运行？
- [ ] 消息延迟是否满足交互需求？
- [ ] 多节点场景下的性能表现？

### 3.3 设备接入模式
- [ ] 模拟设备能否正常注册和通信？
- [ ] 设备状态更新的实时性？
- [ ] 设备抽象接口是否合理？

### 3.4 Coze AI 编排
- [ ] Coze API 调用流程是否顺畅？
- [ ] 自然语言到指令的转换效果？
- [ ] AI 响应延迟是否可接受？

### 3.5 UE5 + Zenoh 集成
- [ ] zenoh-c/cpp 能否在 UE5 中编译和运行？
- [ ] UE5 直连 Zenoh Router 的延迟表现？
- [ ] Protobuf 在 UE5 中的编解码性能？
- [ ] 高频遥测数据渲染性能（>30 FPS 更新）？

### 3.6 ROS1 桥接
- [ ] zenoh-plugin-ros1bridge 是否稳定？
- [ ] ROS1 话题自动映射是否正确？
- [ ] ROS Messages 与 Protobuf 的转换方案？
- [ ] 多机器人场景下的命名空间管理？

---

## 4. MVP 目录结构

```
zho-ide-mvp/
├── packages/
│   ├── zho-core/                     # 核心服务
│   │   ├── src/
│   │   │   ├── zenoh/
│   │   │   │   ├── client.ts        # Zenoh 客户端
│   │   │   │   └── topics.ts        # Topic 定义
│   │   │   ├── proto/
│   │   │   │   ├── schema.ts        # 生成的 TS 代码
│   │   │   │   └── index.ts
│   │   │   ├── registry/
│   │   │   │   ├── node-registry.ts # 节点注册中心
│   │   │   │   └── types.ts
│   │   │   └── index.ts
│   │   └── package.json
│   │
│   ├── zho-node-panel/               # 节点监控面板
│   │   ├── src/
│   │   │   ├── browser/
│   │   │   │   ├── node-panel-widget.tsx
│   │   │   │   ├── node-panel-contribution.ts
│   │   │   │   └── style.css
│   │   │   └── common/
│   │   │       └── protocol.ts
│   │   └── package.json
│   │
│   ├── zho-task-panel/               # 任务/AI 对话面板
│   │   ├── src/
│   │   │   ├── browser/
│   │   │   │   ├── task-panel-widget.tsx
│   │   │   │   ├── coze-chat.tsx
│   │   │   │   └── task-list.tsx
│   │   │   └── node/
│   │   │       └── coze-service.ts   # Coze API 调用
│   │   └── package.json
│   │
│   ├── zho-log-panel/                # 日志面板
│   │   ├── src/
│   │   │   └── browser/
│   │   │       ├── log-panel-widget.tsx
│   │   │       └── log-aggregator.ts
│   │   └── package.json
│   │
│   └── zho-cli/                      # CLI 执行器
│       ├── src/
│       │   ├── dotnet.ts
│       │   ├── executor.ts
│       │   └── parser.ts
│       └── package.json
│
├── electron-app/                      # Electron 桌面应用
│   ├── src-gen/
│   ├── package.json
│   └── electron-main.js
│
├── external-nodes/                    # 外部节点（独立进程）
│   ├── device-simulator/             # 设备模拟器
│   │   ├── src/
│   │   │   ├── uav-simulator.ts     # 无人机模拟
│   │   │   └── index.ts
│   │   └── package.json
│   │
│   └── csharp-node/                  # C# 节点
│       ├── Program.cs
│       └── CsharpNode.csproj
│
├── ue5-client/                        # UE5 态势感知客户端
│   ├── Source/
│   │   └── ZhoClient/
│   │       ├── ZhoClient.Build.cs
│   │       ├── ZhoWebSocket.h        # WebSocket 通信
│   │       ├── ZhoWebSocket.cpp
│   │       ├── ZhoDataManager.h      # 数据管理
│   │       ├── ZhoDataManager.cpp
│   │       ├── DeviceActor.h         # 设备 Actor
│   │       └── DeviceActor.cpp
│   ├── Content/
│   │   ├── Maps/
│   │   │   └── MainMap.umap         # 主场景
│   │   ├── Blueprints/
│   │   │   ├── BP_UAV.uasset        # 无人机蓝图
│   │   │   └── BP_HUD.uasset        # HUD 蓝图
│   │   └── UI/
│   │       └── WBP_StatusPanel.uasset
│   ├── Config/
│   │   └── DefaultGame.ini
│   └── ZhoClient.uproject
│
├── proto/                            # Protobuf 定义
│   ├── schema.proto
│   └── generate.sh
│
├── configs/                          # 配置文件
│   ├── zenoh-config.json5
│   └── coze-config.json
│
├── package.json
├── lerna.json
└── README.md
```

---

## 5. MVP 开发任务

### Sprint 1: 基础框架 (1 周)

| 任务 | 优先级 | 工作量 | 负责 |
|------|--------|--------|------|
| Theia 项目初始化 | P0 | 1d | - |
| 项目结构搭建 | P0 | 0.5d | - |
| zho-core: Zenoh 集成 | P0 | 1d | - |
| zho-core: Protobuf 集成 | P0 | 0.5d | - |
| zho-core: 节点注册服务 | P0 | 1d | - |
| zho-core: WebSocket 服务 (给 UE) | P0 | 0.5d | - |
| 基础构建验证 | P0 | 0.5d | - |

**Sprint 1 交付物：**
- 可运行的 Theia 空壳
- Zenoh 通信基础服务
- 节点注册/发现功能
- WebSocket 服务端 (端口 8081)

### Sprint 2: 核心面板 (1 周)

| 任务 | 优先级 | 工作量 | 负责 |
|------|--------|--------|------|
| zho-node-panel: 基础 UI | P0 | 1d | - |
| zho-node-panel: 状态展示 | P0 | 1d | - |
| zho-log-panel: 基础 UI | P0 | 0.5d | - |
| zho-log-panel: 日志聚合 | P0 | 1d | - |
| zho-task-panel: 基础 UI | P0 | 1d | - |
| 面板集成测试 | P0 | 0.5d | - |

**Sprint 2 交付物：**
- 节点监控面板（显示在线节点）
- 日志聚合面板（显示所有节点日志）
- 任务面板框架

### Sprint 3: 能力节点 (1 周)

| 任务 | 优先级 | 工作量 | 负责 |
|------|--------|--------|------|
| zho-cli: dotnet 执行器 | P0 | 1d | - |
| zho-cli: 输出解析 | P0 | 0.5d | - |
| device-simulator: 框架 | P0 | 0.5d | - |
| device-simulator: 无人机模拟 | P0 | 1d | - |
| csharp-node: REST 接收 | P0 | 1d | - |
| 节点联调测试 | P0 | 1d | - |

**Sprint 3 交付物：**
- dotnet CLI 节点（可执行编译）
- 模拟无人机节点（发送遥测数据）
- C# 节点（接收指令）

### Sprint 4: UE5 集成 (1 周)

| 任务 | 优先级 | 工作量 | 负责 |
|------|--------|--------|------|
| UE5 项目创建 | P0 | 0.5d | - |
| WebSocket 通信插件 | P0 | 1.5d | - |
| 基础 3D 场景搭建 | P0 | 1d | - |
| 设备 Actor 模型 | P0 | 1d | - |
| 遥测数据驱动移动 | P0 | 1d | - |
| UE-Node.js 联调 | P0 | 0.5d | - |

**Sprint 4 交付物：**
- UE5 客户端连接 Node.js
- 3D 场景显示模拟无人机
- 无人机位置随遥测数据实时更新

### Sprint 5: AI 集成 + 端到端 (1 周)

| 任务 | 优先级 | 工作量 | 负责 |
|------|--------|--------|------|
| Coze API 对接 | P0 | 1d | - |
| 自然语言解析 | P0 | 1d | - |
| 任务分发逻辑 | P0 | 0.5d | - |
| AI 对话 UI | P0 | 0.5d | - |
| UE5 状态面板 | P1 | 1d | - |
| 端到端联调测试 | P0 | 1d | - |

**Sprint 5 交付物：**
- Coze AI 集成
- 自然语言指令 → 任务执行
- Theia + UE5 + 多节点 完整演示

---

## 6. MVP 验收标准

### 6.1 功能验收

| 场景 | 验收标准 |
|------|---------|
| 启动 IDE | Theia 桌面应用正常启动，显示三个自定义面板 |
| 节点发现 | 启动 CLI 节点后，节点面板自动显示 |
| 编译项目 | 在任务面板输入"编译项目"，CLI 节点执行编译 |
| 设备监控 | 启动模拟无人机，节点面板显示位置和状态 |
| 日志查看 | 所有节点的日志汇聚到日志面板 |
| AI 对话 | 输入自然语言，Coze 解析后分发任务 |
| **UE5 启动** | UE5 客户端正常启动，连接 Node.js WebSocket |
| **UE5 设备显示** | 模拟无人机在 UE5 3D 场景中显示并移动 |
| **UE5 状态同步** | UE5 显示的设备状态与节点面板一致 |

### 6.2 技术验收

| 指标 | 标准 |
|------|------|
| Theia 启动时间 | < 10 秒 |
| UE5 启动时间 | < 30 秒 |
| 消息延迟 (Zenoh) | < 100 ms |
| 消息延迟 (UE WebSocket) | < 200 ms |
| Theia 内存占用 | < 500 MB |
| UE5 内存占用 | < 2 GB |
| 节点数量 | 支持 5+ 节点同时在线 |
| UE5 渲染帧率 | > 30 FPS |
| 稳定性 | 运行 1 小时无崩溃 |

### 6.3 演示场景

**完整演示流程：**

```
┌─────────────────────────────────────────────────────────────────────────┐
│                        MVP 演示流程                                      │
├─────────────────────────────────────────────────────────────────────────┤
│                                                                         │
│   1. 启动 ZHO IDE (Theia)                                               │
│      └─► 显示节点面板、任务面板、日志面板                                  │
│                                                                         │
│   2. 启动 UE5 态势客户端                                                  │
│      └─► 3D 地图场景加载完成                                             │
│      └─► WebSocket 连接 Node.js 成功                                    │
│                                                                         │
│   3. 启动外部节点                                                        │
│      ├─► CLI 节点 (dotnet)                                              │
│      ├─► 设备模拟器 (无人机)                                             │
│      └─► C# 节点                                                        │
│                                                                         │
│   4. 观察节点上线                                                        │
│      ├─► Theia 节点面板: 显示 4 个节点在线                               │
│      └─► UE5: 无人机模型出现在 3D 场景中                                 │
│                                                                         │
│   5. AI 指令测试                                                         │
│      ├─► 输入: "帮我编译 C# 项目"                                        │
│      ├─► Coze 解析意图                                                  │
│      ├─► 任务分发到 CLI 节点                                             │
│      ├─► dotnet build 执行                                              │
│      ├─► 日志实时显示在日志面板                                          │
│      └─► 结果反馈: "编译成功"                                            │
│                                                                         │
│   6. 设备遥测测试                                                        │
│      ├─► 模拟无人机发送位置数据                                          │
│      ├─► Theia 节点面板更新位置信息                                      │
│      └─► UE5 无人机模型实时移动                                          │
│                                                                         │
│   7. 跨平台指令测试                                                      │
│      ├─► 从 UE5 发送: "无人机返航"                                       │
│      ├─► Node.js 路由到设备模拟器                                        │
│      └─► 模拟器响应，无人机移动到起点                                     │
│                                                                         │
└─────────────────────────────────────────────────────────────────────────┘
```

**演示视频脚本 (2-3 分钟)：**

| 时间 | 画面 | 解说 |
|------|------|------|
| 0:00 | 启动 Theia | "这是 ZHO 人机协同平台的开发视图" |
| 0:15 | 启动 UE5 | "这是 3D 态势感知视图" |
| 0:30 | 节点上线 | "各个能力节点自动注册" |
| 0:45 | AI 对话 | "通过自然语言发送任务" |
| 1:15 | 编译执行 | "后台 CLI 节点执行编译" |
| 1:30 | UE5 设备 | "无人机位置实时同步" |
| 2:00 | 跨平台指令 | "从 UE5 发送控制指令" |
| 2:30 | 总结 | "完整的人机协同闭环"

---

## 7. 时间计划

```
Week 1        Week 2        Week 3        Week 4        Week 5
────────────────────────────────────────────────────────────────────►
Sprint 1      Sprint 2      Sprint 3      Sprint 4      Sprint 5
基础框架      核心面板      能力节点      UE5 集成      AI + 联调

[██████████] [██████████] [██████████] [██████████] [██████████]
 Theia+Zenoh   UI面板       CLI+设备     UE5客户端    Coze+端到端
 +WebSocket   节点/日志/任务 模拟器+C#    3D+通信     完整演示
              
                                                      ▲
                                                      │
                                                 MVP 完成
                                                 演示+验收
```

### 并行开发建议

如果有多人参与，可以并行：

```
开发者 A (Theia):  Sprint1 ──► Sprint2 ──► Sprint5(前端)
开发者 B (节点):   Sprint1 ──► Sprint3 ──► Sprint5(联调)
开发者 C (UE5):              Sprint3 ──► Sprint4 ──► Sprint5(联调)
```

---

## 8. 风险与应对

| 风险 | 可能性 | 影响 | 应对措施 |
|------|--------|------|---------|
| Theia 学习曲线陡峭 | 高 | 中 | 先完成官方教程，参考现有扩展 |
| zenoh-ts 在 Theia 中不兼容 | 中 | 高 | 准备 REST API 回退方案 |
| Coze API 调用限制 | 中 | 中 | 本地缓存、限流保护 |
| 面板开发复杂 | 中 | 中 | 先简化 UI，逐步迭代 |
| **UE5 WebSocket 不稳定** | 中 | 高 | 使用成熟插件、添加重连机制 |
| **UE5 编译耗时长** | 高 | 中 | 增量编译、蓝图优先 |
| **UE5 与 Node.js 数据同步** | 中 | 中 | 定义清晰的 JSON 协议 |
| 时间不足 | 中 | 高 | 优先核心功能，砍掉非必需 |

---

## 8. 时间计划

```
Week 1        Week 2        Week 3        Week 4
───────────────────────────────────────────────────►
Sprint 1      Sprint 2      Sprint 3      Sprint 4
基础框架      核心面板      能力节点      AI 集成

[██████████] [██████████] [██████████] [██████████]
 Theia+Zenoh   UI面板       CLI+设备     Coze+联调
              
                                         ▲
                                         │
                                    MVP 完成
                                    演示+验收
```

---

## 9. 下一步行动

### 立即开始 (今天)

**Theia 部分：**

1. **克隆 Theia Blueprint**
   ```bash
   git clone https://github.com/eclipse-theia/theia-blueprint.git zho-ide-mvp
   cd zho-ide-mvp
   yarn
   ```

2. **验证 Theia 构建**
   ```bash
   yarn build
   yarn start:electron
   ```

3. **创建第一个自定义扩展**
   - 参考 Theia 官方文档
   - 创建 `zho-node-panel` 包

**UE5 部分：**

1. **创建 UE5 项目**
   - 打开 UE5 (推荐 5.3+)
   - 新建空白 C++ 项目: `ZhoClient`
   - 启用插件: WebSockets

2. **搭建基础场景**
   - 创建简单地形
   - 添加天空球
   - 创建 BP_UAV 蓝图 (简单立方体)

3. **实现 WebSocket 通信**
   ```cpp
   // 创建 ZhoWebSocket.h
   #include "IWebSocket.h"
   
   class FZhoWebSocket {
   public:
       void Connect(const FString& URL);
       void OnMessage(const FString& Message);
   };
   ```

### 本周目标

**Theia:**
- [ ] Theia 项目跑通
- [ ] 第一个自定义面板显示 "Hello ZHO"
- [ ] Zenoh 在 Theia 后端连接成功
- [ ] WebSocket 服务端 (端口 8081)

**UE5:**
- [ ] UE5 项目创建完成
- [ ] 基础 3D 场景搭建
- [ ] WebSocket 连接 Node.js 成功
- [ ] 收到测试消息并打印日志

---

## 10. 通信协议设计

### 10.1 Zenoh Topic 规划

```
zho/
├── device/                        # 设备相关
│   ├── {device_id}/state         # 设备状态 (Protobuf: DeviceState)
│   ├── {device_id}/telemetry     # 设备遥测 (Protobuf: DeviceTelemetry)
│   └── {device_id}/cmd           # 设备指令 (Protobuf: DeviceCommand)
│
├── node/                          # 节点相关
│   ├── registry                  # 节点注册 (Protobuf: NodeStatus)
│   └── {node_id}/heartbeat       # 心跳 (Protobuf: Heartbeat)
│
├── task/                          # 任务相关
│   ├── request                   # 任务请求 (Protobuf: TaskRequest)
│   └── {task_id}/status          # 任务状态 (Protobuf: TaskStatus)
│
└── ui/                            # UI 通知
    └── notify                    # 通知消息 (Protobuf: UINotify)

ros1/                              # ROS1 桥接 (自动映射)
├── {robot_ns}/odom               # 里程计
├── {robot_ns}/cmd_vel            # 速度指令
├── {robot_ns}/scan               # 激光雷达
└── {robot_ns}/camera/image       # 相机图像
```

### 10.2 Protobuf 消息定义 (用于 UE5)

```protobuf
// device.proto - UE5 核心消息

syntax = "proto3";
package zho;

// 设备状态 (用于 3D 渲染)
message DeviceState {
    string device_id = 1;
    
    // 位姿
    message Pose {
        double x = 1;      // 米
        double y = 2;
        double z = 3;
        float roll = 4;    // 弧度
        float pitch = 5;
        float yaw = 6;
    }
    Pose pose = 2;
    
    // 速度
    message Velocity {
        float linear_x = 1;
        float linear_y = 2;
        float angular_z = 3;
    }
    Velocity velocity = 3;
    
    // 状态
    enum State {
        UNKNOWN = 0;
        IDLE = 1;
        WORKING = 2;
        ERROR = 3;
    }
    State state = 4;
    
    float battery = 5;      // 0.0 - 1.0
    int64 timestamp = 6;    // Unix ms
}

// 设备指令 (从 UE5 发送)
message DeviceCommand {
    string device_id = 1;
    string command = 2;     // "move", "stop", "return_home"
    
    message MoveParams {
        float target_x = 1;
        float target_y = 2;
        float target_z = 3;
        float speed = 4;
    }
    MoveParams move_params = 3;
}

// 节点状态 (用于 HUD 显示)
message NodeRegistry {
    repeated NodeInfo nodes = 1;
    
    message NodeInfo {
        string node_id = 1;
        string node_name = 2;
        string node_type = 3;   // "device", "cli", "ai"
        bool online = 4;
        int64 last_heartbeat = 5;
    }
}
```

### 10.3 UE5 Zenoh 集成代码

**ZhoZenohClient.h:**
```cpp
#pragma once

#include "CoreMinimal.h"
#include "zenoh.h"  // zenoh-c 头文件

DECLARE_DELEGATE_OneParam(FOnDeviceStateReceived, const FDeviceState&);

class ZHOCLIENT_API FZhoZenohClient
{
public:
    FZhoZenohClient();
    ~FZhoZenohClient();
    
    // 连接 Zenoh Router
    bool Connect(const FString& Locator = TEXT("tcp/localhost:7447"));
    void Disconnect();
    
    // 订阅设备状态
    void SubscribeDeviceState(const FString& DeviceId);
    FOnDeviceStateReceived OnDeviceStateReceived;
    
    // 发送设备指令
    void SendDeviceCommand(const FDeviceCommand& Command);
    
private:
    z_owned_session_t Session;
    TArray<z_owned_subscriber_t> Subscribers;
    
    // Zenoh 回调
    static void OnSample(const z_sample_t* Sample, void* Context);
};
```

**使用示例:**
```cpp
// 在 GameMode 中
void AZhoGameMode::BeginPlay()
{
    Super::BeginPlay();
    
    // 连接 Zenoh
    ZenohClient = MakeUnique<FZhoZenohClient>();
    ZenohClient->Connect();
    
    // 订阅设备状态
    ZenohClient->OnDeviceStateReceived.BindUObject(
        this, &AZhoGameMode::OnDeviceStateUpdated);
    ZenohClient->SubscribeDeviceState(TEXT("uav-001"));
}

void AZhoGameMode::OnDeviceStateUpdated(const FDeviceState& State)
{
    // 更新 Actor 位置
    if (AActor* DeviceActor = FindDeviceActor(State.DeviceId))
    {
        FVector NewLocation(State.Pose.X * 100, State.Pose.Y * 100, State.Pose.Z * 100);
        DeviceActor->SetActorLocation(NewLocation);
    }
}
```

### 10.4 ROS1 消息转换

**ROS1 → Zenoh 自动桥接后的处理:**

```cpp
// 订阅 ROS1 /odom 话题 (通过 Zenoh 桥接)
ZenohClient->Subscribe(TEXT("ros1/robot1/odom"), [this](const TArray<uint8>& Data)
{
    // ROS1 nav_msgs/Odometry 消息格式
    // 需要按 ROS 序列化格式解析，或使用 rosbag 解析库
    
    // 简化方案：让 Node.js 中间层转换为统一 Protobuf
    FDeviceState State = ConvertRosOdomToDeviceState(Data);
    OnDeviceStateUpdated(State);
});
```

**推荐方案：Node.js 转换层**

```
ROS1 Topic ──► Zenoh (ros1/**) ──► Node.js 转换 ──► Zenoh (zho/**) ──► UE5
                                       │
                                       ▼
                              ROS Message → Protobuf
```

```typescript
// Node.js: ROS1 消息转换为统一 Protobuf
zenohSession.declareSubscriber("ros1/robot1/odom", (sample) => {
    // 解析 ROS nav_msgs/Odometry
    const rosOdom = parseRosOdometry(sample.payload);
    
    // 转换为 ZHO DeviceState
    const deviceState = {
        deviceId: "robot1",
        pose: {
            x: rosOdom.pose.pose.position.x,
            y: rosOdom.pose.pose.position.y,
            z: rosOdom.pose.pose.position.z,
            yaw: quaternionToYaw(rosOdom.pose.pose.orientation)
        },
        velocity: {
            linearX: rosOdom.twist.twist.linear.x,
            angularZ: rosOdom.twist.twist.angular.z
        },
        timestamp: Date.now()
    };
    
    // 发布统一格式
    const buffer = DeviceState.encode(deviceState).finish();
    zenohSession.put("zho/device/robot1/state", buffer);
});
```

---

## 11. MVP 技术栈总结

| 组件 | 技术选型 | 通信方式 |
|------|---------|---------|
| **IDE 框架** | Theia (Electron) | - |
| **中枢通信** | zenoh-ts | WebSocket → Zenoh |
| **UE5 通信** | zenoh-c/cpp | 原生 Zenoh 协议 |
| **ROS1 设备** | zenoh-plugin-ros1bridge | 自动桥接 |
| **序列化** | Protobuf | 全链路统一 |
| **C# 节点** | Zenoh REST + SSE | HTTP |
| **AI 编排** | Coze API | HTTPS |

### 数据流路径

```
ROS1 设备                    ZHO 中枢                    可视化
─────────                   ────────                   ────────

/robot1/odom ──┐
               │            ┌─────────────┐
/robot1/scan ──┼──► ros1/** │             │ zho/device/** ──► UE5 (zenoh-c)
               │            │   Node.js   │
/robot1/cmd ◄──┼──◄ ros1/** │   转换层    │ zho/node/** ───► Theia (zenoh-ts)
               │            │             │
模拟设备 ──────┘            └─────────────┘ zho/ui/** ────► Web (REST+SSE)
                                  │
                                  │ Coze API
                                  ▼
                            AI 任务编排
```

---

## 12. 下一步行动 (更新)

### 本周目标

**Theia 部分：**
- [ ] Theia Blueprint 初始化
- [ ] 第一个自定义面板
- [ ] Zenoh-TS 集成

**UE5 部分：**
- [ ] 创建 UE5 C++ 项目
- [ ] 编译 zenoh-c 库 (Windows)
- [ ] 基础 3D 场景

**ROS1 部分：**
- [ ] 下载 zenoh-plugin-ros1bridge
- [ ] 配置 ROS Master 桥接
- [ ] 验证话题转发

**Protobuf 部分：**
- [ ] 定义核心 .proto 文件
- [ ] 生成 TS/C++/C# 代码
- [ ] 编解码测试

### zenoh-c 编译 (Windows)

```powershell
# 1. 安装 Rust
winget install Rustlang.Rust.MSVC

# 2. 克隆 zenoh-c
git clone https://github.com/eclipse-zenoh/zenoh-c.git
cd zenoh-c

# 3. 构建
cargo build --release

# 4. 输出文件
# target/release/zenohc.dll
# target/release/zenohc.lib
# include/zenoh.h
```

### zenoh-plugin-ros1bridge 安装

```bash
# Ubuntu
sudo apt install zenoh-plugin-ros1bridge

# 或从源码编译
git clone https://github.com/eclipse-zenoh/zenoh-plugin-ros1.git
cd zenoh-plugin-ros1
cargo build --release
```

---

*文档版本: 1.2*  
*最后更新: 2026-01-29*
