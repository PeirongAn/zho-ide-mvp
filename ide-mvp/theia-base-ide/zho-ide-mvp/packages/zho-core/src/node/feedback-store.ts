/**
 * FeedbackStore — 持久化 TaskFeedbackReport 到本地文件
 *
 * 存储路径: ~/.zho-ide/feedback-history.json
 * 按 entityId + capabilityId 索引，支持查询某实体某能力的历史反馈
 * 最大保留条数: 1000（FIFO 淘汰）
 */

import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import type { TaskFeedbackReport, HumanFeedback } from '../common/task-context';

const MAX_RECORDS = 1000;

export class FeedbackStore {

    private records: TaskFeedbackReport[] = [];
    private filePath: string;
    private loaded = false;

    constructor(storageDir?: string) {
        const dir = storageDir ?? path.join(os.homedir(), '.zho-ide');
        this.filePath = path.join(dir, 'feedback-history.json');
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
                console.log(`[FeedbackStore] Loaded ${this.records.length} records from ${this.filePath}`);
            }
        } catch (err) {
            console.warn('[FeedbackStore] Failed to load:', err);
            this.records = [];
        }
    }

    append(report: TaskFeedbackReport): void {
        this.ensureLoaded();

        if (this.records.some(r => r.taskContextId === report.taskContextId)) {
            this.updateHuman(report.taskContextId, report.human!);
            return;
        }

        this.records.push(report);
        while (this.records.length > MAX_RECORDS) {
            this.records.shift();
        }
        this.save();
    }

    updateHuman(taskContextId: string, human: HumanFeedback): boolean {
        this.ensureLoaded();
        const record = this.records.find(r => r.taskContextId === taskContextId);
        if (!record) return false;
        record.human = human;
        this.save();
        return true;
    }

    getByEntity(entityId: string): TaskFeedbackReport[] {
        this.ensureLoaded();
        return this.records.filter(r => r.entityId === entityId);
    }

    getByCapability(entityId: string, capabilityId: string): TaskFeedbackReport[] {
        this.ensureLoaded();
        return this.records.filter(r => r.entityId === entityId && r.capabilityId === capabilityId);
    }

    getRecent(entityId: string, capabilityId: string, count: number): TaskFeedbackReport[] {
        return this.getByCapability(entityId, capabilityId).slice(-count);
    }

    getAll(): TaskFeedbackReport[] {
        this.ensureLoaded();
        return [...this.records];
    }

    private save(): void {
        try {
            const dir = path.dirname(this.filePath);
            if (!fs.existsSync(dir)) {
                fs.mkdirSync(dir, { recursive: true });
            }
            fs.writeFileSync(this.filePath, JSON.stringify(this.records, null, 2), 'utf-8');
        } catch (err) {
            console.warn('[FeedbackStore] Failed to save:', err);
        }
    }
}
