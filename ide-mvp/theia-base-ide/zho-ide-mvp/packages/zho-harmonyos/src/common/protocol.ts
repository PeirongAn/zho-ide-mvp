/**
 * HarmonyOS Integration Protocol
 */

export const HARMONYOS_PANEL_ID = 'zho-harmonyos-panel';
export const HARMONYOS_PANEL_LABEL = 'HarmonyOS';

export interface CLIResult {
    success: boolean;
    stdout: string;
    stderr: string;
    exitCode: number;
    duration?: number;
}

export interface DeviceInfo {
    id: string;
    status: 'device' | 'offline' | 'unauthorized' | 'unknown';
    model?: string;
    version?: string;
}

export interface PackageInfo {
    name: string;
    version: string;
    description?: string;
}

export interface BuildOptions {
    mode: 'debug' | 'release';
    module?: string;
    clean?: boolean;
}

export interface HarmonyOSConfig {
    toolsPath: string;
    sdkPath: string;
    defaultDevice?: string;
}

export const DEFAULT_HARMONYOS_CONFIG: HarmonyOSConfig = {
    toolsPath: '',
    sdkPath: ''
};

// Intent actions for HarmonyOS
export const HarmonyOSIntentActions = {
    BUILD: 'harmony.build',
    BUILD_RELEASE: 'harmony.build.release',
    CLEAN: 'harmony.clean',
    INSTALL: 'harmony.install',
    UNINSTALL: 'harmony.uninstall',
    RUN: 'harmony.run',
    DEVICES: 'harmony.devices',
    PACKAGES: 'harmony.packages',
    ADD_PACKAGE: 'harmony.addPackage',
    REMOVE_PACKAGE: 'harmony.removePackage'
} as const;
