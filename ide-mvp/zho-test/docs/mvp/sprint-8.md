# Sprint 8: DevEco/HarmonyOS 集成

> 时长：1 周 | 状态：✅ 已完成  
> 前置依赖：Sprint 5, Sprint 7

## 🎯 Sprint 目标

在 Zho IDE 中集成 HarmonyOS 开发能力，通过 CLI 调用 DevEco 工具链。

---

## 📋 任务清单

| # | 任务 | 优先级 | 工作量 | 状态 |
|---|------|--------|--------|------|
| 8.1 | HarmonyOS CLI 服务 | P0 | 0.5d | ✅ |
| 8.2 | hvigorw 编译集成 | P0 | 0.5d | ✅ |
| 8.3 | ohpm 包管理集成 | P0 | 0.5d | ✅ |
| 8.4 | hdc 设备调试集成 | P0 | 0.5d | ✅ |
| 8.5 | HarmonyOS 面板 UI | P1 | 1d | ✅ |
| 8.6 | AI 命令扩展 | P1 | 0.5d | ✅ |

---

## 📝 任务详情

### 8.1 HarmonyOS CLI 服务

**目标**: 封装 DevEco CLI 工具调用

**代码位置**: `packages/zho-harmonyos/`

```typescript
// harmonyos-cli.ts
export interface CLIResult {
    success: boolean;
    stdout: string;
    stderr: string;
    exitCode: number;
}

export class HarmonyOSCLI {
    private toolsPath: string = '';
    
    /**
     * 设置 DevEco 工具链路径
     */
    setToolsPath(path: string): void {
        this.toolsPath = path;
    }
    
    /**
     * 执行 CLI 命令
     */
    async execute(tool: string, args: string[], cwd?: string): Promise<CLIResult> {
        const toolPath = this.toolsPath ? 
            path.join(this.toolsPath, tool) : tool;
        
        return new Promise((resolve) => {
            const proc = spawn(toolPath, args, { cwd, shell: true });
            let stdout = '';
            let stderr = '';
            
            proc.stdout.on('data', (data) => { stdout += data; });
            proc.stderr.on('data', (data) => { stderr += data; });
            
            proc.on('close', (code) => {
                resolve({
                    success: code === 0,
                    stdout,
                    stderr,
                    exitCode: code || 0
                });
            });
        });
    }
}
```

**验收标准**:
- [ ] 能调用 hvigorw/ohpm/hdc 命令
- [ ] 返回执行结果和输出
- [ ] 支持配置工具路径

---

### 8.2 hvigorw 编译集成

**目标**: 集成 HarmonyOS 项目编译

```typescript
// hvigor-service.ts
export class HvigorService {
    private cli: HarmonyOSCLI;
    
    /**
     * 编译 HAP 包
     */
    async buildHap(projectPath: string, mode: 'debug' | 'release' = 'debug'): Promise<CLIResult> {
        const args = ['assembleHap'];
        if (mode === 'release') {
            args.push('--mode', 'release');
        }
        return this.cli.execute('hvigorw', args, projectPath);
    }
    
    /**
     * 编译 APP 包
     */
    async buildApp(projectPath: string): Promise<CLIResult> {
        return this.cli.execute('hvigorw', ['assembleApp'], projectPath);
    }
    
    /**
     * 清理构建产物
     */
    async clean(projectPath: string): Promise<CLIResult> {
        return this.cli.execute('hvigorw', ['clean'], projectPath);
    }
    
    /**
     * 查看可用任务
     */
    async listTasks(projectPath: string): Promise<string[]> {
        const result = await this.cli.execute('hvigorw', ['tasks'], projectPath);
        // Parse task list from output
        return result.stdout.split('\n').filter(line => line.trim());
    }
}
```

**验收标准**:
- [ ] 能编译 HAP/APP 包
- [ ] 支持 Debug/Release 模式
- [ ] 输出编译日志

---

### 8.3 ohpm 包管理集成

**目标**: 集成 HarmonyOS 包管理

```typescript
// ohpm-service.ts
export interface PackageInfo {
    name: string;
    version: string;
    description?: string;
}

export class OhpmService {
    private cli: HarmonyOSCLI;
    
    /**
     * 安装所有依赖
     */
    async install(projectPath: string): Promise<CLIResult> {
        return this.cli.execute('ohpm', ['install'], projectPath);
    }
    
    /**
     * 添加依赖
     */
    async add(projectPath: string, packageName: string): Promise<CLIResult> {
        return this.cli.execute('ohpm', ['install', packageName], projectPath);
    }
    
    /**
     * 移除依赖
     */
    async remove(projectPath: string, packageName: string): Promise<CLIResult> {
        return this.cli.execute('ohpm', ['uninstall', packageName], projectPath);
    }
    
    /**
     * 列出依赖
     */
    async list(projectPath: string): Promise<PackageInfo[]> {
        const result = await this.cli.execute('ohpm', ['list'], projectPath);
        // Parse package list
        return this.parsePackageList(result.stdout);
    }
}
```

**验收标准**:
- [ ] 能安装/卸载依赖
- [ ] 能列出项目依赖
- [ ] 输出操作日志

---

### 8.4 hdc 设备调试集成

