# Coze Studio 集成方案

> 状态：📋 规划中  
> 创建日期：2026-02-02

## 🎯 目标

在 Zho IDE 中实现类似 Coze 的 AI Agent 开发能力，而不是调用外部 Coze API。

---

## 📊 Coze Studio 开源项目

Coze Studio 是字节跳动开源的 AI Agent 开发平台：

| 项目 | Stars | 许可证 | 说明 |
|------|-------|--------|------|
| [coze-studio](https://github.com/coze-dev/coze-studio) | 19.7k | Apache-2.0 | 完整的 Agent 开发平台 |
| [coze-loop](https://github.com/coze-dev/coze-loop) | 5.3k | - | Agent 优化/监控平台 |
| [coze-js](https://github.com/coze-dev/coze-js) | 274 | - | JavaScript SDK |
| [coze-py](https://github.com/coze-dev/coze-py) | 460 | - | Python SDK |

### 技术栈

- **后端**: Golang (基于 Hertz 框架)
- **前端**: React + TypeScript
- **架构**: 微服务 + DDD (领域驱动设计)
- **工作流引擎**: FlowGram
- **Agent 运行时**: Eino 框架

### 核心功能

- ✅ 模型服务管理 (OpenAI, Volcengine 等)
- ✅ Agent 构建、发布、管理
- ✅ 可视化工作流编排
- ✅ 插件系统
- ✅ 知识库 (RAG)
- ✅ 数据库
- ✅ Prompt 管理
- ✅ API & Chat SDK

---

## 🔧 集成方案

### 方案 A：独立部署 + API 对接

```
┌─────────────────┐     ┌─────────────────┐
│   Zho IDE       │────▶│  Coze Studio    │
│  (任务面板)      │ API │  (Docker 服务)   │
└─────────────────┘     └─────────────────┘
         │                     │
         │                     ▼
         │              ┌───────────┐
         │              │ LLM 模型   │
         │              └───────────┘
         ▼
  ┌─────────────┐
  │ Zenoh 节点   │
  │ (UAV/C#等)   │
  └─────────────┘
```

**实现步骤**:

1. 部署 Coze Studio Docker 服务
2. 在 Zho IDE 任务面板中调用 Coze Studio API
3. 将 Agent 执行结果分发到 Zenoh 节点

**优点**:
- 快速实现
- 功能完整
- 独立升级

**缺点**:
- 需要额外 Docker 资源
- 两套服务管理

---

### 方案 B：嵌入式集成

```
┌─────────────────────────────────────────────────┐
│                   Zho IDE                        │
│  ┌──────────┐  ┌──────────┐  ┌───────────────┐  │
│  │ 节点监控  │  │ 日志聚合  │  │ Coze Studio  │  │
│  └──────────┘  └──────────┘  │  (嵌入前端)    │  │
│                              └───────────────┘  │
│  ┌──────────────────────────────────────────┐   │
│  │            Coze Backend (Go)              │   │
│  │  Agent Runtime | Workflow | RAG | Plugin  │   │
│  └──────────────────────────────────────────┘   │
└─────────────────────────────────────────────────┘
```

**实现步骤**:

1. 将 Coze Studio 前端组件提取为 Theia Widget
2. 将 Coze Backend 集成到 Theia 后端（或作为 sidecar）
3. 统一认证和数据存储

**优点**:
- 一体化用户体验
- 统一管理

**缺点**:
- 开发工作量大
- 需要深度改造

---

### 方案 C：轻量级自研

```
┌─────────────────────────────────────────────────┐
│                   Zho IDE                        │
│  ┌──────────────────────────────────────────┐   │
│  │            任务中心 (增强版)               │   │
│  │  ┌─────────┐  ┌─────────┐  ┌─────────┐   │   │
│  │  │ AI 对话  │  │ 工作流   │  │ 工具调用 │   │   │
│  │  └─────────┘  └─────────┘  └─────────┘   │   │
│  └──────────────────────────────────────────┘   │
│                      │                           │
│                      ▼                           │
│  ┌──────────────────────────────────────────┐   │
│  │           LLM 适配层                      │   │
│  │  OpenAI | Claude | 通义千问 | Ollama      │   │
│  └──────────────────────────────────────────┘   │
└─────────────────────────────────────────────────┘
```

**实现步骤**:

1. 实现通用 LLM 适配层
2. 实现 Function Calling 机制
3. 实现简单的工作流引擎
4. 与 Zenoh 节点集成

**优点**:
- 完全可控
- 轻量级
- 深度定制

**缺点**:
- 功能有限
- 开发周期长

---

## 📋 推荐方案

### 短期（MVP 阶段）: 方案 A

1. 独立部署 Coze Studio
2. IDE 通过 API 调用
3. 快速验证可行性

### 中期: 方案 A + 部分 B

1. 将 Coze Studio 前端嵌入为 Theia WebView
2. 后端保持独立
3. 实现单点登录

### 长期: 方案 C

1. 基于需求自研核心功能
2. 借鉴 Coze Studio 设计
3. 深度集成 Zenoh 通信

---

## 🚀 快速体验 Coze Studio

### 环境要求

- Docker & Docker Compose
- 最低配置：2 Core、4 GB RAM

### 部署步骤

```powershell
# 1. 克隆代码
git clone https://github.com/coze-dev/coze-studio.git

# 2. 配置环境
cd coze-studio
cp ./docker/.env.example ./docker/.env

# 3. 启动服务
docker compose -f ./docker/docker-compose.yml up

# 4. 访问
# 注册账号: http://localhost:8888/sign
# 配置模型: http://localhost:8888/admin/#model-management
# 主界面:   http://localhost:8888/
```

### 首次配置

1. 注册账号
2. 配置 LLM 模型（OpenAI/通义千问等）
3. 创建第一个 Agent

---

## 📚 参考资源

- [Coze Studio GitHub](https://github.com/coze-dev/coze-studio)
- [Coze Studio Wiki](https://github.com/coze-dev/coze-studio/wiki)
- [Coze 官方文档](https://www.coze.cn/open/docs)
- [Eino 框架](https://github.com/cloudwego/eino) - Agent 运行时
- [FlowGram](https://github.com/bytedance/flowgram.ai) - 工作流引擎
- [Hertz](https://github.com/cloudwego/hertz) - Go HTTP 框架

---

## 📝 待办事项

- [ ] 体验 Coze Studio 独立部署
- [ ] 评估 API 集成可行性
- [ ] 设计 IDE 集成架构
- [ ] 制定详细实施计划
