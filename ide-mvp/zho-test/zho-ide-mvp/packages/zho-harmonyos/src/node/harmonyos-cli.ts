/**
 * HarmonyOS CLI Wrapper
 */

import { injectable } from '@theia/core/shared/inversify';
import { spawn, ChildProcess } from 'child_process';
import * as path from 'path';
import { CLIResult, HarmonyOSConfig, DEFAULT_HARMONYOS_CONFIG } from '../common/protocol';

@injectable()
export class HarmonyOSCLI {
    protected config: HarmonyOSConfig = { ...DEFAULT_HARMONYOS_CONFIG };

    /**
     * Set DevEco tools path
     */
    setToolsPath(toolsPath: string): void {
        this.config.toolsPath = toolsPath;
    }

    /**
     * Set SDK path
     */
    setSdkPath(sdkPath: string): void {
        this.config.sdkPath = sdkPath;
    }

    /**
     * Get tool executable path
     */
    getToolPath(tool: string): string {
        if (this.config.toolsPath) {
            return path.join(this.config.toolsPath, tool);
        }
        return tool;
    }

    /**
     * Execute CLI command
     */
    async execute(tool: string, args: string[], cwd?: string): Promise<CLIResult> {
        const toolPath = this.getToolPath(tool);
        const startTime = Date.now();

        return new Promise((resolve) => {
            const proc = spawn(toolPath, args, {
                cwd,
                shell: true,
                env: {
                    ...process.env,
                    OHOS_SDK_HOME: this.config.sdkPath || process.env.OHOS_SDK_HOME
                }
            });

            let stdout = '';
            let stderr = '';

            proc.stdout.on('data', (data) => {
                stdout += data.toString();
            });

            proc.stderr.on('data', (data) => {
                stderr += data.toString();
            });

            proc.on('error', (error) => {
                resolve({
                    success: false,
                    stdout,
                    stderr: error.message,
                    exitCode: -1,
                    duration: Date.now() - startTime
                });
            });

            proc.on('close', (code) => {
                resolve({
                    success: code === 0,
                    stdout,
                    stderr,
                    exitCode: code || 0,
                    duration: Date.now() - startTime
                });
            });
        });
    }

    /**
     * Execute command with streaming output
     */
    executeStream(tool: string, args: string[], cwd?: string): ChildProcess {
        const toolPath = this.getToolPath(tool);
        
        return spawn(toolPath, args, {
            cwd,
            shell: true,
            env: {
                ...process.env,
                OHOS_SDK_HOME: this.config.sdkPath || process.env.OHOS_SDK_HOME
            }
        });
    }

    /**
     * Check if tool is available
     */
    async isToolAvailable(tool: string): Promise<boolean> {
        try {
            const result = await this.execute(tool, ['--version']);
            return result.success || result.stdout.length > 0;
        } catch {
            return false;
        }
    }
}
