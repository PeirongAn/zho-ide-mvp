# Sprint 5: AI 集成 + 端到端联调

> 时长：1 周 | 状态：✅ 已完成  
> 前置依赖：Sprint 2, Sprint 3, Sprint 4

## 🎯 Sprint 目标

集成 Coze AI，实现自然语言任务编排，完成端到端联调和演示准备。

---

## 📋 任务清单

| # | 任务 | 优先级 | 工作量 | 状态 |
|---|------|--------|--------|------|
| 5.1 | Coze API 对接 | P0 | 1d | ✅ |
| 5.2 | 自然语言解析 | P0 | 1d | ✅ |
| 5.3 | 任务分发逻辑 | P0 | 0.5d | ✅ |
| 5.4 | AI 对话 UI | P0 | 0.5d | ✅ |
| 5.5 | UE5 状态面板 | P1 | 1d | ✅ |
| 5.6 | 端到端联调测试 | P0 | 1d | ✅ |

---

## 📝 任务详情

### 5.1 Coze API 对接

**目标**: 集成 Coze AI API

**代码位置**: `packages/zho-task-panel/src/node/coze-service.ts`

**Coze 配置**: `configs/coze-config.json`
```json
{
    "apiKey": "YOUR_COZE_API_KEY",
    "botId": "YOUR_BOT_ID",
    "baseUrl": "https://api.coze.cn/v3"
}
```

**关键代码**: `coze-service.ts`
```typescript
import fetch from "node-fetch";

interface CozeConfig {
    apiKey: string;
    botId: string;
    baseUrl: string;
}

interface CozeMessage {
    role: "user" | "assistant";
    content: string;
}

interface CozeResponse {
    messages: CozeMessage[];
    conversationId: string;
}

export class CozeService {
    private config: CozeConfig;
    private conversationId: string | null = null;

    constructor(config: CozeConfig) {
        this.config = config;
    }

    async chat(userMessage: string): Promise<string> {
        const response = await fetch(`${this.config.baseUrl}/chat`, {
            method: "POST",
            headers: {
                "Authorization": `Bearer ${this.config.apiKey}`,
                "Content-Type": "application/json"
            },
            body: JSON.stringify({
                bot_id: this.config.botId,
                user_id: "zho-user",
                conversation_id: this.conversationId,
                stream: false,
                auto_save_history: true,
                additional_messages: [
                    {
                        role: "user",
                        content: userMessage,
                        content_type: "text"
                    }
                ]
            })
        });

        const data = await response.json() as CozeResponse;
        this.conversationId = data.conversationId;

        // 获取助手回复
        const assistantMessage = data.messages.find(m => m.role === "assistant");
        return assistantMessage?.content ?? "无法理解您的请求";
    }

    resetConversation() {
        this.conversationId = null;
    }
}
```

**验收标准**:
- [ ] Coze API 调用成功
- [ ] 支持多轮对话
- [ ] 错误处理完善

---

### 5.2 自然语言解析

**目标**: 将自然语言转换为结构化指令

**Coze Bot 配置**:

需要在 Coze 平台创建 Bot，配置以下 Prompt:

```
你是 ZHO 人机协同平台的任务调度助手。用户会用自然语言描述任务，你需要将其解析为结构化的 JSON 指令。

可用的节点和能力：
1. cli-dotnet: 执行 dotnet 命令 (build, run, test)
2. uav-001: 无人机控制 (takeoff, land, move_to, return_home)
3. csharp-analyzer: C# 代码分析

输出格式：
{
    "intent": "编译/控制无人机/分析代码/其他",
    "targetNode": "节点ID",
    "command": "具体命令",
    "params": { ... }
}

示例：
用户: "帮我编译 C# 项目"
输出: {"intent":"编译","targetNode":"cli-dotnet","command":"build","params":{"project":"ConsoleApp1"}}

用户: "让无人机飞到 10,20 的位置"
输出: {"intent":"控制无人机","targetNode":"uav-001","command":"move_to","params":{"x":10,"y":20}}
```

**解析逻辑**: `task-parser.ts`
```typescript
export interface ParsedTask {
    intent: string;
    targetNode: string;
    command: string;
    params: Record<string, any>;
}

export class TaskParser {
    private cozeService: CozeService;

    constructor(cozeService: CozeService) {
        this.cozeService = cozeService;
    }

    async parse(userInput: string): Promise<ParsedTask | null> {
        const response = await this.cozeService.chat(userInput);
        
        try {
            // 从回复中提取 JSON
            const jsonMatch = response.match(/\{[\s\S]*\}/);
            if (jsonMatch) {
                return JSON.parse(jsonMatch[0]) as ParsedTask;
            }
        } catch (e) {
            console.error("解析失败:", e);
        }
        
        return null;
    }
}
```

**验收标准**:
- [ ] 自然语言正确解析为 JSON
- [ ] 支持常见任务类型
- [ ] 解析失败有友好提示

---

### 5.3 任务分发逻辑

**目标**: 将解析后的指令发送到目标节点

