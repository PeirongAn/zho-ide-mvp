实现“无感化集成”的关键在于将 Rider 从一个“图形软件”降级为你的**“ headless 语言服务节点”**。在 Windows 环境下，我们可以通过进程启动参数和简单的脚本技巧实现这一效果。

以下是实现“隐身集成”的 MVP 增强方案：

---

### 一、 核心技术：Windows 静默启动 Rider

你可以利用 PowerShell 的窗口样式参数，在 `master.ts` 中通过 `spawn` 启动 Rider 时强制其最小化或隐藏窗口。

**修改后的启动代码：**

```typescript
import { spawn } from 'child_process';

// 方案 A：最小化启动 (用户几乎无感知)
const riderPath = "E:\\Program Files\\JetBrains\\JetBrains Rider 2025.3.1\\bin\\rider64.exe";
const hideCmd = `Start-Process -FilePath "${riderPath}" -ArgumentList "." -WindowStyle Minimized`;

spawn("powershell.exe", [hideCmd], { shell: true });

// 方案 B：命令行静默调用 (真正的不见人影)
// 利用 Rider 提供的命令行检查器或编译器执行特定任务
const silentBuild = `"${riderPath}" build "E:\\path\\to\\project.sln" --no-build`;
// 这种调用方式不会弹出 Rider 主窗口，只会在后台消耗资源计算并返回结果。

```

---

### 二、 深度逻辑：UI 劫持与日志重定向

为了不让用户看 Rider 的控制台，你需要把 Rider 的输出“偷”出来，通过 Zenoh 喂给你的 UE/HTML 界面。

1. **Node.js 中枢 (拦截者)**：
* 在 `spawn` 模式下，监听 `riderProcess.stdout` 和 `stderr`。
* 将每一行输出封装进 `SystemTelemetry` 协议中的 `log_stream` 字段。


2. **UE5 终端 (展现者)**：
* HTML 界面订阅 `zho/system/telemetry`。
* 在一个带有滚动条的黑框（Terminal UI）中显示这些日志，并打上 `[Compute-Node-Rider]` 的标签。


3. **效果**：用户以为是 ZHO 在编译，实际上后台的 Rider 正在默默流汗。

---

### 三、 MVP 终极协议总表 (`schema.proto`)

这份协议将确保你的架构不仅能通信，还能像真正的 IDE 一样进行复杂的级联调度。

```proto
syntax = "proto3";
package zho;

// 1. 统一指令契约
message ZhoCommand {
    string request_id = 1;
    enum Action {
        SILENT_CHECK = 0;   // 静默代码检查
        BACKGROUND_BUILD = 1; // 后台编译
        HOT_RELOAD = 2;      // 热重载至硬件
    }
    Action action = 2;
    string file_path = 3;   // 需要处理的文件
}

// 2. 节点发现与管理
message NodeStatus {
    string node_id = 1;      // 如 "Rider-Engine-01"
    bool is_headless = 2;    // 是否为隐身模式
    float memory_usage = 3;  // 监控重型 IDE 的占用
}

// 3. 实时态势感知（给 UE 渲染用）
message SystemTelemetry {
    string source = 1;
    string log_line = 2;     // 转发的控制台输出
    DevicePose hardware = 3; // 真实的硬件坐标
}

message DevicePose {
    float x = 1; float y = 2; float z = 3;
    float yaw = 4;
}

```

---

### 四、 如何验证“无感化”成功？

按照以下链路进行最后一次 MVP 闭环：

1. **操作**：你在 UE 界面点击“分析代码”按钮。
2. **触发**：UE 网页通过 `zenoh-ts` 发送 `action: SILENT_CHECK`。
3. **执行**：Node.js 接收后，在后台调用 Rider 的命令行工具对当前文件进行扫描。
4. **回传**：Rider 的扫描结果（如：第 15 行有语法错误）被 Node.js 捕获，转成 Protobuf 发给 UE。
5. **反馈**：UE 界面弹出一个精致的提示框：“智能建议：建议修改第 15 行逻辑”。

**你不需要看 Rider 界面，但你享受了 Rider 的所有能力。这就是你 IDE 的真正形态。**

---

**下一步建议：**
既然你已经跑通了 C# 和 TS 的通信，建议你把这份 `schema.proto` 重新编译进你的两个工程中。**需要我为你提供一份能在 Node.js 中捕获 Rider 命令行输出并转传给 Zenoh 的具体脚本段吗？** 这将解决你“看不到输出”的痛点。