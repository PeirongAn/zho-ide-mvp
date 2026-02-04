# DevEco Studio 集成方案

> 状态：📋 规划中  
> 创建日期：2026-02-02

## 🎯 目标

在 Zho IDE 中集成 HarmonyOS 开发能力，实现与 DevEco Studio 的协同工作。

---

## 📊 DevEco Studio 概述

| 项目 | 说明 |
|------|------|
| 名称 | DevEco Studio |
| 厂商 | 华为 |
| 基座 | IntelliJ IDEA 平台 |
| 开源 | ❌ 闭源 |
| 插件语言 | Kotlin/Java |
| 目标 | HarmonyOS/鸿蒙应用开发 |
| 插件生态 | JetBrains 插件市场 |

---

## 🔧 技术对比

### Theia vs DevEco Studio

| 维度 | Theia (当前 Zho IDE) | DevEco Studio |
|------|---------------------|---------------|
| **开源** | ✅ 完全开源 | ❌ 闭源 |
| **定制性** | ✅ 高度可定制 | ⚠️ 仅限插件扩展 |
| **技术栈** | TypeScript/Node.js | Kotlin/Java |
| **部署方式** | Web + Electron + 云 | 仅桌面应用 |
| **扩展生态** | VS Code 扩展 | JetBrains 插件 |
| **Zenoh 集成** | ✅ 原生 Node.js | ⚠️ 需 JNI/进程通信 |
| **Web 嵌入** | ✅ 天然支持 | ❌ 不支持 |
| **HarmonyOS 开发** | ⚠️ 需 CLI 集成 | ✅ 原生支持 |

---

## ❌ 不建议用 DevEco 替代 Theia

### 原因

1. **闭源限制**：无法深度定制核心功能
2. **技术栈割裂**：需要重写所有扩展 (TypeScript → Kotlin)
3. **失去 Web 能力**：无法部署为云 IDE
4. **Zenoh 集成困难**：需要 JNI 或进程通信
5. **生态不兼容**：VS Code 扩展无法复用

---

## ✅ 推荐方案：CLI 集成

### DevEco CLI 工具链

DevEco Studio 提供完整的命令行工具，可在 Zho IDE 中调用：

| 工具 | 功能 | 说明 |
|------|------|------|
| **hvigorw** | 构建编译 | 编译 HAP/HSP/HAR/APP 包 |
| **ohpm** | 包管理 | HarmonyOS 包管理器 |
| **hdc** | 设备调试 | 设备连接、安装、日志 |

### 架构设计

```
┌─────────────────────────────────────────────────────────┐
│                      Zho IDE (Theia)                     │
│                                                         │
│  ┌─────────────┐  ┌─────────────┐  ┌─────────────┐     │
│  │  节点监控    │  │  日志聚合    │  │  任务中心    │     │
│  └─────────────┘  └─────────────┘  └─────────────┘     │
│                                                         │
│  ┌─────────────────────────────────────────────────┐   │
│  │              HarmonyOS 集成模块                   │   │
│  │  ┌─────────┐  ┌─────────┐  ┌─────────┐         │   │
│  │  │ hvigorw │  │  ohpm   │  │   hdc   │         │   │
│  │  │ (编译)   │  │ (包管理) │  │ (调试)  │         │   │
│  │  └─────────┘  └─────────┘  └─────────┘         │   │
│  └─────────────────────────────────────────────────┘   │
│                          │                              │
└──────────────────────────┼──────────────────────────────┘
                           │
                           ▼
              ┌────────────────────────┐
              │    DevEco 工具链        │
              │  (本地安装，PATH 配置)   │
              └────────────────────────┘
```

---

## 📋 CLI 命令参考

### hvigorw - 构建工具

```powershell
# 编译 HAP 包 (Debug)
hvigorw assembleHap

# 编译 HAP 包 (Release)
hvigorw assembleHap --mode release

# 编译 APP 包
hvigorw assembleApp

# 清理构建产物
hvigorw clean

# 指定模块编译
hvigorw :entry:assembleHap

# 查看可用任务
hvigorw tasks
```

### ohpm - 包管理

```powershell
# 安装所有依赖
ohpm install

# 添加依赖
ohpm install @ohos/axios

# 移除依赖
ohpm uninstall @ohos/axios

# 查看依赖树
ohpm list

# 更新依赖
ohpm update
```

### hdc - 设备调试

