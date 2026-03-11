# Plan 08: 前端集成与 UI 适配

> 优先级: P1 | 预估工期: 4-5 天 | 依赖: Plan 04 + Plan 05 + Plan 07
> Theia 后端角色: Zenoh → WebSocket 桥接层
> 前端: 保持 TypeScript / React，数据源从 Zenoh 消息切换

## 目标

适配前端组件以支持新架构。核心变化：**数据不再从 Theia 后端的 bt-ticker.ts 直接获取，而是从 HMTA Python 服务通过 Zenoh → Theia 后端 → WebSocket 到达前端。**

## 架构变化对前端的影响

```
旧链路: bt-ticker.ts → Emitter → WebSocket → 前端
新链路: py_trees (Python) → Zenoh → Theia 后端 subscribe → WebSocket → 前端
```

前端代码几乎不需要改业务逻辑，只需要**适配新的 WebSocket 消息格式**。

## 涉及的前端 Package

| Package | 现有功能 | 修改内容 |
|---------|---------|---------|
| `right-workflow` | BT 可视化、节点编辑面板 | 适配 Zenoh 来的 tick 快照格式 |
| `zho-task-panel` | Agent 对话面板、规划触发 | 多 Agent 进度展示 |
| `zho-node-panel` | 实体状态面板、Minimap | 新增 FSM 状态、capabilities 展示 |

## Theia 后端桥接层

**修改**: `packages/zho-core/src/node/zho-core-backend-service.ts`

原 bt-ticker 相关代码替换为 Zenoh 订阅 + WebSocket 转发：

```typescript
private async setupZenohBridge(): Promise<void> {
    // 1. BT 生成进度 → 前端
    await this.zenohClient.subscribe('zho/bt/generate/*/progress', (data, key) => {
        this.wsServer.broadcast({
            type: 'generation_progress',
            data: JSON.parse(new TextDecoder().decode(data)),
        });
    });

    // 2. BT 生成结果 → 前端 + 内部加载
    await this.zenohClient.subscribe('zho/bt/generate/*/result', (data) => {
        const result = JSON.parse(new TextDecoder().decode(data));
        this.persistLastBT(result.behavior_tree, result.task_context?.objective ?? '');
        this.wsServer.broadcast({
            type: 'bt_plan_result',
            data: { success: true, tree: result.behavior_tree },
        });
    });

    // 3. BT 执行 tick 快照 → 前端 (驱动节点高亮)
    await this.zenohClient.subscribe('zho/bt/execution/tick', (data) => {
        this.wsServer.broadcast({
            type: 'bt_tick_snapshot',
            data: JSON.parse(new TextDecoder().decode(data)),
        });
    });

    // 4. 人员指示 → 前端 (Directive 卡片)
    await this.zenohClient.subscribe('zho/directive/*', (data) => {
        this.wsServer.broadcast({
            type: 'human_directive',
            data: JSON.parse(new TextDecoder().decode(data)),
        });
    });

    // 5. 绩效分析结果 → 前端
    await this.zenohClient.subscribe('zho/bt/profiler/gantt', (data) => {
        this.wsServer.broadcast({
            type: 'profiler_gantt',
            data: JSON.parse(new TextDecoder().decode(data)),
        });
    });
    await this.zenohClient.subscribe('zho/bt/profiler/bottlenecks', (data) => {
        this.wsServer.broadcast({
            type: 'profiler_bottlenecks',
            data: JSON.parse(new TextDecoder().decode(data)),
        });
    });

    // 6. 前端人员回复 → Zenoh → HMTA Service
    // (在 WebSocket 消息路由中添加)
    // case 'human_response':
    //     this.zenohClient.publish(
    //         `zho/response/${msg.data.directive_id}`,
    //         JSON.stringify(msg.data)
    //     );
}
```

## 任务分解

### 8.1 BT 节点状态适配 (tick 快照)

**修改**: `packages/right-workflow/src/browser/bt/bt-view.tsx`

当前从 `bt_node_status_changed` 消息逐个更新节点，改为从 `bt_tick_snapshot` 批量更新：

