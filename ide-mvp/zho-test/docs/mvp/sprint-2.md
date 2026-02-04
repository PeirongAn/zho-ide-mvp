# Sprint 2: 核心面板

> 时长：1 周 | 状态：✅ 已完成  
> 前置依赖：Sprint 1

## 🎯 Sprint 目标

开发 Theia 自定义面板：节点监控、日志聚合、任务面板。

---

## 📋 任务清单

| # | 任务 | 优先级 | 工作量 | 状态 |
|---|------|--------|--------|------|
| 2.1 | zho-node-panel: 基础 UI | P0 | 1d | ✅ |
| 2.2 | zho-node-panel: 状态展示 | P0 | 1d | ✅ |
| 2.3 | zho-log-panel: 基础 UI | P0 | 0.5d | ✅ |
| 2.4 | zho-log-panel: 日志聚合 | P0 | 1d | ✅ |
| 2.5 | zho-task-panel: 基础 UI | P0 | 1d | ✅ |
| 2.6 | 面板集成测试 | P0 | 0.5d | ✅ |

---

## 📝 任务详情

### 2.1 zho-node-panel: 基础 UI

**目标**: 创建节点监控面板的 Theia 扩展

**目录结构**:
```
packages/zho-node-panel/
├── src/
│   ├── browser/
│   │   ├── node-panel-widget.tsx
│   │   ├── node-panel-contribution.ts
│   │   ├── node-panel-frontend-module.ts
│   │   └── style.css
│   └── common/
│       └── protocol.ts
└── package.json
```

**关键代码**: `node-panel-widget.tsx`
```tsx
import * as React from "react";
import { ReactWidget } from "@theia/core/lib/browser";

export class NodePanelWidget extends ReactWidget {
    static readonly ID = "zho-node-panel";
    static readonly LABEL = "节点监控";

    protected render(): React.ReactNode {
        return (
            <div className="node-panel">
                <h3>在线节点</h3>
                <div className="node-list">
                    {/* 节点列表将在 2.2 实现 */}
                </div>
            </div>
        );
    }
}
```

**Theia 贡献点**: `node-panel-contribution.ts`
```typescript
import { injectable } from "@theia/core/shared/inversify";
import { AbstractViewContribution } from "@theia/core/lib/browser";
import { NodePanelWidget } from "./node-panel-widget";

@injectable()
export class NodePanelContribution extends AbstractViewContribution<NodePanelWidget> {
    constructor() {
        super({
            widgetId: NodePanelWidget.ID,
            widgetName: NodePanelWidget.LABEL,
            defaultWidgetOptions: { area: "right" },
            toggleCommandId: "nodePanelToggle"
        });
    }
}
```

**验收标准**:
- [ ] 面板可在 Theia 右侧区域显示
- [ ] 有基础的标题和容器

---

### 2.2 zho-node-panel: 状态展示

**目标**: 展示所有节点的实时状态

**UI 组件**: `node-list.tsx`
```tsx
interface NodeItemProps {
    node: NodeInfo;
}

const NodeItem: React.FC<NodeItemProps> = ({ node }) => (
    <div className={`node-item ${node.online ? "online" : "offline"}`}>
        <span className="status-dot" />
        <span className="node-name">{node.nodeId}</span>
        <span className="node-type">{node.nodeType}</span>
        <span className="heartbeat">
            {formatTime(node.lastHeartbeat)}
        </span>
    </div>
);

export const NodeList: React.FC<{ nodes: NodeInfo[] }> = ({ nodes }) => (
    <div className="node-list">
        {nodes.map(node => (
            <NodeItem key={node.nodeId} node={node} />
        ))}
    </div>
);
```

**样式**: `style.css`
```css
.node-panel {
    padding: 10px;
    font-family: var(--theia-ui-font-family);
}

.node-item {
    display: flex;
    align-items: center;
    padding: 8px;
    border-bottom: 1px solid var(--theia-border-color);
}

.status-dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    margin-right: 8px;
}

.node-item.online .status-dot {
    background: #4caf50;
}

.node-item.offline .status-dot {
    background: #f44336;
}
```

**验收标准**:
- [ ] 显示所有注册节点
- [ ] 在线/离线状态可视化
- [ ] 心跳时间实时更新

---

### 2.3 zho-log-panel: 基础 UI

**目标**: 创建日志聚合面板

**目录结构**:
```
packages/zho-log-panel/
├── src/
│   └── browser/
│       ├── log-panel-widget.tsx
│       ├── log-panel-contribution.ts
│       └── style.css
└── package.json
```

