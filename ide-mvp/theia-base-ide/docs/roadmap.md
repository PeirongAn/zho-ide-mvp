# ZHO 开发计划

> 从 MVP 到完整人机协同平台的渐进式开发路线

## 阶段概览

```
Phase 0          Phase 1          Phase 2          Phase 3          Phase 4
──────────────────────────────────────────────────────────────────────────────►
 技术验证         MVP (IDE雏形)     功能完善          设备+AI          产品化
 (已完成)         (进行中)
 
 ✅ 基础通信       □ Theia 框架      □ LSP 集成        □ 设备适配       □ 安全加固
 ✅ 心跳机制       □ 节点面板        □ 完整元数据      □ Coze 完善      □ 高可用
 ✅ 状态广播       □ CLI 节点        □ 绩效分析        □ 协同算法       □ 文档完善
                  □ 设备模拟        
                  □ Coze 基础       
```

---

## Phase 0: 技术验证 ✅ (已完成)

**目标**：验证 Zenoh 通信链路和基础可行性

### 已完成功能

| 功能 | 状态 | 文件 |
|------|------|------|
| Zenoh-TS 连接 | ✅ | `master.ts` |
| Protobuf 消息编解码 | ✅ | `schema.proto` |
| 进程启动管理 | ✅ | `master.ts` |
| 心跳机制设计 | ✅ | `master.ts` |
| C# REST 接收 | ✅ | C# 项目 |
| Web UI (SSE) | ✅ | `index.html` |

**结论**：技术栈验证通过，可以进入 MVP 阶段。

---

## Phase 1: MVP - IDE 雏形 (当前阶段)

> **详细计划见**: `docs/mvp-plan.md`

**目标**：构建完整的 IDE 雏形，验证整体架构可行性

### 1.1 MVP 范围

| 模块 | 功能 | 验证目标 |
|------|------|---------|
| **Theia IDE** | 桌面应用外壳 | Theia 可行性 |
| **节点面板** | 显示所有节点状态 | UI 扩展开发 |
| **任务面板** | AI 对话 + 任务列表 | 交互流程 |
| **日志面板** | 聚合所有日志 | 数据流转 |
| **CLI 节点** | dotnet build/check | 能力节点模式 |
| **设备模拟** | 模拟无人机 | 设备接入模式 |
| **Coze 集成** | 自然语言指令 | AI 编排可行性 |

### 1.2 Sprint 计划

| Sprint | 周期 | 目标 |
|--------|------|------|
| Sprint 1 | Week 1 | Theia + Zenoh 基础框架 |
| Sprint 2 | Week 2 | 三个核心面板 |
| Sprint 3 | Week 3 | CLI + 设备模拟节点 |
| Sprint 4 | Week 4 | Coze 集成 + 端到端测试 |

### 1.3 验收标准

**演示场景**：
1. 启动 ZHO IDE
2. 节点面板显示 CLI 节点、模拟设备在线
3. 输入 "编译 C# 项目"
4. Coze 解析 → 任务分发 → CLI 执行 → 结果返回
5. 观察模拟无人机遥测数据

**技术指标**：
- 启动时间 < 10 秒
- 消息延迟 < 100 ms
- 支持 5+ 节点

---

## Phase 2: 功能完善

**目标**：构建基础 IDE 框架，集成语言服务

### 2.1 Theia 项目初始化

| 任务 | 优先级 | 预计工作量 |
|------|--------|-----------|
| Theia Blueprint 搭建 | P0 | 1 天 |
| 项目结构规划 | P0 | 0.5 天 |
| 基础扩展开发环境 | P0 | 1 天 |

**目录结构：**

```
zho-ide/
├── packages/
│   ├── zho-core/                 # 核心服务
│   │   ├── src/
│   │   │   ├── zenoh/           # Zenoh 通信
│   │   │   ├── proto/           # Protobuf 定义
│   │   │   └── registry/        # 节点注册
│   │   └── package.json
│   │
│   ├── zho-lsp/                  # 语言服务
│   │   ├── src/
│   │   │   ├── csharp/          # OmniSharp
│   │   │   ├── typescript/      # TS Server
│   │   │   └── manager.ts       # LSP 管理器
│   │   └── package.json
│   │
│   ├── zho-panel/                # UI 面板
│   │   ├── src/
│   │   │   ├── node-monitor/    # 节点监控
│   │   │   ├── task-queue/      # 任务队列
│   │   │   └── log-viewer/      # 日志查看
│   │   └── package.json
│   │
│   └── zho-cli/                  # CLI 执行器
│       ├── src/
│       │   ├── dotnet.ts        # dotnet 命令
│       │   ├── hvigorw.ts       # 鸿蒙命令
│       │   └── executor.ts      # 通用执行器
│       └── package.json
│
├── browser-app/                  # 浏览器版
├── electron-app/                 # 桌面版
└── package.json
```

### 2.2 LSP 集成

