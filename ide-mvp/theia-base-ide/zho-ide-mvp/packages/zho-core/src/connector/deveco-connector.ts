/**
 * DevEco Connector - HarmonyOS 开发工具连接器
 */

import { injectable } from '@theia/core/shared/inversify';
import { BaseConnector } from './base-connector';
import {
    ConnectorType,
    Capability,
    Task,
    TaskResult,
    HealthCheckResult,
    ConnectorConfig
} from './types';
import { exec, spawn, ChildProcess } from 'child_process';
import { promisify } from 'util';

const execAsync = promisify(exec);

/**
 * DevEco/HarmonyOS 开发工具连接器
 * 封装 hvigorw, ohpm, hdc 等 CLI 工具
 */
@injectable()
export class DevEcoConnector extends BaseConnector {
    
    readonly id = 'deveco-main';
    readonly type: ConnectorType = 'deveco';
    readonly name = 'DevEco Studio';
    readonly description = 'HarmonyOS 开发工具集成';
    
    readonly capabilities: Capability[] = [
        {
            id: 'harmony-build',
            name: 'HarmonyOS 构建',
            taskTypes: ['harmony.build', 'harmony.build-hap', 'harmony.clean'],
            priority: 10,
            description: '使用 hvigorw 构建 HarmonyOS 应用'
        },
        {
            id: 'harmony-package',
            name: '包管理',
            taskTypes: ['harmony.install-deps', 'harmony.update-deps'],
            priority: 8,
            description: '使用 ohpm 管理依赖包'
        },
        {
            id: 'harmony-device',
            name: '设备管理',
            taskTypes: ['harmony.list-devices', 'harmony.install-app', 'harmony.uninstall-app'],
            priority: 9,
            description: '使用 hdc 管理设备'
        }
    ];

    // 工具路径
    private hvigorwPath = 'hvigorw';
    private ohpmPath = 'ohpm';
    private hdcPath = 'hdc';
    
    // 工作目录
    private workspacePath?: string;
    
    // 活跃的子进程
    private activeProcesses: Map<string, ChildProcess> = new Map();

    constructor(config?: Partial<ConnectorConfig>) {
        super(config);
    }

    /**
     * 设置工作目录
     */
    setWorkspace(path: string): void {
        this.workspacePath = path;
    }

    /**
     * 设置工具路径
     */
    setToolPaths(paths: { hvigorw?: string; ohpm?: string; hdc?: string }): void {
        if (paths.hvigorw) this.hvigorwPath = paths.hvigorw;
        if (paths.ohpm) this.ohpmPath = paths.ohpm;
        if (paths.hdc) this.hdcPath = paths.hdc;
    }

    // ===== 连接管理 =====
    
    protected async doConnect(): Promise<void> {
        // 检查工具是否可用
        await this.checkToolsAvailable();
        console.log(`[${this.name}] Connected successfully`);
    }

    protected async doDisconnect(): Promise<void> {
        // 终止所有活跃进程
        for (const [taskId, process] of this.activeProcesses) {
            console.log(`[${this.name}] Killing process for task: ${taskId}`);
            process.kill('SIGTERM');
        }
        this.activeProcesses.clear();
    }

    protected async doHealthCheck(): Promise<HealthCheckResult> {
        try {
            // 检查 hdc 连接
            const { stdout } = await execAsync(`${this.hdcPath} list targets`, {
                timeout: 5000
            });
            
            const devices = stdout.trim().split('\n').filter(line => line.trim());
            
            return {
                healthy: true,
                latencyMs: 0,
                message: `${devices.length} device(s) connected`,
                details: { devices }
            };
        } catch (error) {
            return {
                healthy: true,  // 工具可用即健康，设备不是必须的
                latencyMs: 0,
                message: 'No devices connected',
                details: { error: String(error) }
            };
        }
    }

    // ===== 任务执行 =====
    
    protected async doExecute(task: Task): Promise<Omit<TaskResult, 'taskId' | 'startedAt' | 'completedAt' | 'durationMs'>> {
        switch (task.type) {
            case 'harmony.build':
            case 'harmony.build-hap':
                return this.executeBuild(task);
            case 'harmony.clean':
                return this.executeClean(task);
            case 'harmony.install-deps':
                return this.executeInstallDeps(task);
            case 'harmony.list-devices':
                return this.executeListDevices(task);
            case 'harmony.install-app':
                return this.executeInstallApp(task);
            default:
                return {
                    status: 'failed',
                    success: false,
                    error: `Unknown task type: ${task.type}`
                };
        }
    }

    protected async doCancel(taskId: string): Promise<void> {
        const process = this.activeProcesses.get(taskId);
        if (process) {
            process.kill('SIGTERM');
            this.activeProcesses.delete(taskId);
        }
    }

