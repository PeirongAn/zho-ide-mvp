# Sprint 6: UE5 深度集成

> 时长：1 周 | 状态：✅ 已完成  
> 前置依赖：Sprint 4, Sprint 5

## 🎯 Sprint 目标

在 Zho IDE 中嵌入 UE5 3D 视图，实现从 IDE 控制 UE 场景的能力。

---

## 📋 任务清单

| # | 任务 | 优先级 | 工作量 | 状态 |
|---|------|--------|--------|------|
| 6.1 | Pixel Streaming 服务部署 | P0 | 0.5d | ✅ |
| 6.2 | UE5 视图 Widget | P0 | 1d | ✅ |
| 6.3 | Remote Control API 客户端 | P0 | 1d | ✅ |
| 6.4 | 场景控制命令 | P0 | 1d | ✅ |
| 6.5 | 节点 ↔ UE5 联动 | P0 | 1d | ✅ |
| 6.6 | AI 控制 UE5 场景 | P1 | 0.5d | ✅ |

---

## 📝 任务详情

### 6.1 Pixel Streaming 服务部署

**目标**: 配置 Pixel Streaming 信令服务器

**步骤**:
1. 下载 PixelStreamingInfrastructure
2. 配置信令服务器
3. 创建启动脚本

**文件**: `scripts/start-pixel-streaming.ps1`

```powershell
# 启动 Pixel Streaming 服务
$PSRoot = "$PSScriptRoot\..\ue5-client\PixelStreaming"

# 启动信令服务器
Start-Process -FilePath "node" -ArgumentList "cirrus.js --HttpPort 8080 --StreamerPort 8888" -WorkingDirectory "$PSRoot\SignallingWebServer"

# 启动 UE5 应用
Start-Process -FilePath "$PSRoot\..\Binaries\Win64\ZhoClient.exe" -ArgumentList "-AudioMixer -PixelStreamingIP=localhost -PixelStreamingPort=8888"
```

**验收标准**:
- [ ] 浏览器访问 http://localhost:8080 看到 UE5 画面
- [ ] 支持鼠标/键盘交互

---

### 6.2 UE5 视图 Widget

**目标**: 在 IDE 中嵌入 Pixel Streaming 画面

**代码位置**: `packages/zho-ue-panel/`

**Widget 结构**:
```typescript
// ue-viewport-widget.tsx
@injectable()
export class UEViewportWidget extends ReactWidget {
    static readonly ID = 'zho-ue-viewport';
    static readonly LABEL = 'UE5 视图';

    protected streamUrl: string = 'http://localhost:8080';
    protected isConnected: boolean = false;

    render(): React.ReactNode {
        return (
            <div className="ue-viewport">
                <div className="ue-toolbar">
                    <button onClick={this.connect}>连接</button>
                    <button onClick={this.disconnect}>断开</button>
                    <span className={`status ${this.isConnected ? 'online' : 'offline'}`}>
                        {this.isConnected ? '已连接' : '未连接'}
                    </span>
                </div>
                <iframe 
                    src={this.isConnected ? this.streamUrl : 'about:blank'}
                    className="ue-stream"
                />
            </div>
        );
    }
}
```

**验收标准**:
- [ ] IDE 右侧显示 UE5 视图面板
- [ ] 点击连接后显示 3D 画面
- [ ] 支持鼠标拖拽旋转视角

---

### 6.3 Remote Control API 客户端

**目标**: 封装 UE Remote Control API 调用

**代码位置**: `packages/zho-core/src/ue/remote-control.ts`

```typescript
export class UERemoteControl {
    private baseUrl: string = 'http://localhost:30010';

    /**
     * 获取所有 Preset
     */
    async getPresets(): Promise<string[]> {
        const response = await fetch(`${this.baseUrl}/remote/presets`);
        const data = await response.json();
        return data.Presets || [];
    }

    /**
     * 调用 Preset 中的函数
     */
    async callFunction(preset: string, functionName: string, params?: object): Promise<any> {
        const response = await fetch(`${this.baseUrl}/remote/preset/${preset}/function/${functionName}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ Parameters: params || {} })
        });
        return response.json();
    }

    /**
     * 设置 Actor 属性
     */
    async setActorProperty(actorPath: string, property: string, value: any): Promise<void> {
        await fetch(`${this.baseUrl}/remote/object/property`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                ObjectPath: actorPath,
                PropertyName: property,
                PropertyValue: value
            })
        });
    }

    /**
     * 获取 Actor 属性
     */
    async getActorProperty(actorPath: string, property: string): Promise<any> {
        const response = await fetch(`${this.baseUrl}/remote/object/property`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                ObjectPath: actorPath,
                PropertyName: property,
                Access: 'READ_ACCESS'
            })
        });
        return response.json();
    }
}
```

**验收标准**:
- [ ] 能获取 UE 中的 Preset 列表
- [ ] 能调用 UE 中暴露的函数
- [ ] 能读写 Actor 属性

---

### 6.4 场景控制命令

**目标**: 从 IDE 控制 UE 场景中的对象

**实现**:

```typescript
// packages/zho-core/src/ue/scene-controller.ts
export class UESceneController {
    private remoteControl: UERemoteControl;