```typescript
// 新消息格式 (来自 py_trees SnapshotPublisher):
interface BTTickSnapshot {
    tick: number;
    timestamp: number;
    root_status: string;  // SUCCESS / FAILURE / RUNNING / INVALID
    nodes: Record<string, {
        status: string;
        feedback: string | null;
        is_active: boolean;
    }>;
}

// useEffect 中处理
case 'bt_tick_snapshot':
    const snapshot = msg.data as BTTickSnapshot;
    setNodes(prev => prev.map(n => {
        const state = snapshot.nodes[n.data.name];
        if (state) {
            const btStatus = mapPyTreesStatus(state.status);
            return { ...n, data: { ...n.data, status: btStatus } };
        }
        return n;
    }));
    // 边状态更新逻辑保持不变
    break;
```

**py_trees 状态 → bt-schema 状态映射**:
| py_trees Status | bt-schema BTNodeStatus |
|----------------|----------------------|
| RUNNING | running |
| SUCCESS | success |
| FAILURE | failure |
| INVALID | idle |

### 8.2 人员指示卡片 (Human Directive UI)

**修改**: `packages/right-workflow/src/browser/bt/bt-detail-panel.tsx`

**当前状态**: HumanGate 节点只有简化的"批准/拒绝"按钮

**新设计**: 完整的 Directive 卡片，从 `human_directive` WebSocket 消息获取数据

**卡片布局**:
```
┌────────────────────────────────────────┐
│ ⚠ APPROVAL_REQUEST          紧急: 普通 │
├────────────────────────────────────────┤
│ 任务说明                                │
│ 请审批：是否批准前往爆炸物标记点进行处置    │
├────────────────────────────────────────┤
│ 态势简报                                │
│ ▸ 检测摘要: dog_1 在 Zone A 检测到...   │
│ ▸ 机器状态: dog_1 已在目标点 3m 处停止   │
│ ▸ 风险评估: 中等风险                     │
├────────────────────────────────────────┤
│ 建议动作                                │
│ 建议批准前往（传感器置信度较高...）        │
├────────────────────────────────────────┤
│ 约束提醒                                │
│ • 审批超时 (120秒) 将自动中止            │
├────────────────────────────────────────┤
│ 决策选项                                │
│ [✓ 批准前往] [有条件批准] [要求复查] [拒绝]│
│                                        │
│ 附加条件: [____________________]        │
│                        [确认提交]       │
├────────────────────────────────────────┤
│ ⏱ 倒计时: 1:45                         │
└────────────────────────────────────────┘
```

**交互逻辑**:
- 接收 `human_directive` → 显示 Directive 卡片
- 选择决策项 → 根据 `requires_input` 显示附加输入框
- 提交 → 发送 `human_response` WebSocket 消息
- Theia 后端转发到 Zenoh `zho/response/{directive_id}`
- 超时自动提交 timeout 回复

### 8.3 多 Agent 生成进度展示

**修改**: `packages/zho-task-panel/src/browser/task-panel-widget.tsx`

**数据源**: `generation_progress` WebSocket 消息（来自 Zenoh `zho/bt/generate/*/progress`）

```
┌─────────────────────────────────────┐
│ 方案生成进度                          │
│                                     │
│ ✓ 任务分解 (Task Planner)    2.1s   │
│ ● 行为树构建 (BT Builder)   进行中...│
│ ○ 约束校验 (Validator)              │
│ ○ 状态初始化 (Initializer)          │
│                                     │
│ 迭代轮次: 1/3                       │
│ [详情展开 ▸]                         │
└─────────────────────────────────────┘
```

### 8.4 BT 节点展示增强

**修改**: `packages/right-workflow/src/browser/bt/bt-node-types.tsx`

- ActionNode 显示 `intent` 字段（替代 `action`，兼容两者）
- ActionNode 显示 `entity` 字段（目标执行体）
- ConditionNode 显示 `key` 和 `expected` 值
- ParallelNode 显示 `policy` (wait_all / wait_any)

### 8.5 绩效甘特图渲染

**位置**: `packages/right-workflow/src/browser/profiler/gantt-chart.tsx` (新建)

**数据源**: `profiler_gantt` WebSocket 消息（来自 Zenoh `zho/bt/profiler/gantt`）