```powershell
# 查看连接的设备
hdc list targets

# 安装 HAP 到设备
hdc install path/to/app.hap

# 卸载应用
hdc uninstall com.example.app

# 启动应用
hdc shell aa start -a EntryAbility -b com.example.app

# 停止应用
hdc shell aa force-stop com.example.app

# 查看实时日志
hdc hilog

# 过滤日志
hdc hilog | grep "MyApp"

# 文件传输
hdc file send local_file /data/local/tmp/
hdc file recv /data/local/tmp/file local_file
```

---

## 🛠️ 环境配置

### Windows

```powershell
# 添加到系统 PATH（示例路径，根据实际安装位置调整）
$DevEcoPath = "C:\Program Files\Huawei\DevEco Studio"

# 工具链路径
$env:PATH += ";$DevEcoPath\sdk\HarmonyOS-NEXT\openharmony\toolchains"
$env:PATH += ";$DevEcoPath\tools\ohpm\bin"
$env:PATH += ";$DevEcoPath\tools\hvigor\bin"
$env:PATH += ";$DevEcoPath\tools\node\bin"

# 验证
hvigorw --version
ohpm --version
hdc version
```

### macOS / Linux

```bash
# 添加到 ~/.bashrc 或 ~/.zshrc
export DEVECO_HOME="/Applications/DevEco-Studio.app/Contents"
export PATH="$PATH:$DEVECO_HOME/sdk/HarmonyOS-NEXT/openharmony/toolchains"
export PATH="$PATH:$DEVECO_HOME/tools/ohpm/bin"
export PATH="$PATH:$DEVECO_HOME/tools/hvigor/bin"
```

---

## 💻 Zho IDE 集成代码

### HarmonyOS CLI 封装

**文件**: `packages/zho-cli/src/harmonyos.ts`

```typescript
/**
 * HarmonyOS CLI 封装
 * 调用 DevEco 工具链
 */

import { CommandExecutor, ExecuteResult } from './executor';

export interface BuildOptions {
    mode?: 'debug' | 'release';
    module?: string;
    incremental?: boolean;
}

export interface DeviceInfo {
    id: string;
    name: string;
    status: string;
}

export class HarmonyOSCLI {
    private executor: CommandExecutor;

    constructor() {
        this.executor = new CommandExecutor();
    }

    /**
     * 编译 HAP 包
     */
    async buildHap(projectPath: string, options: BuildOptions = {}): Promise<ExecuteResult> {
        const { mode = 'debug', module, incremental } = options;
        
        let command = 'hvigorw';
        if (module) {
            command += ` :${module}:assembleHap`;
        } else {
            command += ' assembleHap';
        }
        command += ` --mode ${mode}`;
        if (!incremental) {
            command += ' --no-daemon';
        }

        return this.executor.exec(command, { cwd: projectPath });
    }

    /**
     * 编译 APP 包
     */
    async buildApp(projectPath: string, options: BuildOptions = {}): Promise<ExecuteResult> {
        const { mode = 'debug' } = options;
        return this.executor.exec(`hvigorw assembleApp --mode ${mode}`, { cwd: projectPath });
    }

    /**
     * 清理构建
     */
    async clean(projectPath: string): Promise<ExecuteResult> {
        return this.executor.exec('hvigorw clean', { cwd: projectPath });
    }

    /**
     * 安装依赖
     */
    async installDependencies(projectPath: string): Promise<ExecuteResult> {
        return this.executor.exec('ohpm install', { cwd: projectPath });
    }

    /**
     * 添加依赖
     */
    async addDependency(projectPath: string, packageName: string): Promise<ExecuteResult> {
        return this.executor.exec(`ohpm install ${packageName}`, { cwd: projectPath });
    }

    /**
     * 获取连接的设备列表
     */
    async getDevices(): Promise<DeviceInfo[]> {
        const result = await this.executor.exec('hdc list targets');
        if (result.exitCode !== 0) {
            return [];
        }

        const devices: DeviceInfo[] = [];
        const lines = result.stdout.split('\n').filter(line => line.trim());
        
        for (const line of lines) {
            const parts = line.trim().split('\t');
            if (parts.length >= 1) {
                devices.push({
                    id: parts[0],
                    name: parts[1] || 'Unknown',
                    status: parts[2] || 'device'
                });
            }
        }

        return devices;
    }

    /**
     * 安装 HAP 到设备
     */
    async install(hapPath: string, deviceId?: string): Promise<ExecuteResult> {
        const target = deviceId ? `-t ${deviceId}` : '';
        return this.executor.exec(`hdc ${target} install "${hapPath}"`);
    }

    /**
     * 卸载应用
     */
    async uninstall(bundleName: string, deviceId?: string): Promise<ExecuteResult> {
        const target = deviceId ? `-t ${deviceId}` : '';
        return this.executor.exec(`hdc ${target} uninstall ${bundleName}`);
    }

    /**
     * 启动应用
     */
    async launch(bundleName: string, abilityName: string = 'EntryAbility', deviceId?: string): Promise<ExecuteResult> {
        const target = deviceId ? `-t ${deviceId}` : '';
        return this.executor.exec(`hdc ${target} shell aa start -a ${abilityName} -b ${bundleName}`);
    }

    /**
     * 停止应用
     */
    async stop(bundleName: string, deviceId?: string): Promise<ExecuteResult> {
        const target = deviceId ? `-t ${deviceId}` : '';
        return this.executor.exec(`hdc ${target} shell aa force-stop ${bundleName}`);
    }

    /**
     * 获取日志
     */
    async getLogs(filter?: string, deviceId?: string): Promise<ExecuteResult> {
        const target = deviceId ? `-t ${deviceId}` : '';
        let command = `hdc ${target} hilog`;
        if (filter) {
            command += ` | grep "${filter}"`;
        }
        return this.executor.exec(command);
    }

    /**
     * 检查工具链是否可用
     */
    async checkToolchain(): Promise<{ hvigorw: boolean; ohpm: boolean; hdc: boolean }> {
        const [hvigorw, ohpm, hdc] = await Promise.all([
            this.executor.exec('hvigorw --version').then(r => r.exitCode === 0).catch(() => false),
            this.executor.exec('ohpm --version').then(r => r.exitCode === 0).catch(() => false),
            this.executor.exec('hdc version').then(r => r.exitCode === 0).catch(() => false)
        ]);

        return { hvigorw, ohpm, hdc };
    }
}
```

