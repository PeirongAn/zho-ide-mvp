# Sprint 7: Coze AI Agent 集成

> 时长：1 周 | 状态：✅ 已完成  
> 前置依赖：Sprint 5, Sprint 6

## 🎯 Sprint 目标

在 Zho IDE 中集成 AI Agent 能力，实现自然语言驱动的任务执行。

---

## 📋 任务清单

| # | 任务 | 优先级 | 工作量 | 状态 |
|---|------|--------|--------|------|
| 7.1 | AI 服务抽象层 | P0 | 0.5d | ✅ |
| 7.2 | 本地 LLM 支持 (Ollama) | P0 | 0.5d | ✅ |
| 7.3 | 意图识别增强 | P0 | 1d | ✅ |
| 7.4 | 工作流引擎 | P1 | 1d | ✅ |
| 7.5 | Agent 配置面板 | P1 | 1d | ✅ |
| 7.6 | 多轮对话上下文 | P1 | 0.5d | ✅ |

---

## 📝 任务详情

### 7.1 AI 服务抽象层

**目标**: 创建统一的 AI 服务接口，支持多种后端

**代码位置**: `packages/zho-ai/`

```typescript
// ai-service.ts
export interface AIServiceConfig {
    provider: 'ollama' | 'openai' | 'coze' | 'local';
    baseUrl?: string;
    apiKey?: string;
    model?: string;
}

export interface ChatMessage {
    role: 'system' | 'user' | 'assistant';
    content: string;
}

export interface AIService {
    chat(messages: ChatMessage[]): Promise<string>;
    parseIntent(input: string): Promise<ParsedIntent>;
    isAvailable(): Promise<boolean>;
}

export interface ParsedIntent {
    action: string;
    target?: string;
    parameters: Record<string, unknown>;
    confidence: number;
}
```

**验收标准**:
- [ ] 统一的 AIService 接口定义
- [ ] 支持配置切换不同 AI 后端
- [ ] 错误处理和降级策略

---

### 7.2 本地 LLM 支持 (Ollama)

**目标**: 集成 Ollama 本地模型，实现离线 AI 能力

**Ollama 服务**:
```typescript
// ollama-service.ts
export class OllamaService implements AIService {
    private baseUrl: string = 'http://localhost:11434';
    private model: string = 'qwen2.5:3b';

    async chat(messages: ChatMessage[]): Promise<string> {
        const response = await fetch(`${this.baseUrl}/api/chat`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                model: this.model,
                messages: messages,
                stream: false
            })
        });
        const data = await response.json();
        return data.message.content;
    }

    async parseIntent(input: string): Promise<ParsedIntent> {
        const systemPrompt = `你是一个任务解析助手。分析用户输入并返回 JSON 格式：
{
    "action": "动作名称(takeoff/land/move/compile/test/weather/time/focus)",
    "target": "目标对象",
    "parameters": {},
    "confidence": 0.0-1.0
}`;

        const response = await this.chat([
            { role: 'system', content: systemPrompt },
            { role: 'user', content: input }
        ]);

        try {
            return JSON.parse(response);
        } catch {
            return {
                action: 'unknown',
                parameters: { raw: input },
                confidence: 0
            };
        }
    }

    async isAvailable(): Promise<boolean> {
        try {
            const response = await fetch(`${this.baseUrl}/api/tags`);
            return response.ok;
        } catch {
            return false;
        }
    }
}
```

**验收标准**:
- [ ] 能连接本地 Ollama 服务
- [ ] 支持 qwen2.5 模型对话
- [ ] 意图解析返回结构化结果

---

### 7.3 意图识别增强

**目标**: 增强 AI 意图识别，支持更多命令类型

**意图类型**:

| 意图 | 示例 | 目标节点 |
|------|------|----------|
| uav.takeoff | "无人机起飞" | uav-* |
| uav.land | "降落" | uav-* |
| uav.move | "飞到 100,200,50" | uav-* |
| scene.weather | "设置天气下雨" | ue5-scene |
| scene.time | "设置傍晚" | ue5-scene |
| scene.focus | "聚焦到 UAV-001" | ue5-scene |
| dev.compile | "编译项目" | csharp-* |
| dev.test | "运行测试" | csharp-* |
| system.status | "查看节点状态" | - |
| system.help | "帮助" | - |

**实现**:
```typescript
// intent-parser.ts
export class IntentParser {
    private aiService: AIService;
    private fallbackParser: LocalIntentParser;

    async parse(input: string): Promise<ParsedIntent> {
        // 先尝试本地规则匹配（快速）
        const localResult = this.fallbackParser.parse(input);
        if (localResult.confidence > 0.8) {
            return localResult;
        }

        // 复杂意图使用 AI
        if (await this.aiService.isAvailable()) {
            return this.aiService.parseIntent(input);
        }

        return localResult;
    }
}
```

