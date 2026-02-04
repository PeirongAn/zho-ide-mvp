# Sprint 10: 架构升级 - Task Scheduler + 冲突检测

> 状态：🔄 进行中  
> 开始日期：2026-02-03

---

## 🎯 Sprint 目标

实现智能任务调度器和冲突检测机制，支持多 Connector 协调执行任务。

---

## 📋 任务列表

### 10.1 Task Scheduler 核心

- [x] 创建 `packages/zho-core/src/scheduler/` 目录
- [x] 定义 `ITaskScheduler` 接口
- [x] 实现任务队列管理 (`TaskQueue`)
- [x] 实现调度策略（FIFO、优先级、轮询、负载均衡）

### 10.2 智能 IDE 选择

- [x] 实现任务类型路由规则 (ConnectorManager.selectBest)
- [x] 实现能力匹配算法 (Capability matching)
- [x] 实现负载感知选择 (connectorLoad tracking)

### 10.3 资源冲突检测

- [x] 定义冲突类型（资源、容量、依赖）
- [x] 实现 `ConflictDetector`
- [x] 实现冲突预检 (canExecuteNow)

### 10.4 冲突解决策略

- [x] 实现队列等待策略 (自动等待)
- [x] 实现任务取消策略 (cancel)
- [x] 实现任务重试策略 (retry)

### 10.5 任务状态面板

- [ ] 创建任务队列可视化组件
- [ ] 创建任务历史记录视图
- [ ] 集成到 IDE 界面

---

## 📐 接口设计

### ITaskScheduler

```typescript
interface ITaskScheduler {
    // 任务提交
    submit(task: Task): Promise<TaskHandle>;
    submitBatch(tasks: Task[]): Promise<TaskHandle[]>;
    
    // 任务控制
    cancel(taskId: string): Promise<void>;
    pause(taskId: string): Promise<void>;
    resume(taskId: string): Promise<void>;
    retry(taskId: string): Promise<void>;
    
    // 优先级调整
    setPriority(taskId: string, priority: number): void;
    
    // 调度策略
    setStrategy(strategy: SchedulingStrategy): void;
    
    // 监控
    getQueue(): QueuedTask[];
    getRunning(): Task[];
    getHistory(options?: HistoryOptions): TaskResult[];
    
    // 事件
    onTaskQueued: Event<Task>;
    onTaskStarted: Event<Task>;
    onTaskCompleted: Event<TaskResult>;
    onTaskFailed: Event<TaskResult>;
}

type SchedulingStrategy = 'fifo' | 'priority' | 'round-robin' | 'load-balance';

interface TaskHandle {
    taskId: string;
    promise: Promise<TaskResult>;
    cancel(): Promise<void>;
}

interface QueuedTask extends Task {
    queuedAt: number;
    position: number;
    estimatedWait: number;
}
```

### ConflictDetector

```typescript
interface IConflictDetector {
    // 检测冲突
    detect(task: Task, context: SchedulerContext): Conflict[];
    
    // 预检
    canExecuteNow(task: Task): { canExecute: boolean; conflicts: Conflict[] };
    
    // 等待估算
    estimateWaitTime(task: Task): number;
}

interface Conflict {
    type: 'resource' | 'time' | 'dependency' | 'capacity';
    taskId: string;
    conflictingTaskId?: string;
    resourceId?: string;
    message: string;
    resolvable: boolean;
}

interface ConflictResolver {
    resolve(conflict: Conflict, options: ResolveOptions): ResolutionResult;
}

type ResolveOptions = {
    strategy: 'wait' | 'cancel' | 'reschedule' | 'force';
    timeout?: number;
};

type ResolutionResult = {
    resolved: boolean;
    action: 'queued' | 'cancelled' | 'rescheduled' | 'forced' | 'failed';
    message?: string;
};
```

---

## 📁 文件结构

```
packages/zho-core/src/
├── scheduler/
│   ├── index.ts
│   ├── types.ts              # 类型定义
│   ├── task-scheduler.ts     # 调度器实现
│   ├── task-queue.ts         # 任务队列
│   ├── conflict-detector.ts  # 冲突检测
│   ├── conflict-resolver.ts  # 冲突解决
│   └── strategies/           # 调度策略
│       ├── fifo.ts
│       ├── priority.ts
│       └── load-balance.ts
└── ...
```

---

## ✅ 验收标准

1. 任务能正确入队和调度执行
2. 多任务并发时能正确检测冲突
3. 冲突能按策略正确解决
4. UI 能实时显示任务状态
5. 单元测试覆盖率 > 80%

---

## 📊 进度

| 任务 | 状态 | 完成时间 |
|------|:----:|----------|
| 10.1 Task Scheduler 核心 | ✅ | 2026-02-03 |
| 10.2 智能 IDE 选择 | ✅ | 2026-02-03 |
| 10.3 资源冲突检测 | ✅ | 2026-02-03 |
| 10.4 冲突解决策略 | ✅ | 2026-02-03 |
| 10.5 任务状态面板 | ⬜ | 待开发 |

## 📁 新增文件

```
packages/zho-core/src/
├── scheduler/
│   ├── index.ts              # 模块导出
│   ├── types.ts              # 类型定义
│   ├── task-queue.ts         # 任务队列
│   ├── conflict-detector.ts  # 冲突检测器
│   └── task-scheduler.ts     # 任务调度器
```
