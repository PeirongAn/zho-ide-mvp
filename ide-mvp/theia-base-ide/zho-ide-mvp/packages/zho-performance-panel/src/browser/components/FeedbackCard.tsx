/**
 * FeedbackCard — 任务完成后的人类评分卡片
 *
 * 展示自动采集的执行指标，并提供 1-5 星评分、标签选择和文字评语输入。
 */

import * as React from 'react';
import type { AutoFeedbackMetrics } from 'zho-core/lib/common/task-context';

export interface FeedbackCardProps {
    taskName: string;
    entityName: string;
    autoMetrics: AutoFeedbackMetrics;
    onSubmit: (score: number, tags: string[], comment: string) => void;
    onDismiss: () => void;
}

const PRESET_TAGS = ['路径合理', '速度适当', '避障良好', '时间准确', '路径过长', '速度过快', '避障不足', '偏差过大'];

export const FeedbackCard: React.FC<FeedbackCardProps> = ({
    taskName, entityName, autoMetrics, onSubmit, onDismiss,
}) => {
    const [score, setScore] = React.useState(0);
    const [selectedTags, setSelectedTags] = React.useState<string[]>([]);
    const [comment, setComment] = React.useState('');

    const toggleTag = (tag: string) => {
        setSelectedTags(prev =>
            prev.includes(tag) ? prev.filter(t => t !== tag) : [...prev, tag]
        );
    };

    const handleSubmit = () => {
        if (score === 0) return;
        onSubmit(score, selectedTags, comment);
    };

    const outcomeLabel = autoMetrics.outcome === 'success' ? '成功'
        : autoMetrics.outcome === 'partial' ? '部分完成' : '失败';
    const outcomeClass = autoMetrics.outcome === 'success' ? 'fb-outcome-success'
        : autoMetrics.outcome === 'failed' ? 'fb-outcome-failed' : 'fb-outcome-partial';

    return (
        <div className="fb-card">
            <div className="fb-card-header">
                <span className="fb-card-title">任务评估: {taskName}</span>
                <span className="fb-card-entity">{entityName}</span>
                <button className="fb-dismiss" onClick={onDismiss} title="关闭">×</button>
            </div>

            <div className="fb-auto-metrics">
                <div className="fb-metric-row">
                    <span className="fb-metric-label">结果</span>
                    <span className={`fb-metric-value ${outcomeClass}`}>{outcomeLabel}</span>
                </div>
                <div className="fb-metric-row">
                    <span className="fb-metric-label">完成率</span>
                    <span className="fb-metric-value">{(autoMetrics.completionRate * 100).toFixed(0)}%</span>
                </div>
                <div className="fb-metric-row">
                    <span className="fb-metric-label">用时效率</span>
                    <span className="fb-metric-value">{autoMetrics.timeEfficiency.toFixed(2)}</span>
                </div>
                {autoMetrics.avgDeviation !== undefined && (
                    <div className="fb-metric-row">
                        <span className="fb-metric-label">平均偏差</span>
                        <span className="fb-metric-value">{autoMetrics.avgDeviation.toFixed(1)}m</span>
                    </div>
                )}
            </div>

            <div className="fb-rating">
                <span className="fb-rating-label">您的评分</span>
                <div className="fb-stars">
                    {[1, 2, 3, 4, 5].map(s => (
                        <span
                            key={s}
                            className={`fb-star ${s <= score ? 'fb-star-active' : ''}`}
                            onClick={() => setScore(s)}
                        >★</span>
                    ))}
                </div>
            </div>

            <div className="fb-tags">
                {PRESET_TAGS.map(tag => (
                    <button
                        key={tag}
                        className={`fb-tag ${selectedTags.includes(tag) ? 'fb-tag-active' : ''}`}
                        onClick={() => toggleTag(tag)}
                    >{tag}</button>
                ))}
            </div>

            <div className="fb-comment">
                <input
                    type="text"
                    className="fb-comment-input"
                    placeholder="备注（可选）"
                    value={comment}
                    onChange={e => setComment(e.target.value)}
                    onKeyDown={e => { if (e.key === 'Enter') handleSubmit(); }}
                />
            </div>

            <div className="fb-actions">
                <button
                    className="fb-submit"
                    disabled={score === 0}
                    onClick={handleSubmit}
                >提交评估</button>
            </div>
        </div>
    );
};
