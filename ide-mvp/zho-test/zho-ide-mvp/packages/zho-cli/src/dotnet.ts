/**
 * dotnet CLI 封装
 * 提供 dotnet 命令的高级接口
 */

import { CommandExecutor, ExecuteResult } from './executor';
import { parseDotnetBuildOutput, parseDotnetTestOutput, BuildResult, TestResult } from './parser';
import { EventEmitter } from 'events';

export interface DotnetBuildOptions {
    configuration?: 'Debug' | 'Release';
    noRestore?: boolean;
    verbosity?: 'quiet' | 'minimal' | 'normal' | 'detailed' | 'diagnostic';
}

export interface DotnetRunOptions {
    configuration?: 'Debug' | 'Release';
    noRestore?: boolean;
    noBuild?: boolean;
    args?: string[];
}

export interface DotnetTestOptions {
    configuration?: 'Debug' | 'Release';
    noRestore?: boolean;
    noBuild?: boolean;
    filter?: string;
    verbosity?: 'quiet' | 'minimal' | 'normal' | 'detailed' | 'diagnostic';
}

export class DotnetCLI extends EventEmitter {
    private executor: CommandExecutor;
    private projectPath: string;

    constructor(projectPath: string) {
        super();
        this.projectPath = projectPath;
        this.executor = new CommandExecutor();

        // 转发执行器事件
        this.executor.on('stdout', (data) => this.emit('stdout', data));
        this.executor.on('stderr', (data) => this.emit('stderr', data));
    }

    /**
     * 执行 dotnet build
     */
    async build(options: DotnetBuildOptions = {}): Promise<{ raw: ExecuteResult; parsed: BuildResult }> {
        const args = ['build', this.projectPath];

        if (options.configuration) {
            args.push('-c', options.configuration);
        }
        if (options.noRestore) {
            args.push('--no-restore');
        }
        if (options.verbosity) {
            args.push('-v', options.verbosity);
        }

        this.emit('command', `dotnet ${args.join(' ')}`);

        const result = await this.executor.execute('dotnet', args, {
            cwd: this.projectPath
        });

        const parsed = parseDotnetBuildOutput(result.stdout + result.stderr);
        
        this.emit('build:complete', { raw: result, parsed });
        
        return { raw: result, parsed };
    }

    /**
     * 执行 dotnet run
     */
    async run(options: DotnetRunOptions = {}): Promise<ExecuteResult> {
        const args = ['run', '--project', this.projectPath];

        if (options.configuration) {
            args.push('-c', options.configuration);
        }
        if (options.noRestore) {
            args.push('--no-restore');
        }
        if (options.noBuild) {
            args.push('--no-build');
        }
        if (options.args && options.args.length > 0) {
            args.push('--');
            args.push(...options.args);
        }

        this.emit('command', `dotnet ${args.join(' ')}`);

        const result = await this.executor.execute('dotnet', args, {
            cwd: this.projectPath
        });

        this.emit('run:complete', result);
        
        return result;
    }

    /**
     * 执行 dotnet test
     */
    async test(options: DotnetTestOptions = {}): Promise<{ raw: ExecuteResult; parsed: TestResult }> {
        const args = ['test', this.projectPath];

        if (options.configuration) {
            args.push('-c', options.configuration);
        }
        if (options.noRestore) {
            args.push('--no-restore');
        }
        if (options.noBuild) {
            args.push('--no-build');
        }
        if (options.filter) {
            args.push('--filter', options.filter);
        }
        if (options.verbosity) {
            args.push('-v', options.verbosity);
        }

        this.emit('command', `dotnet ${args.join(' ')}`);

        const result = await this.executor.execute('dotnet', args, {
            cwd: this.projectPath
        });

        const parsed = parseDotnetTestOutput(result.stdout + result.stderr);
        
        this.emit('test:complete', { raw: result, parsed });
        
        return { raw: result, parsed };
    }

    /**
     * 执行 dotnet restore
     */
    async restore(): Promise<ExecuteResult> {
        const args = ['restore', this.projectPath];
        
        this.emit('command', `dotnet ${args.join(' ')}`);

        const result = await this.executor.execute('dotnet', args, {
            cwd: this.projectPath
        });

        this.emit('restore:complete', result);
        
        return result;
    }

    /**
     * 执行 dotnet clean
     */
    async clean(): Promise<ExecuteResult> {
        const args = ['clean', this.projectPath];
        
        this.emit('command', `dotnet ${args.join(' ')}`);

        const result = await this.executor.execute('dotnet', args, {
            cwd: this.projectPath
        });

        this.emit('clean:complete', result);
        
        return result;
    }

    /**
     * 终止当前运行的命令
     */
    kill(): boolean {
        return this.executor.kill();
    }

    /**
     * 检查 dotnet 是否可用
     */
    static async isAvailable(): Promise<boolean> {
        try {
            const executor = new CommandExecutor();
            const result = await executor.execute('dotnet', ['--version'], { timeout: 5000 });
            return result.exitCode === 0;
        } catch {
            return false;
        }
    }

    /**
     * 获取 dotnet 版本
     */
    static async getVersion(): Promise<string | null> {
        try {
            const executor = new CommandExecutor();
            const result = await executor.execute('dotnet', ['--version'], { timeout: 5000 });
            if (result.exitCode === 0) {
                return result.stdout.trim();
            }
            return null;
        } catch {
            return null;
        }
    }
}
