# zho-core

Zenoh 通信核心包，提供 IDE 与外部节点的通信能力。

## 功能

- **Zenoh 集成**: 基于 zenoh-ts 的 Pub/Sub 通信
- **Protobuf 序列化**: 消息序列化/反序列化
- **节点注册**: 节点发现和管理
- **WebSocket 服务**: 为 UE5 提供 WebSocket 接口

## 依赖安装

### 遇到网络问题？

如果 `yarn add @eclipse-zenoh/zenoh-ts` 失败并提示无法连接到 GitHub，请尝试：

#### 方法 1: 配置 Git 代理

```powershell
# 如果你使用代理（例如 HTTP 代理在 7890 端口）
git config --global http.proxy http://127.0.0.1:7890
git config --global https.proxy http://127.0.0.1:7890

# 然后重新安装
yarn workspace zho-core add @eclipse-zenoh/zenoh-ts
```

#### 方法 2: 使用国内镜像

```powershell
# 设置 npm 镜像
yarn config set registry https://registry.npmmirror.com

# 重新安装
yarn workspace zho-core add @eclipse-zenoh/zenoh-ts
```

#### 方法 3: 手动安装依赖

如果自动安装仍然失败，你可以：

1. 手动下载 zenoh-ts 包
2. 或者等待网络环境改善后再安装
3. 代码框架已经创建，可以先进行其他开发工作

## 使用示例

```typescript
import { ZenohClient } from 'zho-core/zenoh';

const client = new ZenohClient();

// 连接
await client.connect('ws://localhost:10000');

// 发布消息
const data = new TextEncoder().encode('Hello Zenoh');
await client.publish('zho/hello', data);

// 订阅消息
await client.subscribe('zho/**', (data) => {
  const message = new TextDecoder().decode(data);
  console.log('Received:', message);
});
```

## 目录结构

```
src/
├── zenoh/       # Zenoh 客户端
├── proto/       # Protobuf 定义
├── registry/    # 节点注册服务
├── websocket/   # WebSocket 服务
└── node/        # Theia 后端模块
```
