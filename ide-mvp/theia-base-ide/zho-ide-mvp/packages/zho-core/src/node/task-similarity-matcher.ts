/**
 * TaskSimilarityMatcher — 基于任务特征的相似度匹配
 *
 * 匹配规则：
 *  1. 同 taskType（必须匹配）
 *  2. 相同实体类型组合
 *  3. contextFeatures 数值特征的欧氏距离
 *
 * 输出：前 N 条最相似的历史任务
 */

import type { PersistedTaskRecord } from './task-history-store';
import type { TaskContext, TaskSuggestion } from '../common/task-context';

export interface SimilarityMatch {
    record: PersistedTaskRecord;
    score: number;
}

export class TaskSimilarityMatcher {

    findSimilar(
        current: TaskContext,
        history: PersistedTaskRecord[],
        topN = 3,
    ): SimilarityMatch[] {
        const sameType = history.filter(r => r.taskType === current.taskType);
        if (sameType.length === 0) return [];

        const scored: SimilarityMatch[] = sameType.map(record => ({
            record,
            score: this.computeScore(current, record),
        }));

        scored.sort((a, b) => b.score - a.score);
        return scored.slice(0, topN);
    }

    generateSuggestions(
        current: TaskContext,
        history: PersistedTaskRecord[],
    ): TaskSuggestion[] {
        const matches = this.findSimilar(current, history, 3);
        if (matches.length === 0) return [];

        const suggestions: TaskSuggestion[] = [];

        const best = matches[0];
        if (best.score > 0.5 && best.record.decision) {
            const ago = this.formatTimeAgo(best.record.completedAt);
            const action = best.record.decision.decision === 'approve' ? '批准' : '拒绝';
            const latency = best.record.decision.latencyMs
                ? `，耗时 ${(best.record.decision.latencyMs / 1000).toFixed(1)}s`
                : '';

            suggestions.push({
                type: 'approval_hint',
                message: `${ago}的类似任务你选择了「${action}」${latency}`,
                source: best.record.id,
                confidence: best.score,
            });
        }

        const completed = matches.filter(m => m.record.execution?.outcome === 'success');
        if (completed.length > 0) {
            const avgDuration = completed.reduce((sum, m) =>
                sum + (m.record.execution?.actualDurationSec ?? 0), 0) / completed.length;
            if (avgDuration > 0) {
                suggestions.push({
                    type: 'param_hint',
                    message: `类似任务平均执行时间 ${avgDuration.toFixed(1)}s`,
                    source: completed[0].record.id,
                    confidence: Math.min(...completed.map(m => m.score)),
                });
            }
        }

        return suggestions;
    }

    private computeScore(current: TaskContext, record: PersistedTaskRecord): number {
        let score = 0;
        let weights = 0;

        // Entity type match (weight: 0.3)
        const currentCategories = new Set(current.entities.map(e => e.category));
        const recordCategories = new Set(record.entities.map(e => e.category));
        const intersection = [...currentCategories].filter(c => recordCategories.has(c));
        const union = new Set([...currentCategories, ...recordCategories]);
        const entityScore = union.size > 0 ? intersection.length / union.size : 0;
        score += entityScore * 0.3;
        weights += 0.3;

        // Context features similarity (weight: 0.5)
        const featureScore = this.featureSimilarity(
            current.contextFeatures,
            record.contextFeatures,
        );
        score += featureScore * 0.5;
        weights += 0.5;

        // Recency bonus (weight: 0.2) — more recent = higher score
        const ageMs = Date.now() - record.completedAt;
        const ageDays = ageMs / (1000 * 60 * 60 * 24);
        const recencyScore = Math.max(0, 1 - ageDays / 30);
        score += recencyScore * 0.2;
        weights += 0.2;

        return weights > 0 ? score / weights : 0;
    }

    private featureSimilarity(
        a: Record<string, unknown>,
        b: Record<string, unknown>,
    ): number {
        const numKeysA = Object.entries(a).filter(([, v]) => typeof v === 'number');
        const numKeysB = Object.entries(b).filter(([, v]) => typeof v === 'number');

        if (numKeysA.length === 0 && numKeysB.length === 0) return 0.5;

        const commonKeys = numKeysA
            .filter(([k]) => typeof b[k] === 'number')
            .map(([k]) => k);

        if (commonKeys.length === 0) return 0.3;

        let sumSqDiff = 0;
        let sumSqMax = 0;

        for (const key of commonKeys) {
            const va = a[key] as number;
            const vb = b[key] as number;
            const maxVal = Math.max(Math.abs(va), Math.abs(vb), 1);
            const normalizedDiff = (va - vb) / maxVal;
            sumSqDiff += normalizedDiff * normalizedDiff;
            sumSqMax += 1;
        }

        const distance = Math.sqrt(sumSqDiff / sumSqMax);
        return Math.max(0, 1 - distance);
    }

    private formatTimeAgo(timestamp: number): string {
        const diffMs = Date.now() - timestamp;
        const minutes = Math.floor(diffMs / 60000);
        if (minutes < 60) return `${minutes} 分钟前`;
        const hours = Math.floor(minutes / 60);
        if (hours < 24) return `${hours} 小时前`;
        const days = Math.floor(hours / 24);
        return `${days} 天前`;
    }
}
