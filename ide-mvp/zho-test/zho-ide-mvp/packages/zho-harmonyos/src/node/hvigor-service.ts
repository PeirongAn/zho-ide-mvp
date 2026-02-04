/**
 * Hvigor Build Service
 */

import { injectable, inject } from '@theia/core/shared/inversify';
import { HarmonyOSCLI } from './harmonyos-cli';
import { CLIResult, BuildOptions } from '../common/protocol';

@injectable()
export class HvigorService {
    @inject(HarmonyOSCLI)
    protected cli!: HarmonyOSCLI;

    /**
     * Build HAP package
     */
    async buildHap(projectPath: string, options?: Partial<BuildOptions>): Promise<CLIResult> {
        const args = ['assembleHap'];
        
        if (options?.mode === 'release') {
            args.push('--mode', 'release');
        }
        
        if (options?.module) {
            args[0] = `:${options.module}:assembleHap`;
        }
        
        return this.cli.execute('hvigorw', args, projectPath);
    }

    /**
     * Build APP package
     */
    async buildApp(projectPath: string, mode: 'debug' | 'release' = 'debug'): Promise<CLIResult> {
        const args = ['assembleApp'];
        
        if (mode === 'release') {
            args.push('--mode', 'release');
        }
        
        return this.cli.execute('hvigorw', args, projectPath);
    }

    /**
     * Build HSP (Harmony Shared Package)
     */
    async buildHsp(projectPath: string, moduleName: string): Promise<CLIResult> {
        return this.cli.execute('hvigorw', [`:${moduleName}:assembleHsp`], projectPath);
    }

    /**
     * Build HAR (Harmony Archive)
     */
    async buildHar(projectPath: string, moduleName: string): Promise<CLIResult> {
        return this.cli.execute('hvigorw', [`:${moduleName}:assembleHar`], projectPath);
    }

    /**
     * Clean build artifacts
     */
    async clean(projectPath: string): Promise<CLIResult> {
        return this.cli.execute('hvigorw', ['clean'], projectPath);
    }

    /**
     * List available tasks
     */
    async listTasks(projectPath: string): Promise<string[]> {
        const result = await this.cli.execute('hvigorw', ['tasks'], projectPath);
        
        if (!result.success) {
            return [];
        }
        
        // Parse task list from output
        const lines = result.stdout.split('\n');
        const tasks: string[] = [];
        
        for (const line of lines) {
            const trimmed = line.trim();
            if (trimmed && !trimmed.startsWith('-') && !trimmed.includes(':')) {
                continue;
            }
            if (trimmed.match(/^[a-zA-Z]/)) {
                tasks.push(trimmed);
            }
        }
        
        return tasks;
    }

    /**
     * Run custom hvigor task
     */
    async runTask(projectPath: string, task: string): Promise<CLIResult> {
        return this.cli.execute('hvigorw', [task], projectPath);
    }

    /**
     * Check if hvigorw is available
     */
    async isAvailable(): Promise<boolean> {
        return this.cli.isToolAvailable('hvigorw');
    }
}
