/**
 * 命令执行器
 * 执行 shell 命令并提供实时输出
 */

import { spawn, ChildProcess } from 'child_process';
import { EventEmitter } from 'events';

export interface ExecuteResult {
    exitCode: number;
    stdout: string;
    stderr: string;
    duration: number;
}

export interface ExecuteOptions {
    cwd?: string;
    env?: NodeJS.ProcessEnv;
    shell?: boolean;
    timeout?: number;
}

export class CommandExecutor extends EventEmitter {
    private process: ChildProcess | null = null;
    private killed: boolean = false;

    /**
     * 执行命令
     * @param command 命令名称
     * @param args 命令参数
     * @param options 执行选项
     */
    async execute(
        command: string,
        args: string[] = [],
        options: ExecuteOptions = {}
    ): Promise<ExecuteResult> {
        const startTime = Date.now();
        let stdout = '';
        let stderr = '';

        const { cwd = process.cwd(), env = process.env, shell = true, timeout } = options;

        return new Promise((resolve, reject) => {
            this.killed = false;
            
            this.process = spawn(command, args, {
                cwd,
                env,
                shell,
                windowsHide: true
            });

            // 设置超时
            let timeoutId: NodeJS.Timeout | null = null;
            if (timeout && timeout > 0) {
                timeoutId = setTimeout(() => {
                    this.kill();
                    reject(new Error(`Command timed out after ${timeout}ms`));
                }, timeout);
            }

            this.process.stdout?.on('data', (data: Buffer) => {
                const text = data.toString();
                stdout += text;
                this.emit('stdout', text);
            });

            this.process.stderr?.on('data', (data: Buffer) => {
                const text = data.toString();
                stderr += text;
                this.emit('stderr', text);
            });

            this.process.on('close', (code: number | null) => {
                if (timeoutId) {
                    clearTimeout(timeoutId);
                }
                
                const result: ExecuteResult = {
                    exitCode: code ?? (this.killed ? -1 : 1),
                    stdout,
                    stderr,
                    duration: Date.now() - startTime
                };

                this.process = null;
                this.emit('close', result);
                resolve(result);
            });

            this.process.on('error', (error: Error) => {
                if (timeoutId) {
                    clearTimeout(timeoutId);
                }
                this.process = null;
                this.emit('error', error);
                reject(error);
            });
        });
    }

    /**
     * 终止当前执行的进程
     */
    kill(): boolean {
        if (this.process) {
            this.killed = true;
            this.process.kill('SIGTERM');
            return true;
        }
        return false;
    }

    /**
     * 检查是否有进程正在运行
     */
    isRunning(): boolean {
        return this.process !== null;
    }
}

/**
 * 简化的执行函数
 */
export async function exec(
    command: string,
    args: string[] = [],
    options: ExecuteOptions = {}
): Promise<ExecuteResult> {
    const executor = new CommandExecutor();
    return executor.execute(command, args, options);
}
