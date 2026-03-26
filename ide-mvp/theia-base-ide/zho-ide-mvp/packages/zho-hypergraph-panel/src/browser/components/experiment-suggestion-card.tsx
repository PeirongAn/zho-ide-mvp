import * as React from 'react';

interface ExperimentSuggestionCardProps {
    backendUrl: string;
}

interface Suggestion {
    suggested_features: Record<string, number>;
    suggested_mode_idx: number;
    suggested_x: number;
    expected_obj_improvement: number;
    safety_probability: number;
    expected_information_gain: number;
    rationale: string;
}

interface AutoResult {
    status: string;
    suggestion: Suggestion;
    plan_id: string;
    safety_probability: number;
}

const MODE_NAMES: Record<number, string> = {
    1: 'autonomous', 2: 'supervised', 3: 'approve', 4: 'plan_execute', 5: 'remote_control',
};

export function ExperimentSuggestionCard({ backendUrl }: ExperimentSuggestionCardProps) {
    const [suggestion, setSuggestion] = React.useState<Suggestion | null>(null);
    const [autoResult, setAutoResult] = React.useState<AutoResult | null>(null);
    const [loading, setLoading] = React.useState(false);
    const [error, setError] = React.useState<string | null>(null);

    const fetchSuggestion = React.useCallback(async () => {
        setLoading(true);
        setError(null);
        try {
            const resp = await fetch(`${backendUrl}/api/v1/experiment/gp/suggest`, { method: 'POST' });
            if (!resp.ok) throw new Error(await resp.text());
            setSuggestion(await resp.json());
        } catch (e: any) {
            setError(e.message ?? String(e));
        } finally {
            setLoading(false);
        }
    }, [backendUrl]);

    const enableAutoMode = React.useCallback(async () => {
        setLoading(true);
        setError(null);
        try {
            const resp = await fetch(`${backendUrl}/api/v1/experiment/auto`, { method: 'POST' });
            if (!resp.ok) throw new Error(await resp.text());
            setAutoResult(await resp.json());
        } catch (e: any) {
            setError(e.message ?? String(e));
        } finally {
            setLoading(false);
        }
    }, [backendUrl]);

    const confirmPending = React.useCallback(async () => {
        try {
            const resp = await fetch(`${backendUrl}/api/v1/experiment/auto/confirm`, { method: 'POST' });
            if (!resp.ok) throw new Error(await resp.text());
            const result = await resp.json();
            if (result.confirmed) {
                setAutoResult(prev => prev ? { ...prev, status: 'auto' } : prev);
            }
        } catch (e: any) {
            setError(e.message ?? String(e));
        }
    }, [backendUrl]);

    React.useEffect(() => { fetchSuggestion(); }, [fetchSuggestion]);

    const safetyColor = (p: number) => p >= 0.9 ? '#4CAF50' : p >= 0.7 ? '#FF9800' : '#F44336';

    return (
        <div style={{ padding: 8, fontSize: 12 }}>
            <div style={{ fontWeight: 700, marginBottom: 8, display: 'flex', alignItems: 'center', gap: 8 }}>
                GP 实验推荐
                <button onClick={fetchSuggestion} disabled={loading}
                    style={{ padding: '2px 8px', cursor: 'pointer', fontSize: 11 }}>↻ 刷新建议</button>
                <button onClick={enableAutoMode} disabled={loading}
                    style={{ padding: '2px 8px', cursor: 'pointer', fontSize: 11, background: '#4A90D9', color: '#fff', border: 'none', borderRadius: 3 }}>
                    自动实验
                </button>
            </div>

            {loading && <div style={{ color: '#888' }}>计算中...</div>}
            {error && <div style={{ color: '#E85D75', marginBottom: 8 }}>错误: {error}</div>}

            {suggestion && (
                <div style={{
                    background: 'var(--theia-editor-background, #f8f9fa)',
                    border: '1px solid var(--theia-border-color, #ddd)',
                    borderRadius: 6, padding: 10, marginBottom: 8,
                }}>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '4px 12px', marginBottom: 8 }}>
                        <div>
                            <span style={{ color: '#888' }}>建议模式: </span>
                            <strong>{MODE_NAMES[suggestion.suggested_mode_idx] ?? `mode_${suggestion.suggested_mode_idx}`}</strong>
                        </div>
                        <div>
                            <span style={{ color: '#888' }}>建议 x: </span>
                            <strong>{suggestion.suggested_x.toFixed(3)}</strong>
                        </div>
                        <div>
                            <span style={{ color: '#888' }}>安全概率: </span>
                            <strong style={{ color: safetyColor(suggestion.safety_probability) }}>
                                {(suggestion.safety_probability * 100).toFixed(1)}%
                            </strong>
                        </div>
                        <div>
                            <span style={{ color: '#888' }}>预期改进: </span>
                            <strong>{suggestion.expected_obj_improvement.toFixed(4)}</strong>
                        </div>
                        <div>
                            <span style={{ color: '#888' }}>信息增益: </span>
                            <strong>{suggestion.expected_information_gain.toFixed(4)}</strong>
                        </div>
                    </div>

                    {Object.keys(suggestion.suggested_features).length > 0 && (
                        <div style={{ marginBottom: 6 }}>
                            <span style={{ color: '#888' }}>任务特征: </span>
                            {Object.entries(suggestion.suggested_features).map(([k, v]) => (
                                <span key={k} style={{
                                    display: 'inline-block', background: '#e8eaf6', borderRadius: 3,
                                    padding: '1px 5px', marginRight: 4, fontSize: 10,
                                }}>
                                    {k}={v.toFixed(2)}
                                </span>
                            ))}
                        </div>
                    )}

                    {suggestion.rationale && (
                        <div style={{ color: '#666', fontSize: 11, fontStyle: 'italic', borderTop: '1px dashed #ddd', paddingTop: 6 }}>
                            {suggestion.rationale}
                        </div>
                    )}
                </div>
            )}

            {autoResult && (
                <div style={{
                    border: `2px solid ${autoResult.status === 'auto' ? '#4CAF50' : '#FF9800'}`,
                    borderRadius: 6, padding: 8,
                }}>
                    <div style={{ fontWeight: 600, marginBottom: 4 }}>
                        自动模式: <span style={{ color: autoResult.status === 'auto' ? '#4CAF50' : '#FF9800' }}>
                            {autoResult.status === 'auto' ? '已自动执行' : '需人工确认'}
                        </span>
                    </div>
                    <div style={{ fontSize: 11, color: '#888' }}>
                        Plan ID: {autoResult.plan_id}
                    </div>
                    {autoResult.status === 'needs_confirmation' && (
                        <button onClick={confirmPending}
                            style={{ marginTop: 6, padding: '4px 12px', cursor: 'pointer', background: '#4CAF50', color: '#fff', border: 'none', borderRadius: 3 }}>
                            确认执行
                        </button>
                    )}
                </div>
            )}
        </div>
    );
}
