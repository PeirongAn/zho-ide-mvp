/**
 * PlanVersionManager — 甘特图方案版本管理
 *
 * 维护方案的历史版本，支持版本对比和回滚。
 * 每次人编辑方案或触发重规划时，自动存储一个新版本。
 */

import { injectable } from '@theia/core/shared/inversify';
import { Emitter, Event } from '@theia/core/lib/common';

export interface PlanVersion {
    version: number;
    plan: any;
    reason: string;
    timestamp: number;
}

export interface PlanVersionEvent {
    planId: string;
    version: number;
    reason: string;
}

@injectable()
export class PlanVersionManager {

    private history: Map<string, PlanVersion[]> = new Map();

    private readonly onVersionCreatedEmitter = new Emitter<PlanVersionEvent>();
    readonly onVersionCreated: Event<PlanVersionEvent> = this.onVersionCreatedEmitter.event;

    saveVersion(planId: string, plan: any, reason: string): number {
        let versions = this.history.get(planId);
        if (!versions) {
            versions = [];
            this.history.set(planId, versions);
        }

        const version = versions.length + 1;
        const planCopy = JSON.parse(JSON.stringify(plan));
        planCopy.version = version;

        versions.push({
            version,
            plan: planCopy,
            reason,
            timestamp: Date.now(),
        });

        console.log(`[PlanVersionManager] Saved version ${version} for plan ${planId}: ${reason}`);

        this.onVersionCreatedEmitter.fire({ planId, version, reason });
        return version;
    }

    getVersion(planId: string, version: number): any | undefined {
        const versions = this.history.get(planId);
        if (!versions) return undefined;
        const entry = versions.find(v => v.version === version);
        return entry?.plan;
    }

    getLatestVersion(planId: string): PlanVersion | undefined {
        const versions = this.history.get(planId);
        if (!versions || versions.length === 0) return undefined;
        return versions[versions.length - 1];
    }

    getAllVersions(planId: string): PlanVersion[] {
        return this.history.get(planId) || [];
    }

    getVersionCount(planId: string): number {
        return this.history.get(planId)?.length || 0;
    }

    rollback(planId: string, targetVersion: number): any | undefined {
        const versions = this.history.get(planId);
        if (!versions) return undefined;

        const target = versions.find(v => v.version === targetVersion);
        if (!target) return undefined;

        const rolledBackPlan = JSON.parse(JSON.stringify(target.plan));
        this.saveVersion(planId, rolledBackPlan, `Rolled back to v${targetVersion}`);

        return rolledBackPlan;
    }

    /**
     * Diff two versions: returns tasks that were added, removed, or modified
     */
    diffVersions(planId: string, v1: number, v2: number): {
        added: string[];
        removed: string[];
        modified: string[];
    } {
        const plan1 = this.getVersion(planId, v1);
        const plan2 = this.getVersion(planId, v2);

        if (!plan1 || !plan2) return { added: [], removed: [], modified: [] };

        const tasks1 = new Map<string, any>();
        const tasks2 = new Map<string, any>();

        for (const lane of (plan1.lanes || [])) {
            for (const task of (lane.tasks || [])) {
                tasks1.set(task.id, task);
            }
        }
        for (const lane of (plan2.lanes || [])) {
            for (const task of (lane.tasks || [])) {
                tasks2.set(task.id, task);
            }
        }

        const added: string[] = [];
        const removed: string[] = [];
        const modified: string[] = [];

        for (const [id] of tasks2) {
            if (!tasks1.has(id)) {
                added.push(id);
            } else {
                const t1 = tasks1.get(id);
                const t2 = tasks2.get(id);
                if (JSON.stringify(t1) !== JSON.stringify(t2)) {
                    modified.push(id);
                }
            }
        }
        for (const [id] of tasks1) {
            if (!tasks2.has(id)) {
                removed.push(id);
            }
        }

        return { added, removed, modified };
    }

    clearHistory(planId: string): void {
        this.history.delete(planId);
    }

    dispose(): void {
        this.history.clear();
        this.onVersionCreatedEmitter.dispose();
    }
}