    // ===== 具体任务实现 =====
    
    private async executeBuild(task: Task): Promise<Omit<TaskResult, 'taskId' | 'startedAt' | 'completedAt' | 'durationMs'>> {
        const mode = task.params.mode || 'debug';
        const cmd = `${this.hvigorwPath} assembleHap --mode ${mode}`;
        
        try {
            const output = await this.runCommand(task.id, cmd);
            return {
                status: 'completed',
                success: true,
                data: { output, mode }
            };
        } catch (error) {
            return {
                status: 'failed',
                success: false,
                error: String(error)
            };
        }
    }

    private async executeClean(task: Task): Promise<Omit<TaskResult, 'taskId' | 'startedAt' | 'completedAt' | 'durationMs'>> {
        const cmd = `${this.hvigorwPath} clean`;
        
        try {
            const output = await this.runCommand(task.id, cmd);
            return {
                status: 'completed',
                success: true,
                data: { output }
            };
        } catch (error) {
            return {
                status: 'failed',
                success: false,
                error: String(error)
            };
        }
    }

    private async executeInstallDeps(task: Task): Promise<Omit<TaskResult, 'taskId' | 'startedAt' | 'completedAt' | 'durationMs'>> {
        const cmd = `${this.ohpmPath} install`;
        
        try {
            const output = await this.runCommand(task.id, cmd);
            return {
                status: 'completed',
                success: true,
                data: { output }
            };
        } catch (error) {
            return {
                status: 'failed',
                success: false,
                error: String(error)
            };
        }
    }

    private async executeListDevices(task: Task): Promise<Omit<TaskResult, 'taskId' | 'startedAt' | 'completedAt' | 'durationMs'>> {
        try {
            const { stdout } = await execAsync(`${this.hdcPath} list targets`);
            const devices = stdout.trim().split('\n').filter(line => line.trim());
            
            return {
                status: 'completed',
                success: true,
                data: { devices }
            };
        } catch (error) {
            return {
                status: 'failed',
                success: false,
                error: String(error)
            };
        }
    }

    private async executeInstallApp(task: Task): Promise<Omit<TaskResult, 'taskId' | 'startedAt' | 'completedAt' | 'durationMs'>> {
        const hapPath = task.params.hapPath;
        const deviceId = task.params.deviceId;
        
        if (!hapPath) {
            return {
                status: 'failed',
                success: false,
                error: 'hapPath is required'
            };
        }

        const deviceArg = deviceId ? `-t ${deviceId}` : '';
        const cmd = `${this.hdcPath} ${deviceArg} install ${hapPath}`;
        
        try {
            const output = await this.runCommand(task.id, cmd);
            return {
                status: 'completed',
                success: true,
                data: { output }
            };
        } catch (error) {
            return {
                status: 'failed',
                success: false,
                error: String(error)
            };
        }
    }

    // ===== 辅助方法 =====
    
    private async checkToolsAvailable(): Promise<void> {
        // 检查 hvigorw
        try {
            await execAsync(`${this.hvigorwPath} --version`, { timeout: 5000 });
        } catch {
            console.warn(`[${this.name}] hvigorw not found or not accessible`);
        }

        // 检查 ohpm
        try {
            await execAsync(`${this.ohpmPath} --version`, { timeout: 5000 });
        } catch {
            console.warn(`[${this.name}] ohpm not found or not accessible`);
        }

        // 检查 hdc
        try {
            await execAsync(`${this.hdcPath} version`, { timeout: 5000 });
        } catch {
            console.warn(`[${this.name}] hdc not found or not accessible`);
        }
    }

    private runCommand(taskId: string, command: string): Promise<string> {
        return new Promise((resolve, reject) => {
            const options: any = {
                cwd: this.workspacePath,
                shell: true
            };

            const childProcess = spawn(command, [], options);
            this.activeProcesses.set(taskId, childProcess);

            let stdout = '';
            let stderr = '';

            childProcess.stdout?.on('data', (data) => {
                stdout += data.toString();
                // 发送进度更新
                this.emitTaskProgress(taskId, 'running', 50, data.toString().trim());
            });

            childProcess.stderr?.on('data', (data) => {
                stderr += data.toString();
            });

            childProcess.on('close', (code) => {
                this.activeProcesses.delete(taskId);
                
                if (code === 0) {
                    resolve(stdout);
                } else {
                    reject(new Error(`Command failed with code ${code}: ${stderr || stdout}`));
                }
            });

            childProcess.on('error', (error) => {
                this.activeProcesses.delete(taskId);
                reject(error);
            });
        });
    }
}