**任务分发器**: `task-dispatcher.ts`
```typescript
import { ZenohClient } from "@zho/core";
import { ParsedTask } from "./task-parser";

export interface TaskResult {
    taskId: string;
    success: boolean;
    message: string;
    data?: any;
}

export class TaskDispatcher {
    private zenoh: ZenohClient;
    private pendingTasks: Map<string, (result: TaskResult) => void> = new Map();

    constructor(zenoh: ZenohClient) {
        this.zenoh = zenoh;
        this.subscribeResults();
    }

    async dispatch(task: ParsedTask): Promise<TaskResult> {
        const taskId = `task-${Date.now()}`;
        
        // 发送到目标节点
        const topic = `zho/node/${task.targetNode}/cmd`;
        const payload = {
            taskId,
            command: task.command,
            params: task.params
        };
        
        await this.zenoh.publish(topic, JSON.stringify(payload));
        
        // 等待结果
        return new Promise((resolve) => {
            this.pendingTasks.set(taskId, resolve);
            
            // 超时处理
            setTimeout(() => {
                if (this.pendingTasks.has(taskId)) {
                    this.pendingTasks.delete(taskId);
                    resolve({
                        taskId,
                        success: false,
                        message: "任务超时"
                    });
                }
            }, 30000);
        });
    }

    private subscribeResults() {
        this.zenoh.subscribe("zho/task/*/result", (data) => {
            const result = JSON.parse(data.toString()) as TaskResult;
            const callback = this.pendingTasks.get(result.taskId);
            if (callback) {
                this.pendingTasks.delete(result.taskId);
                callback(result);
            }
        });
    }
}
```

**验收标准**:
- [ ] 指令正确发送到节点
- [ ] 结果回调正常
- [ ] 超时处理完善

---

### 5.4 AI 对话 UI

**目标**: 完善任务面板的对话界面

**组件**: `coze-chat.tsx`
```tsx
import * as React from "react";
import { useState, useRef, useEffect } from "react";

interface Message {
    role: "user" | "assistant";
    content: string;
    timestamp: number;
}

interface CozeChatProps {
    onSend: (message: string) => Promise<string>;
}

export const CozeChat: React.FC<CozeChatProps> = ({ onSend }) => {
    const [messages, setMessages] = useState<Message[]>([]);
    const [input, setInput] = useState("");
    const [loading, setLoading] = useState(false);
    const messagesEndRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
    }, [messages]);

    const handleSend = async () => {
        if (!input.trim() || loading) return;

        const userMessage: Message = {
            role: "user",
            content: input,
            timestamp: Date.now()
        };
        setMessages(prev => [...prev, userMessage]);
        setInput("");
        setLoading(true);

        try {
            const response = await onSend(input);
            const assistantMessage: Message = {
                role: "assistant",
                content: response,
                timestamp: Date.now()
            };
            setMessages(prev => [...prev, assistantMessage]);
        } catch (e) {
            setMessages(prev => [...prev, {
                role: "assistant",
                content: "抱歉，处理请求时出错了。",
                timestamp: Date.now()
            }]);
        } finally {
            setLoading(false);
        }
    };

    return (
        <div className="coze-chat">
            <div className="chat-messages">
                {messages.map((msg, i) => (
                    <div key={i} className={`message ${msg.role}`}>
                        <span className="content">{msg.content}</span>
                        <span className="time">
                            {new Date(msg.timestamp).toLocaleTimeString()}
                        </span>
                    </div>
                ))}
                {loading && (
                    <div className="message assistant loading">
                        <span className="dots">...</span>
                    </div>
                )}
                <div ref={messagesEndRef} />
            </div>
            <div className="chat-input">
                <input
                    value={input}
                    onChange={e => setInput(e.target.value)}
                    onKeyPress={e => e.key === "Enter" && handleSend()}
                    placeholder="输入任务指令..."
                    disabled={loading}
                />
                <button onClick={handleSend} disabled={loading}>
                    发送
                </button>
            </div>
        </div>
    );
};
```

**样式**:
```css
.coze-chat {
    display: flex;
    flex-direction: column;
    height: 100%;
}

.chat-messages {
    flex: 1;
    overflow-y: auto;
    padding: 10px;
}

.message {
    margin-bottom: 10px;
    padding: 8px 12px;
    border-radius: 8px;
    max-width: 80%;
}

.message.user {
    background: var(--theia-button-background);
    color: var(--theia-button-foreground);
    margin-left: auto;
}

.message.assistant {
    background: var(--theia-editor-background);
    border: 1px solid var(--theia-border-color);
}

.chat-input {
    display: flex;
    padding: 10px;
    border-top: 1px solid var(--theia-border-color);
}

.chat-input input {
    flex: 1;
    padding: 8px;
    margin-right: 8px;
}
```

**验收标准**:
- [ ] 对话界面美观
- [ ] 消息自动滚动
- [ ] 加载状态显示

---

### 5.5 UE5 状态面板

**目标**: 在 UE5 中显示节点状态 HUD

**Widget 蓝图**: `WBP_StatusPanel.uasset`