**关键代码**: `log-panel-widget.tsx`
```tsx
export class LogPanelWidget extends ReactWidget {
    static readonly ID = "zho-log-panel";
    static readonly LABEL = "聚合日志";

    protected render(): React.ReactNode {
        return (
            <div className="log-panel">
                <div className="log-toolbar">
                    <select className="node-filter">
                        <option value="all">全部节点</option>
                    </select>
                    <select className="level-filter">
                        <option value="all">全部级别</option>
                        <option value="error">错误</option>
                        <option value="warn">警告</option>
                        <option value="info">信息</option>
                    </select>
                </div>
                <div className="log-content">
                    {/* 日志列表 */}
                </div>
            </div>
        );
    }
}
```

**验收标准**:
- [ ] 面板可在 Theia 底部区域显示
- [ ] 有过滤器下拉框
- [ ] 有日志内容区域

---

### 2.4 zho-log-panel: 日志聚合

**目标**: 从所有节点收集并展示日志

**日志聚合器**: `log-aggregator.ts`
```typescript
export interface LogEntry {
    timestamp: number;
    nodeId: string;
    level: "info" | "warn" | "error" | "debug";
    message: string;
}

export class LogAggregator {
    private logs: LogEntry[] = [];
    private maxLogs = 1000;
    private listeners: Set<(log: LogEntry) => void> = new Set();

    addLog(entry: LogEntry) {
        this.logs.push(entry);
        if (this.logs.length > this.maxLogs) {
            this.logs.shift();
        }
        this.notifyListeners(entry);
    }

    getLogs(filter?: { nodeId?: string; level?: string }): LogEntry[] {
        return this.logs.filter(log => {
            if (filter?.nodeId && log.nodeId !== filter.nodeId) return false;
            if (filter?.level && log.level !== filter.level) return false;
            return true;
        });
    }

    subscribe(callback: (log: LogEntry) => void) {
        this.listeners.add(callback);
        return () => this.listeners.delete(callback);
    }

    private notifyListeners(entry: LogEntry) {
        for (const listener of this.listeners) {
            listener(entry);
        }
    }
}
```

**Zenoh 订阅**: 
```typescript
// 订阅所有节点的日志
zenohClient.subscribe("zho/node/*/log", (data) => {
    const logEntry = LogEntry.decode(data);
    logAggregator.addLog(logEntry);
});
```

**验收标准**:
- [ ] 实时显示所有节点日志
- [ ] 支持按节点过滤
- [ ] 支持按级别过滤
- [ ] 自动滚动到最新

---

### 2.5 zho-task-panel: 基础 UI

**目标**: 创建任务面板 (AI 对话框架)

**目录结构**:
```
packages/zho-task-panel/
├── src/
│   ├── browser/
│   │   ├── task-panel-widget.tsx
│   │   ├── coze-chat.tsx
│   │   ├── task-list.tsx
│   │   └── style.css
│   └── node/
│       └── coze-service.ts
└── package.json
```

**关键代码**: `task-panel-widget.tsx`
```tsx
export class TaskPanelWidget extends ReactWidget {
    static readonly ID = "zho-task-panel";
    static readonly LABEL = "任务中心";

    protected render(): React.ReactNode {
        return (
            <div className="task-panel">
                <div className="chat-section">
                    <h4>AI 助手</h4>
                    <div className="chat-messages">
                        {/* 聊天消息 */}
                    </div>
                    <div className="chat-input">
                        <input placeholder="输入任务指令..." />
                        <button>发送</button>
                    </div>
                </div>
                <div className="task-list-section">
                    <h4>任务队列</h4>
                    <div className="task-list">
                        {/* 任务列表 */}
                    </div>
                </div>
            </div>
        );
    }
}
```

**验收标准**:
- [ ] 面板可在 Theia 右侧或底部显示
- [ ] 有 AI 对话输入框
- [ ] 有任务列表区域

---

### 2.6 面板集成测试

**目标**: 验证所有面板协同工作

**测试场景**:

1. **启动 IDE**
   - 所有面板加载成功
   - 布局正确

2. **节点上线**
   - 节点面板显示新节点
   - 日志面板收到注册日志

3. **发送日志**
   - 节点发送日志消息
   - 日志面板实时显示

4. **模拟任务**
   - 在任务面板输入文本
   - 任务列表更新

**验收标准**:
- [ ] 三个面板同时显示无冲突
- [ ] 数据在面板间正确流转
- [ ] UI 响应及时 (< 100ms)

---

## 🎁 Sprint 交付物

- [ ] 节点监控面板（显示在线节点）
- [ ] 日志聚合面板（显示所有节点日志）
- [ ] 任务面板框架（AI 对话 UI）

---

## 📊 技术验证点

本 Sprint 需要验证：

- [ ] Theia 自定义面板开发复杂度如何？
- [ ] React 在 Theia Widget 中的集成是否顺畅？
- [ ] 多面板数据同步方案是否可行？

---

## 🔗 依赖关系

```
Sprint 1 (zho-core)
    │
    ▼
Sprint 2 (核心面板) ──► Sprint 5 (AI 集成)
```

---

*更新时间: 2026-01-30*