**验收标准**:
- [ ] 支持所有列出的意图类型
- [ ] 本地规则 + AI 混合解析
- [ ] 置信度评估

---

### 7.4 工作流引擎

**目标**: 支持多步骤任务编排

**工作流定义**:
```typescript
// workflow.ts
export interface WorkflowStep {
    id: string;
    action: string;
    target: string;
    parameters: Record<string, unknown>;
    condition?: string;
    onSuccess?: string;
    onFailure?: string;
}

export interface Workflow {
    id: string;
    name: string;
    steps: WorkflowStep[];
}

// 示例：巡逻任务
const patrolWorkflow: Workflow = {
    id: 'patrol-001',
    name: '区域巡逻',
    steps: [
        { id: 'step1', action: 'takeoff', target: 'uav-001', parameters: {} },
        { id: 'step2', action: 'move', target: 'uav-001', parameters: { x: 100, y: 100, z: 50 } },
        { id: 'step3', action: 'move', target: 'uav-001', parameters: { x: 200, y: 100, z: 50 } },
        { id: 'step4', action: 'move', target: 'uav-001', parameters: { x: 200, y: 200, z: 50 } },
        { id: 'step5', action: 'land', target: 'uav-001', parameters: {} }
    ]
};
```

**验收标准**:
- [ ] 工作流定义和执行
- [ ] 步骤状态跟踪
- [ ] 错误处理和回滚

---

### 7.5 Agent 配置面板

**目标**: 提供 AI 配置界面

**Widget**:
```typescript
// ai-config-widget.tsx
@injectable()
export class AIConfigWidget extends ReactWidget {
    static readonly ID = 'zho-ai-config';
    static readonly LABEL = 'AI 配置';

    render(): React.ReactNode {
        return (
            <div className="ai-config">
                <h3>AI 服务配置</h3>
                
                <div className="config-section">
                    <label>服务类型</label>
                    <select>
                        <option value="local">本地规则</option>
                        <option value="ollama">Ollama (本地)</option>
                        <option value="openai">OpenAI API</option>
                        <option value="coze">Coze API</option>
                    </select>
                </div>

                <div className="config-section">
                    <label>Ollama 地址</label>
                    <input type="text" defaultValue="http://localhost:11434" />
                </div>

                <div className="config-section">
                    <label>模型</label>
                    <select>
                        <option value="qwen2.5:3b">Qwen 2.5 3B</option>
                        <option value="llama3.2:3b">Llama 3.2 3B</option>
                        <option value="mistral:7b">Mistral 7B</option>
                    </select>
                </div>

                <button onClick={this.testConnection}>测试连接</button>
            </div>
        );
    }
}
```

**验收标准**:
- [ ] 可视化配置界面
- [ ] 支持多种 AI 服务切换
- [ ] 连接测试功能

---

### 7.6 多轮对话上下文

**目标**: 支持对话历史和上下文理解

**实现**:
```typescript
// conversation-manager.ts
export class ConversationManager {
    private history: ChatMessage[] = [];
    private maxHistory: number = 10;

    addMessage(role: 'user' | 'assistant', content: string): void {
        this.history.push({ role, content });
        if (this.history.length > this.maxHistory) {
            this.history.shift();
        }
    }

    getContext(): ChatMessage[] {
        return [
            {
                role: 'system',
                content: `你是 Zho IDE 的 AI 助手，帮助用户控制无人机、管理场景和执行开发任务。
当前在线节点: UAV-001, CSharp-Analyzer
当前时间: ${new Date().toLocaleString()}`
            },
            ...this.history
        ];
    }

    clear(): void {
        this.history = [];
    }
}
```

**验收标准**:
- [ ] 保持对话上下文
- [ ] 支持上下文相关的问答
- [ ] 历史记录管理

---

## 📦 交付物

- `packages/zho-ai/` - AI 服务模块
  - `ai-service.ts` - 服务接口
  - `ollama-service.ts` - Ollama 集成
  - `intent-parser.ts` - 意图解析
  - `workflow-engine.ts` - 工作流引擎
  - `conversation-manager.ts` - 对话管理

---

## 🎯 演示场景

1. 启动 Ollama 服务 (`ollama serve`)
2. 启动 IDE
3. 在任务中心输入 "帮我让 UAV-001 执行巡逻任务"
4. AI 自动创建巡逻工作流
5. 实时显示任务执行进度
6. UE5 场景中 UAV 按路径移动

---

## 📋 前置准备

### 安装 Ollama

```powershell
# Windows: 下载安装器
# https://ollama.com/download

# 安装后拉取模型
ollama pull qwen2.5:3b
```

### 验证 Ollama

```powershell
# 启动服务
ollama serve

# 测试
curl http://localhost:11434/api/tags
```