**目标**: 集成 HarmonyOS 设备调试

```typescript
// hdc-service.ts
export interface DeviceInfo {
    id: string;
    status: 'device' | 'offline' | 'unauthorized';
    model?: string;
}

export class HdcService {
    private cli: HarmonyOSCLI;
    
    /**
     * 获取连接的设备列表
     */
    async listDevices(): Promise<DeviceInfo[]> {
        const result = await this.cli.execute('hdc', ['list', 'targets']);
        return this.parseDeviceList(result.stdout);
    }
    
    /**
     * 安装 HAP 到设备
     */
    async install(hapPath: string, deviceId?: string): Promise<CLIResult> {
        const args = deviceId ? 
            ['-t', deviceId, 'install', hapPath] :
            ['install', hapPath];
        return this.cli.execute('hdc', args);
    }
    
    /**
     * 卸载应用
     */
    async uninstall(bundleName: string, deviceId?: string): Promise<CLIResult> {
        const args = deviceId ?
            ['-t', deviceId, 'uninstall', bundleName] :
            ['uninstall', bundleName];
        return this.cli.execute('hdc', args);
    }
    
    /**
     * 启动应用
     */
    async startApp(bundleName: string, abilityName: string, deviceId?: string): Promise<CLIResult> {
        const args = deviceId ?
            ['-t', deviceId, 'shell', 'aa', 'start', '-a', abilityName, '-b', bundleName] :
            ['shell', 'aa', 'start', '-a', abilityName, '-b', bundleName];
        return this.cli.execute('hdc', args);
    }
    
    /**
     * 获取设备日志
     */
    async logcat(deviceId?: string): Promise<ChildProcess> {
        const args = deviceId ?
            ['-t', deviceId, 'hilog'] :
            ['hilog'];
        return spawn('hdc', args, { shell: true });
    }
}
```

**验收标准**:
- [ ] 能列出连接的设备
- [ ] 能安装/卸载应用
- [ ] 能查看设备日志

---

### 8.5 HarmonyOS 面板 UI

**目标**: 提供 HarmonyOS 开发界面

```typescript
// harmonyos-panel-widget.tsx
@injectable()
export class HarmonyOSPanelWidget extends ReactWidget {
    static readonly ID = 'zho-harmonyos-panel';
    static readonly LABEL = 'HarmonyOS';

    render(): React.ReactNode {
        return (
            <div className="harmonyos-panel">
                <div className="section">
                    <h4>Build</h4>
                    <button onClick={() => this.buildHap('debug')}>
                        Build HAP (Debug)
                    </button>
                    <button onClick={() => this.buildHap('release')}>
                        Build HAP (Release)
                    </button>
                    <button onClick={() => this.clean()}>Clean</button>
                </div>
                
                <div className="section">
                    <h4>Devices</h4>
                    <div className="device-list">
                        {this.devices.map(d => (
                            <div key={d.id} className="device-item">
                                <span>{d.id}</span>
                                <span className={`status ${d.status}`}>{d.status}</span>
                                <button onClick={() => this.install(d.id)}>Install</button>
                            </div>
                        ))}
                    </div>
                    <button onClick={() => this.refreshDevices()}>Refresh</button>
                </div>
                
                <div className="section">
                    <h4>Output</h4>
                    <pre className="output-log">{this.outputLog}</pre>
                </div>
            </div>
        );
    }
}
```

**验收标准**:
- [ ] 显示编译按钮
- [ ] 显示设备列表
- [ ] 显示命令输出日志

---

### 8.6 AI 命令扩展

**目标**: 支持自然语言控制 HarmonyOS 开发

**新增意图**:

| 意图 | 示例 | 动作 |
|------|------|------|
| harmony.build | "编译鸿蒙项目" | hvigorw assembleHap |
| harmony.install | "安装到设备" | hdc install |
| harmony.run | "运行应用" | hdc shell aa start |
| harmony.clean | "清理构建" | hvigorw clean |
| harmony.devices | "查看设备" | hdc list targets |

**验收标准**:
- [ ] 能用自然语言编译项目
- [ ] 能用自然语言安装应用
- [ ] 能用自然语言查看设备

---

## 📦 交付物

- `packages/zho-harmonyos/` - HarmonyOS 集成模块
  - `harmonyos-cli.ts` - CLI 封装
  - `hvigor-service.ts` - 编译服务
  - `ohpm-service.ts` - 包管理服务
  - `hdc-service.ts` - 设备调试服务
  - `harmonyos-panel-widget.tsx` - UI 面板

---

## 🎯 演示场景

1. 打开 HarmonyOS 项目
2. 点击 "Build HAP" 编译项目
3. 查看编译输出日志
4. 连接 HarmonyOS 设备
5. 点击 "Install" 安装到设备
6. 在任务中心输入 "编译鸿蒙项目"
7. AI 自动执行编译

---

## 📋 前置准备

### 安装 DevEco Studio

1. 下载: https://developer.huawei.com/consumer/cn/deveco-studio/
2. 安装并配置 SDK
3. 确保 hvigorw/ohpm/hdc 在 PATH 中

### 验证安装

```powershell
hvigorw --version
ohpm --version
hdc version
```
