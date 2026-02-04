# Protobuf 消息定义

## 使用方法

### 生成 TypeScript 类型

```powershell
cd proto
.\generate.ps1
```

或者使用 Bash（如果在 WSL 或 Git Bash 中）：

```bash
cd proto
chmod +x generate.sh
./generate.sh
```

### 在代码中使用

```typescript
import { zho } from 'zho-core/proto/schema';

// 创建心跳消息
const heartbeat = zho.Heartbeat.create({
  node_id: 'node-1',
  timestamp: Date.now()
});

// 编码为二进制
const buffer = zho.Heartbeat.encode(heartbeat).finish();

// 解码
const decoded = zho.Heartbeat.decode(buffer);
```

## 消息类型

### 基础消息

- **Heartbeat**: 节点心跳
- **NodeStatus**: 节点状态
- **UINotify**: UI 通知消息
- **LogMessage**: 日志消息

### 节点管理

- **RegisterRequest**: 节点注册请求
- **RegisterResponse**: 节点注册响应
- **NodeListRequest**: 节点列表请求
- **NodeListResponse**: 节点列表响应

### 任务管理

- **TaskInfo**: 任务信息
- **TaskExecuteRequest**: 任务执行请求
- **TaskExecuteResponse**: 任务执行响应
- **TaskState**: 任务状态枚举

## 依赖

```powershell
yarn add protobufjs
yarn add -D protobufjs-cli
```