| 任务 | 优先级 | 预计工作量 |
|------|--------|-----------|
| OmniSharp 下载管理 | P0 | 1 天 |
| LSP 生命周期管理 | P0 | 2 天 |
| Zenoh 能力暴露 | P0 | 1 天 |
| TS Server 集成 | P1 | 1 天 |

### 2.3 CLI 执行器

| 任务 | 优先级 | 预计工作量 |
|------|--------|-----------|
| dotnet CLI 封装 | P0 | 1 天 |
| hvigorw CLI 封装 | P1 | 1 天 |
| 输出解析器 | P0 | 1 天 |
| 错误诊断转 Protobuf | P0 | 0.5 天 |

---

## Phase 3: 设备接入与元数据管理

**目标**：支持多种设备接入，建立元数据体系

### 3.1 设备适配层

| 任务 | 优先级 | 预计工作量 |
|------|--------|-----------|
| 设备抽象接口定义 | P0 | 1 天 |
| Zenoh 设备适配器基类 | P0 | 2 天 |
| MQTT 桥接器 | P1 | 2 天 |
| ROS2 桥接器 | P2 | 3 天 |

**设备适配器接口：**

```typescript
interface DeviceAdapter {
    // 生命周期
    connect(): Promise<void>;
    disconnect(): Promise<void>;
    
    // 状态
    getState(): DeviceState;
    onStateChange(callback: (state: DeviceState) => void): void;
    
    // 控制
    sendCommand(cmd: DeviceCommand): Promise<CommandResult>;
    
    // 遥测
    getTelemetry(): DeviceTelemetry;
    onTelemetry(callback: (data: DeviceTelemetry) => void): void;
}
```

### 3.2 元数据管理系统

| 任务 | 优先级 | 预计工作量 |
|------|--------|-----------|
| 数据库 Schema 设计 | P0 | 1 天 |
| PostgreSQL 集成 | P0 | 2 天 |
| Redis 状态缓存 | P0 | 1 天 |
| 元数据 CRUD API | P0 | 2 天 |
| Neo4j 关系图谱 | P2 | 3 天 |

**数据库表设计：**

```sql
-- 人员表
CREATE TABLE persons (
    id UUID PRIMARY KEY,
    name VARCHAR(100),
    role VARCHAR(50),
    state JSONB,
    capabilities JSONB,
    created_at TIMESTAMP,
    updated_at TIMESTAMP
);

-- 设备表
CREATE TABLE devices (
    id UUID PRIMARY KEY,
    name VARCHAR(100),
    type VARCHAR(50),
    manufacturer VARCHAR(100),
    model VARCHAR(100),
    state JSONB,
    capabilities JSONB,
    created_at TIMESTAMP,
    updated_at TIMESTAMP
);

-- 任务表
CREATE TABLE tasks (
    id UUID PRIMARY KEY,
    name VARCHAR(200),
    type VARCHAR(50),
    state VARCHAR(20),
    assigned_persons UUID[],
    assigned_devices UUID[],
    started_at TIMESTAMP,
    completed_at TIMESTAMP,
    metrics JSONB
);
```

### 3.3 位置服务

| 任务 | 优先级 | 预计工作量 |
|------|--------|-----------|
| 位置数据模型 | P0 | 0.5 天 |
| 位置订阅服务 | P0 | 1 天 |
| 地图集成 (Cesium) | P1 | 3 天 |
| 轨迹记录 | P2 | 1 天 |

---

## Phase 4: AI 编排与协同分析

**目标**：集成 Coze AI，实现人机协同分析

### 4.1 Coze 集成

| 任务 | 优先级 | 预计工作量 |
|------|--------|-----------|
| Coze API 对接 | P0 | 2 天 |
| ZHO 插件开发 | P0 | 3 天 |
| 工作流模板设计 | P1 | 2 天 |
| 自然语言指令解析 | P1 | 2 天 |

**Coze 插件清单：**

| 插件名 | 功能 |
|--------|------|
| `zho_meta_query` | 查询人/机/物元数据 |
| `zho_dispatcher` | 下发任务指令 |
| `zho_status` | 获取实时状态 |
| `zho_analyzer` | 调用分析服务 |

### 4.2 人机协同算法

| 任务 | 优先级 | 预计工作量 |
|------|--------|-----------|
| 能力匹配算法 | P0 | 3 天 |
| 负载均衡算法 | P0 | 2 天 |
| 协同策略引擎 | P1 | 3 天 |
| 能力边界分析 | P1 | 2 天 |

**算法模块：**

```typescript
// 能力匹配器
class CapabilityMatcher {
    match(task: Task, resources: Resource[]): MatchResult[];
    score(task: Task, resource: Resource): number;
}

// 负载均衡器
class WorkloadBalancer {
    balance(tasks: Task[], resources: Resource[]): Assignment[];
    predict(resource: Resource, timeHorizon: number): WorkloadPrediction;
}

// 策略选择器
class StrategySelector {
    select(context: TaskContext): CollaborationStrategy;
    evaluate(strategy: CollaborationStrategy, result: TaskResult): Score;
}
```

### 4.3 绩效分析引擎