```
执行体        │ 0s    10s    20s    30s    40s    50s
──────────────┼────────────────────────────────────
dog_1         │ [==MOVE_TO==][===SCAN_ZONE===]
dog_2         │ [====MOVE_TO====][==SCAN==]
operator_1    │              [=APPROVE=]  [==DISPOSE==]
──────────────┼────────────────────────────────────
```

**交互**:
- 色条悬浮显示详情 (intent, duration, status)
- 点击色条高亮对应 BT 节点
- 颜色编码：绿=成功 / 红=失败 / 橙=超时 / 虚线=人工指示

### 8.6 瓶颈分析展示

**位置**: `packages/right-workflow/src/browser/profiler/bottleneck-panel.tsx` (新建)

**数据源**: `profiler_bottlenecks` WebSocket 消息

- 瓶颈列表（按严重程度排序）
- 每个瓶颈：节点名、执行体、耗时、占比、优化建议
- 健康分数仪表盘
- 与甘特图联动

### 8.7 Node Panel 适配

**修改**: `packages/zho-node-panel/src/browser/`

**新增展示**:
- 实体 `capabilities` 列表（统一命名空间标签）
- 实体 `constraints` 约束信息
- FSM 当前状态和转移历史（来自 `zho/bt/execution/tick` 中的 fsm_state）
- 贝叶斯可靠性评分和效用分数

## WebSocket 消息格式汇总 (新)

| 消息类型 | 方向 | Zenoh 来源 | 前端消费方 |
|---------|------|-----------|-----------|
| `generation_progress` | Server→Client | `zho/bt/generate/*/progress` | task-panel |
| `bt_plan_result` | Server→Client | `zho/bt/generate/*/result` | task-panel + bt-view |
| `bt_tick_snapshot` | Server→Client | `zho/bt/execution/tick` | bt-view + bt-node-types |
| `human_directive` | Server→Client | `zho/directive/*` | bt-detail-panel |
| `human_response` | Client→Server | → `zho/response/*` | (Theia 转发到 Zenoh) |
| `profiler_gantt` | Server→Client | `zho/bt/profiler/gantt` | gantt-chart |
| `profiler_bottlenecks` | Server→Client | `zho/bt/profiler/bottlenecks` | bottleneck-panel |

## 与现有功能的兼容性

| 现有功能 | 兼容策略 |
|---------|---------|
| BT 节点执行高亮动画 | 数据源切换到 `bt_tick_snapshot`，动画逻辑不变 |
| "载入上次方案" 按钮 | 保持不变（Theia 侧本地持久化） |
| 节点编辑面板 | 扩展字段 (intent, entity)，不删除现有字段 |
| Minimap 巡逻点/实体标记 | 保持不变，数据仍从 ContextIndexer 获取 |
| 规划上下文预览折叠 | 保持不变，扩展内容 |

## 可删除的 TypeScript 模块 (新架构稳定后)

| 模块 | 原因 |
|------|------|
| `bt-ticker.ts` | 替换为 py_trees |
| `bt-blackboard.ts` | 替换为 py_trees Blackboard |
| `bt-feedback-collector.ts` | 替换为 py_trees TraceCollector |
| `auto-feedback-collector.ts` | 合并到 Python TaskProfiler |
| `plan-expectation-calculator.ts` | 替换为 Python GanttGenerator |
| `dashboard-config-generator.ts` | 替换为 Python PerformanceSummary |
| `capability-serializer.ts` | 迁移到 Python (LangGraph 输入组装) |
| `bayesian-competence.ts` | 迁移到 Python |
| `utility-calculator.ts` | 迁移到 Python |
| `trigger-evaluator.ts` | 旧甘特图触发器，已废弃 |

## 验收标准

- [ ] `bt_tick_snapshot` 消息正确驱动 BT 节点高亮动画
- [ ] Directive 卡片完整展示态势简报、建议动作、决策选项、倒计时
- [ ] 人员回复通过 WebSocket → Zenoh 正确发回 HMTA Service
- [ ] 多 Agent 生成进度实时展示（含迭代轮次）
- [ ] 甘特图正确渲染，支持悬浮详情和颜色编码
- [ ] 瓶颈分析面板展示优化建议
- [ ] Node Panel 展示 FSM 状态、capabilities
- [ ] "载入上次方案" / Minimap 等现有功能正常工作
