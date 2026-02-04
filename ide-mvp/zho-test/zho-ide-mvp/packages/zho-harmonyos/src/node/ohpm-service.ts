/**
 * OHPM Package Manager Service
 */

import { injectable, inject } from '@theia/core/shared/inversify';
import { HarmonyOSCLI } from './harmonyos-cli';
import { CLIResult, PackageInfo } from '../common/protocol';

@injectable()
export class OhpmService {
    @inject(HarmonyOSCLI)
    protected cli!: HarmonyOSCLI;

    /**
     * Install all dependencies
     */
    async install(projectPath: string): Promise<CLIResult> {
        return this.cli.execute('ohpm', ['install'], projectPath);
    }

    /**
     * Add a package
     */
    async add(projectPath: string, packageName: string, version?: string): Promise<CLIResult> {
        const pkg = version ? `${packageName}@${version}` : packageName;
        return this.cli.execute('ohpm', ['install', pkg], projectPath);
    }

    /**
     * Remove a package
     */
    async remove(projectPath: string, packageName: string): Promise<CLIResult> {
        return this.cli.execute('ohpm', ['uninstall', packageName], projectPath);
    }

    /**
     * Update packages
     */
    async update(projectPath: string, packageName?: string): Promise<CLIResult> {
        const args = ['update'];
        if (packageName) {
            args.push(packageName);
        }
        return this.cli.execute('ohpm', args, projectPath);
    }

    /**
     * List installed packages
     */
    async list(projectPath: string): Promise<PackageInfo[]> {
        const result = await this.cli.execute('ohpm', ['list'], projectPath);
        
        if (!result.success) {
            return [];
        }
        
        return this.parsePackageList(result.stdout);
    }

    /**
     * Search packages
     */
    async search(query: string): Promise<PackageInfo[]> {
        const result = await this.cli.execute('ohpm', ['search', query]);
        
        if (!result.success) {
            return [];
        }
        
        return this.parsePackageList(result.stdout);
    }

    /**
     * Get package info
     */
    async info(packageName: string): Promise<PackageInfo | null> {
        const result = await this.cli.execute('ohpm', ['info', packageName]);
        
        if (!result.success) {
            return null;
        }
        
        // Parse package info
        const lines = result.stdout.split('\n');
        let name = packageName;
        let version = '';
        let description = '';
        
        for (const line of lines) {
            if (line.includes('version:')) {
                version = line.split(':')[1]?.trim() || '';
            }
            if (line.includes('description:')) {
                description = line.split(':')[1]?.trim() || '';
            }
        }
        
        return { name, version, description };
    }

    /**
     * Check if ohpm is available
     */
    async isAvailable(): Promise<boolean> {
        return this.cli.isToolAvailable('ohpm');
    }

    protected parsePackageList(output: string): PackageInfo[] {
        const packages: PackageInfo[] = [];
        const lines = output.split('\n');
        
        for (const line of lines) {
            // Parse format: package@version
            const match = line.match(/^([a-zA-Z@][^\s]+)@(\d+\.\d+\.\d+)/);
            if (match) {
                packages.push({
                    name: match[1],
                    version: match[2]
                });
            }
        }
        
        return packages;
    }
}