---

## 🔄 混合工作流

### 推荐的开发流程

```
┌─────────────────────────────────────────────────────────┐
│                    开发者工作站                          │
│                                                         │
│  ┌─────────────────┐       ┌─────────────────┐         │
│  │   Zho IDE       │◀─────▶│   DevEco Studio │         │
│  │   (Theia)       │ 项目共享 │   (HarmonyOS)  │         │
│  │                 │       │                 │         │
│  │ • 节点监控       │       │ • UI 预览       │         │
│  │ • AI 任务        │       │ • 可视化编辑    │         │
│  │ • Zenoh 通信     │       │ • 设备模拟器    │         │
│  │ • CLI 编译       │       │ • 高级调试      │         │
│  │ • UE5 可视化     │       │                 │         │
│  └────────┬────────┘       └────────┬────────┘         │
│           │                         │                   │
│           ▼                         ▼                   │
│  ┌──────────────────────────────────────────┐          │
│  │              共享工作空间                  │          │
│  │     HarmonyOS 项目 + Zho 配置文件         │          │
│  └──────────────────────────────────────────┘          │
└─────────────────────────────────────────────────────────┘
```

### 使用场景分工

| 场景 | 使用工具 | 说明 |
|------|----------|------|
| UI 设计与预览 | DevEco Studio | 可视化编辑器、实时预览 |
| 代码编写 | 两者均可 | 根据个人偏好 |
| 编译构建 | Zho IDE (CLI) | 自动化、CI/CD 集成 |
| 设备调试 | DevEco Studio | 断点调试、性能分析 |
| 日志查看 | Zho IDE | 聚合多设备日志 |
| AI 任务 | Zho IDE | 自然语言命令 |
| Zenoh 节点管理 | Zho IDE | 实时监控、通信 |

---

## 📝 待办事项

- [ ] 实现 `zho-cli/src/harmonyos.ts` 
- [ ] 添加 HarmonyOS 项目模板
- [ ] 在任务面板中集成编译命令
- [ ] 设备管理 UI
- [ ] 日志面板集成 hdc hilog
- [ ] 工具链检测与配置向导

---

## 📚 参考资源

- [DevEco Studio 官方文档](https://developer.huawei.com/consumer/cn/deveco-studio/)
- [HarmonyOS 开发者文档](https://developer.huawei.com/consumer/cn/doc/)
- [hvigorw 构建指南](https://developer.huawei.com/consumer/cn/doc/harmonyos-guides-V5/ide-hvigor-build-V5)
- [ohpm 包管理](https://developer.huawei.com/consumer/cn/doc/harmonyos-guides-V5/ide-ohpm-V5)
- [hdc 命令参考](https://developer.huawei.com/consumer/cn/doc/harmonyos-guides-V5/ide-hdc-V5)
