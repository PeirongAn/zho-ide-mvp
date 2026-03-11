/**
 * TaskHistoryStore — 持久化已完成 TaskContext 到本地文件
 *
 * 存储路径: ~/.zho-ide/task-history.json
 * 最大保留条数: 500（FIFO 淘汰）
 */

import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import type { TaskContext, TaskDecision, TaskEntity, AllocationRecord, TaskFeedbackReport } from '../common/task-context';

export interface PersistedTaskRecord {
    id: string;
    templateId: string;
    taskType: string;
    taskName: string;
    createdAt: number;
    completedAt: number;
    phase: string;
    entities: TaskEntity[];
    input: Record<string, unknown>;
    decision?: TaskDecision;
    execution?: {
        estimatedDurationSec?: number;
        actualDurationSec?: number;
        outcome?: string;
    };
    allocation: AllocationRecord;
    contextFeatures: Record<string, unknown>;
    feedback?: TaskFeedbackReport;
}

const MAX_RECORDS = 500;

export class TaskHistoryStore {

    private records: PersistedTaskRecord[] = [];
    private filePath: string;
    private loaded = false;

    constructor(storageDir?: string) {
        const dir = storageDir ?? path.join(os.homedir(), '.zho-ide');
        this.filePath = path.join(dir, 'task-history.json');
    }

    private ensureLoaded(): void {
        if (this.loaded) return;
        this.loaded = true;

        try {
            const dir = path.dirname(this.filePath);
            if (!fs.existsSync(dir)) {
                fs.mkdirSync(dir, { recursive: true });
            }
            if (fs.existsSync(this.filePath)) {
                const raw = fs.readFileSync(this.filePath, 'utf-8');
                const parsed = JSON.parse(raw);
                if (Array.isArray(parsed)) {
                    this.records = parsed;
                }
                console.log(`[TaskHistoryStore] Loaded ${this.records.length} records from ${this.filePath}`);
            }
        } catch (err) {
            console.warn('[TaskHistoryStore] Failed to load history:', err);
            this.records = [];
        }
    }

    append(ctx: TaskContext): void {
        this.ensureLoaded();

        if (this.records.some(r => r.id === ctx.id)) return;

        const record: PersistedTaskRecord = {
            id: ctx.id,
            templateId: ctx.templateId,
            taskType: ctx.taskType,
            taskName: ctx.taskName,
            createdAt: ctx.createdAt,
            completedAt: ctx.updatedAt,
            phase: ctx.phase,
            entities: ctx.entities,
            input: this.trimInput(ctx.input),
            decision: ctx.decision,
            execution: ctx.execution ? {
                estimatedDurationSec: ctx.execution.estimatedDurationSec,
                actualDurationSec: ctx.execution.actualDurationSec,
                outcome: ctx.execution.outcome,
            } : undefined,
            allocation: ctx.allocation,
            contextFeatures: ctx.contextFeatures,
        };

        this.records.push(record);

        while (this.records.length > MAX_RECORDS) {
            this.records.shift();
        }

        this.save();
    }

    getAll(): PersistedTaskRecord[] {
        this.ensureLoaded();
        return [...this.records];
    }

    getByTaskType(taskType: string): PersistedTaskRecord[] {
        this.ensureLoaded();
        return this.records.filter(r => r.taskType === taskType);
    }

    getRecent(count: number): PersistedTaskRecord[] {
        this.ensureLoaded();
        return this.records.slice(-count);
    }

    updateFeedback(taskId: string, feedback: TaskFeedbackReport): boolean {
        this.ensureLoaded();
        const record = this.records.find(r => r.id === taskId);
        if (!record) return false;
        record.feedback = feedback;
        this.save();
        return true;
    }

    /**
     * Remove large data (like waypoints arrays) from input to save space
     */
    private trimInput(input: Record<string, unknown>): Record<string, unknown> {
        const trimmed: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(input)) {
            if (Array.isArray(v) && v.length > 20) {
                trimmed[k] = `[Array(${v.length})]`;
            } else {
                trimmed[k] = v;
            }
        }
        return trimmed;
    }

    private save(): void {
        try {
            const dir = path.dirname(this.filePath);
            if (!fs.existsSync(dir)) {
                fs.mkdirSync(dir, { recursive: true });
            }
            fs.writeFileSync(this.filePath, JSON.stringify(this.records, null, 2), 'utf-8');
        } catch (err) {
            console.warn('[TaskHistoryStore] Failed to save history:', err);
        }
    }
}