| 任务 | 优先级 | 预计工作量 |
|------|--------|-----------|
| ClickHouse 集成 | P0 | 2 天 |
| 指标采集器 | P0 | 2 天 |
| 分析计算引擎 | P0 | 3 天 |
| 仪表盘 UI | P1 | 3 天 |
| 报表导出 | P2 | 1 天 |

**指标定义：**

```typescript
interface PerformanceMetrics {
    // 效率指标
    taskCompletionTime: number;
    resourceUtilization: number;
    throughput: number;
    
    // 质量指标
    successRate: number;
    errorRate: number;
    accuracy: number;
    
    // 协同指标
    handoverCount: number;
    avgHandoverTime: number;
    syncScore: number;
}
```

---

## Phase 5: 产品化

**目标**：安全加固、高可用、文档完善

### 5.1 安全加固

| 任务 | 优先级 | 预计工作量 |
|------|--------|-----------|
| TLS 加密 | P0 | 1 天 |
| 认证系统 (OAuth) | P0 | 3 天 |
| RBAC 权限控制 | P0 | 2 天 |
| 审计日志 | P1 | 1 天 |
| 设备安全认证 | P1 | 2 天 |

### 5.2 高可用

| 任务 | 优先级 | 预计工作量 |
|------|--------|-----------|
| Zenoh 集群部署 | P0 | 2 天 |
| 数据库主从复制 | P0 | 1 天 |
| 服务健康检查 | P0 | 1 天 |
| 故障自动恢复 | P1 | 2 天 |
| 负载均衡 | P1 | 1 天 |

### 5.3 文档与测试

| 任务 | 优先级 | 预计工作量 |
|------|--------|-----------|
| API 文档 | P0 | 2 天 |
| 用户手册 | P0 | 3 天 |
| 开发者指南 | P1 | 2 天 |
| 单元测试 | P0 | 持续 |
| 集成测试 | P0 | 持续 |
| 性能测试 | P1 | 2 天 |

---

## 里程碑时间线

| 里程碑 | 目标 | 预计时间 |
|--------|------|---------|
| **M1** | MVP 完成 | ✅ 已完成 |
| **M2** | Theia 框架搭建 | +2 周 |
| **M3** | LSP + CLI 集成 | +2 周 |
| **M4** | 设备适配层完成 | +3 周 |
| **M5** | 元数据系统完成 | +2 周 |
| **M6** | Coze 集成完成 | +3 周 |
| **M7** | 协同算法完成 | +2 周 |
| **M8** | 绩效分析完成 | +2 周 |
| **M9** | Alpha 发布 | +2 周 |
| **M10** | Beta 发布 | +4 周 |
| **M11** | 正式发布 | +4 周 |

---

## 当前任务 (Next Actions)

### 本周目标

- [ ] **Theia Blueprint 初始化**
  - 克隆模板项目
  - 配置开发环境
  - 验证基础构建

- [ ] **Protobuf Schema 升级**
  - 完善设备消息定义
  - 添加元数据消息
  - 生成 TS/C# 代码

- [ ] **节点注册服务**
  - 设计注册协议
  - 实现注册/注销逻辑
  - 心跳检测增强

- [ ] **设计数据库 Schema**
  - 人员/设备/任务表
  - 元数据 JSONB 结构
  - 索引优化

---

## 技术债务

| 问题 | 影响 | 优先级 | 计划解决 |
|------|------|--------|---------|
| 无单元测试 | 质量风险 | P1 | Phase 2 |
| 硬编码路径 | 不可移植 | P1 | Phase 2 |
| 无错误重试 | 稳定性 | P2 | Phase 3 |
| 日志不完整 | 调试困难 | P2 | Phase 2 |
| 无配置管理 | 部署复杂 | P1 | Phase 2 |

---

## 风险评估

| 风险 | 可能性 | 影响 | 缓解措施 |
|------|--------|------|---------|
| Zenoh-TS 不稳定 | 中 | 高 | REST API 回退方案 |
| Theia 学习曲线 | 中 | 中 | 先用 Blueprint，渐进定制 |
| Coze API 变更 | 低 | 中 | 抽象适配层 |
| 设备协议多样 | 高 | 中 | 插件化适配器 |
| 性能瓶颈 | 中 | 高 | 早期性能测试 |
| 团队技能 | 中 | 中 | 技术培训、文档 |

---

## 资源需求

### 人员

| 角色 | 数量 | 职责 |
|------|------|------|
| 全栈开发 | 2-3 | Theia + Node.js + 前端 |
| 后端开发 | 1-2 | 数据库 + 分析引擎 |
| 算法工程师 | 1 | 协同算法 + AI |
| 测试工程师 | 1 | 测试 + 质量 |

### 基础设施

| 资源 | 用途 | 规格 |
|------|------|------|
| 开发服务器 | 开发测试 | 8核16G |
| 数据库服务器 | PG + Redis + CH | 8核32G |
| Coze 账号 | AI 编排 | 企业版 |
| 测试设备 | 设备联调 | 无人机/机器人 |

---

*文档版本: 2.0*  
*最后更新: 2026-01-29*