    /**
     * 创建 Actor
     */
    async spawnActor(className: string, location: Vector3, rotation?: Rotator): Promise<string> {
        return this.remoteControl.callFunction('ZhoPreset', 'SpawnActor', {
            ClassName: className,
            Location: location,
            Rotation: rotation || { Pitch: 0, Yaw: 0, Roll: 0 }
        });
    }

    /**
     * 移动 Actor
     */
    async moveActor(actorId: string, location: Vector3): Promise<void> {
        await this.remoteControl.callFunction('ZhoPreset', 'MoveActor', {
            ActorId: actorId,
            Location: location
        });
    }

    /**
     * 聚焦到 Actor
     */
    async focusActor(actorId: string): Promise<void> {
        await this.remoteControl.callFunction('ZhoPreset', 'FocusActor', {
            ActorId: actorId
        });
    }

    /**
     * 设置天气
     */
    async setWeather(weather: 'sunny' | 'cloudy' | 'rainy'): Promise<void> {
        await this.remoteControl.callFunction('ZhoPreset', 'SetWeather', {
            Weather: weather
        });
    }

    /**
     * 设置时间
     */
    async setTimeOfDay(hour: number): Promise<void> {
        await this.remoteControl.callFunction('ZhoPreset', 'SetTimeOfDay', {
            Hour: hour
        });
    }
}
```

**验收标准**:
- [ ] 能从 IDE 创建 UE Actor
- [ ] 能从 IDE 移动 UE Actor
- [ ] 能从 IDE 控制场景天气/时间

---

### 6.5 节点 ↔ UE5 联动

**目标**: 节点状态变化自动同步到 UE 场景

**实现**:

```typescript
// 当 UAV 节点状态更新时，同步到 UE
nodePanelService.onNodesChanged(async (nodes) => {
    for (const node of nodes) {
        if (node.nodeType === 'uav' && node.online) {
            // 更新 UE 中对应的 Actor 位置
            await sceneController.moveActor(node.nodeId, {
                X: node.position?.x || 0,
                Y: node.position?.y || 0,
                Z: node.position?.z || 0
            });
        }
    }
});
```

**验收标准**:
- [ ] UAV 模拟器位置变化实时反映在 UE 场景中
- [ ] 点击 IDE 节点列表中的节点，UE 视角聚焦到该节点
- [ ] 节点上线/离线在 UE 中有视觉反馈

---

### 6.6 AI 控制 UE5 场景

**目标**: 通过自然语言控制 UE 场景

**示例对话**:

| 用户输入 | AI 执行 |
|----------|---------|
| "把天气改成下雨" | `sceneController.setWeather('rainy')` |
| "设置时间为傍晚" | `sceneController.setTimeOfDay(18)` |
| "聚焦到 UAV-001" | `sceneController.focusActor('UAV-001')` |
| "在 (100,200,50) 创建一个标记点" | `sceneController.spawnActor('Marker', ...)` |

**验收标准**:
- [ ] 能用自然语言控制 UE 天气
- [ ] 能用自然语言控制 UE 时间
- [ ] 能用自然语言聚焦到指定设备

---

## 📦 交付物

- `packages/zho-ue-panel/` - UE 视图面板包
- `packages/zho-core/src/ue/` - UE 控制模块
- `scripts/start-pixel-streaming.ps1` - 启动脚本
- `ue5-client/Source/ZhoClient/ZhoRemotePreset.*` - UE 端 Preset

---

## 🎯 演示场景

1. 启动 IDE，连接 UE5
2. 右侧显示 3D 态势画面
3. 启动 UAV 模拟器
4. UAV 在 UE 场景中实时移动
5. 在任务中心输入 "设置天气为下雨"
6. UE 场景天气变化
7. 点击节点列表中的 UAV，UE 视角自动聚焦