**C++ 支持**: `StatusPanelWidget.h`
```cpp
#pragma once

#include "CoreMinimal.h"
#include "Blueprint/UserWidget.h"
#include "StatusPanelWidget.generated.h"

USTRUCT(BlueprintType)
struct FNodeStatusInfo
{
    GENERATED_BODY()
    
    UPROPERTY(BlueprintReadWrite)
    FString NodeId;
    
    UPROPERTY(BlueprintReadWrite)
    FString NodeType;
    
    UPROPERTY(BlueprintReadWrite)
    bool bOnline;
};

UCLASS()
class ZHOCLIENT_API UStatusPanelWidget : public UUserWidget
{
    GENERATED_BODY()
    
public:
    UFUNCTION(BlueprintCallable)
    void UpdateNodeList(const TArray<FNodeStatusInfo>& Nodes);
    
    UFUNCTION(BlueprintImplementableEvent)
    void OnNodeListUpdated();
    
protected:
    UPROPERTY(BlueprintReadOnly)
    TArray<FNodeStatusInfo> NodeList;
};
```

**UMG 设计**:
- 半透明背景面板
- 节点列表 (ScrollBox)
- 每个节点显示: 状态点 + ID + 类型
- 在线/离线状态颜色区分

**验收标准**:
- [ ] HUD 面板显示
- [ ] 节点状态实时更新
- [ ] 不遮挡 3D 场景

---

### 5.6 端到端联调测试

**目标**: 验证完整系统协同工作

**完整启动流程**:

```bash
# 1. 启动 Zenoh Router
zenohd --config zenoh-config.json5

# 2. 启动 Theia IDE
cd zho-ide-mvp && yarn start:electron

# 3. 启动外部节点
cd external-nodes/device-simulator && yarn start
cd external-nodes/csharp-node && dotnet run
cd packages/zho-cli && yarn start

# 4. 启动 UE5
# 打开 ZhoClient.uproject，点击 Play
```

**测试场景**:

| # | 场景 | 操作 | 预期结果 |
|---|------|------|---------|
| 1 | 启动系统 | 按顺序启动所有组件 | 全部正常启动 |
| 2 | 节点发现 | 观察 Theia 节点面板 | 显示 4 个节点在线 |
| 3 | UE5 设备显示 | 观察 UE5 场景 | 无人机模型出现 |
| 4 | AI 编译任务 | 输入"编译项目" | dotnet build 执行成功 |
| 5 | AI 无人机控制 | 输入"无人机飞到 10,20" | UE5 中无人机移动 |
| 6 | 日志聚合 | 观察日志面板 | 显示所有节点日志 |
| 7 | 状态同步 | 对比 Theia 和 UE5 | 状态一致 |
| 8 | 长时间运行 | 运行 1 小时 | 无崩溃无内存泄漏 |

**性能指标**:

| 指标 | 目标 | 测试方法 |
|------|------|---------|
| Theia 启动时间 | < 10s | 计时 |
| UE5 启动时间 | < 30s | 计时 |
| Zenoh 消息延迟 | < 100ms | 时间戳对比 |
| UE5 更新延迟 | < 200ms | 时间戳对比 |
| UE5 帧率 | > 30 FPS | stat fps |
| Theia 内存 | < 500 MB | 任务管理器 |

**验收标准**:
- [ ] 所有测试场景通过
- [ ] 性能指标达标
- [ ] 录制演示视频

---

## 🎁 Sprint 交付物

- [ ] Coze AI 集成完成
- [ ] 自然语言指令 → 任务执行
- [ ] UE5 状态面板
- [ ] 端到端演示视频
- [ ] MVP 验收报告

---

## 📽️ 演示流程

**时长**: 2-3 分钟

| 时间 | 画面 | 解说 |
|------|------|------|
| 0:00 | 启动 Theia | "这是 ZHO 人机协同平台的开发视图" |
| 0:15 | 启动 UE5 | "这是 3D 态势感知视图" |
| 0:30 | 节点上线 | "各个能力节点自动注册" |
| 0:45 | AI 对话 | "通过自然语言发送任务" |
| 1:15 | 编译执行 | "后台 CLI 节点执行编译" |
| 1:30 | UE5 设备 | "无人机位置实时同步" |
| 2:00 | 跨平台指令 | "从 UE5 发送控制指令" |
| 2:30 | 总结 | "完整的人机协同闭环" |

---

## 📊 技术验证总结

Sprint 5 完成后，以下技术问题应得到验证：

- [ ] Theia 自定义 IDE 可行？
- [ ] zenoh-ts 在 Theia 中稳定？
- [ ] 设备模拟器通信正常？
- [ ] Coze AI 响应及时？
- [ ] UE5 集成顺畅？
- [ ] 端到端延迟可接受？

---

## 🔗 依赖关系

```
Sprint 2 (任务面板 UI)
    │
Sprint 3 (能力节点)
    │
Sprint 4 (UE5)
    │
    ▼
Sprint 5 (AI + 联调) ──► MVP 完成
```

---

*更新时间: 2026-01-30*
