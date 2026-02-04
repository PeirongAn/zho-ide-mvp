# Sprint 1 后续步骤

## 🚨 当前状态

**代码完成度：100%** ✅  
**依赖安装：待网络恢复** ⚠️

验证脚本结果：
- ✅ 所有代码文件已创建
- ✅ 所有配置文件已就绪
- ⚠️ npm 依赖因网络问题未安装

---

## 📋 立即待办事项

### 1. 解决网络问题并安装依赖

#### 方案 A: 配置代理

```powershell
# 设置 Git 代理
git config --global http.proxy http://127.0.0.1:7890
git config --global https.proxy http://127.0.0.1:7890

# 设置 npm 代理
npm config set proxy http://127.0.0.1:7890
npm config set https-proxy http://127.0.0.1:7890
```

#### 方案 B: 使用国内镜像

```powershell
# 使用淘宝镜像
yarn config set registry https://registry.npmmirror.com

# 或使用华为云镜像
yarn config set registry https://mirrors.huaweicloud.com/repository/npm/
```

#### 方案 C: 离线安装

如果网络始终无法解决，可以：
1. 在有网络的机器上下载依赖
2. 拷贝 `node_modules` 到当前项目
3. 或使用 `yarn pack` 打包依赖

### 2. 安装依赖

```powershell
cd d:\codes\zho-test\zho-ide-mvp

# 全局安装依赖
yarn

# 或分步安装关键包
yarn workspace zho-core add @eclipse-zenoh/zenoh-ts
yarn workspace zho-core add protobufjs
yarn workspace zho-core add ws
```

### 3. 生成 Protobuf 类型

```powershell
cd proto
.\generate.ps1
```

### 4. 构建项目

```powershell
# 构建所有扩展
yarn build:extensions

# 构建应用（开发模式）
yarn build:dev
```

### 5. 启动验证

```powershell
# 启动 Theia IDE
yarn electron start

# 在另一个终端验证 WebSocket
Test-NetConnection localhost -Port 8081
```

---

## 🧪 测试检查清单

### Theia IDE 启动测试
- [ ] IDE 正常启动
- [ ] 可以打开文件
- [ ] 可以编辑代码
- [ ] 扩展加载正常

### Zenoh 集成测试

**前提：** 需要先启动 zenohd

```bash
# 下载并启动 zenohd (可选)
# 从 https://github.com/eclipse-zenoh/zenoh 下载
zenohd
```

然后验证：
- [ ] Zenoh 客户端连接成功
- [ ] 能够发布消息
- [ ] 能够订阅消息
- [ ] 心跳消息正常

### WebSocket 服务测试

使用测试客户端连接：

```javascript
// test-ws-client.js
const WebSocket = require('ws');

const ws = new WebSocket('ws://localhost:8081');

ws.on('open', () => {
  console.log('Connected to Zho IDE');
  
  // 请求节点列表
  ws.send(JSON.stringify({ type: 'get_nodes' }));
});

ws.on('message', (data) => {
  const msg = JSON.parse(data);
  console.log('Received:', msg);
});
```

运行测试：
```powershell
node test-ws-client.js
```

验证项：
- [ ] WebSocket 服务在 8081 端口监听
- [ ] 客户端能够连接
- [ ] 能收到 welcome 消息
- [ ] 能获取节点列表
- [ ] 广播消息正常

### 节点注册测试

创建测试脚本验证：
- [ ] 节点注册功能
- [ ] 心跳更新
- [ ] 超时检测（10秒）
- [ ] 节点状态查询
- [ ] 事件触发

---

## 📚 下一个 Sprint

当 Sprint 1 验证完成后，开始 **Sprint 2: 核心面板**

### Sprint 2 主要任务：

1. **节点管理面板** (zho-node-panel)
   - 显示所有节点
   - 节点状态实时更新
   - 节点详情查看

2. **任务管理面板** (zho-task-panel)
   - 任务列表
   - 任务执行
   - 任务状态监控

3. **日志面板** (zho-log-panel)
   - 日志实时显示
   - 日志过滤
   - 日志导出

参考文档：`docs/mvp/sprint-2.md`（待创建）

---

## 🔧 可选优化

在等待网络恢复期间，可以：

### 1. 编写单元测试

```powershell
# 为每个包创建测试
mkdir packages\zho-core\test
# 编写测试文件
```

### 2. 完善文档

- API 文档
- 使用示例
- 架构图

### 3. 代码审查

- TypeScript 类型检查
- ESLint 规则
- 代码注释

### 4. 性能优化

- 减少依赖大小
- 优化启动时间
- 内存使用分析

---

## 📞 问题排查

### Q1: yarn 安装失败

```
Error: Failed to connect to github.com
```

**解决：** 参考上面的网络配置方案

### Q2: TypeScript 编译错误

```
Cannot find module '@eclipse-zenoh/zenoh-ts'
```

**解决：** 这是因为依赖未安装，安装后即可

### Q3: Theia 启动失败

```
Error: Cannot find module...
```

**解决：** 
1. 确保依赖已安装 (`yarn`)
2. 重新构建 (`yarn build:dev`)
3. 清理缓存 (`yarn clean && yarn`)

### Q4: WebSocket 端口占用

```
Error: listen EADDRINUSE :::8081
```

**解决：**
```powershell
# 查找占用进程
netstat -ano | findstr :8081

# 结束进程
taskkill /PID <PID> /F
```

---

## 📊 进度跟踪

| 阶段 | 状态 | 完成时间 |
|------|------|---------|
| 代码开发 | ✅ 完成 | 2026-01-30 |
| 依赖安装 | ⚠️ 待处理 | - |
| 构建验证 | 🔲 待执行 | - |
| 功能测试 | 🔲 待执行 | - |
| Sprint 结束 | 🔲 待完成 | - |

---

## 🎯 成功标准

Sprint 1 被认为完全成功，当：

- [x] 所有代码已编写
- [ ] 所有依赖已安装
- [ ] 项目可以成功构建
- [ ] Theia IDE 可以启动
- [ ] WebSocket 服务运行在 8081
- [ ] (可选) Zenoh 连接测试通过

**当前进度：1/6 核心步骤完成，等待网络问题解决**

---

更新时间: 2026-01-30
