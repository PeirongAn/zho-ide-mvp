import * as React from 'react';
import { UncertaintyHeatmap } from './uncertainty-heatmap';
import { ModeSimilarityMatrix } from './mode-similarity-matrix';
import { ExperimentSuggestionCard } from './experiment-suggestion-card';

interface DemoScenarioDashboardProps {
    backendUrl: string;
}

interface BoundaryInfo {
    equations: Record<string, string>;
}

interface LearnResult {
    overall_r_squared: number;
    sample_count: number;
    segments: Record<string, any>;
}

interface ExperimentCount {
    count: number;
}

export function DemoScenarioDashboard({ backendUrl }: DemoScenarioDashboardProps) {
    const [expCount, setExpCount] = React.useState<number>(0);
    const [boundary, setBoundary] = React.useState<BoundaryInfo | null>(null);
    const [learnResult, setLearnResult] = React.useState<LearnResult | null>(null);
    const [learnLoading, setLearnLoading] = React.useState(false);
    const [error, setError] = React.useState<string | null>(null);

    const fetchCount = React.useCallback(async () => {
        try {
            const resp = await fetch(`${backendUrl}/api/v1/experiment/count`);
            if (resp.ok) {
                const data: ExperimentCount = await resp.json();
                setExpCount(data.count);
            }
        } catch { /* ignore */ }
    }, [backendUrl]);

    const fetchBoundary = React.useCallback(async () => {
        try {
            const resp = await fetch(`${backendUrl}/api/v1/experiment/boundary`);
            if (resp.ok) setBoundary(await resp.json());
        } catch { /* ignore */ }
    }, [backendUrl]);

    const triggerLearn = React.useCallback(async () => {
        setLearnLoading(true);
        setError(null);
        try {
            const resp = await fetch(`${backendUrl}/api/v1/experiment/learn`, { method: 'POST' });
            if (!resp.ok) throw new Error(await resp.text());
            setLearnResult(await resp.json());
            fetchBoundary();
        } catch (e: any) {
            setError(e.message ?? String(e));
        } finally {
            setLearnLoading(false);
        }
    }, [backendUrl, fetchBoundary]);

    const applyToGraph = React.useCallback(async () => {
        try {
            const resp = await fetch(`${backendUrl}/api/v1/experiment/apply`, { method: 'POST' });
            if (!resp.ok) throw new Error(await resp.text());
            alert('已应用到超图和 ontology');
        } catch (e: any) {
            setError(e.message ?? String(e));
        }
    }, [backendUrl]);

    React.useEffect(() => { fetchCount(); fetchBoundary(); }, [fetchCount, fetchBoundary]);

    return (
        <div style={{ height: '100%', overflow: 'auto', fontSize: 12 }}>
            {/* Header */}
            <div style={{
                padding: '10px 12px',
                background: 'linear-gradient(135deg, #1a1a2e 0%, #16213e 100%)',
                color: '#fff',
                display: 'flex', justifyContent: 'space-between', alignItems: 'center',
            }}>
                <div>
                    <div style={{ fontSize: 16, fontWeight: 700 }}>找炸弹场景演示仪表盘</div>
                    <div style={{ fontSize: 11, opacity: 0.8 }}>2 robot dogs + 1 operator · L_Convolution_Blockout</div>
                </div>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                    <div style={{
                        background: 'rgba(255,255,255,0.15)', borderRadius: 6, padding: '4px 10px',
                    }}>
                        实验数据: <strong>{expCount}</strong> 条
                    </div>
                    <button onClick={fetchCount}
                        style={{ padding: '4px 8px', cursor: 'pointer', background: 'rgba(255,255,255,0.2)', color: '#fff', border: 'none', borderRadius: 4 }}>
                        ↻
                    </button>
                </div>
            </div>

            {error && (
                <div style={{ padding: 8, color: '#E85D75', background: '#FFF0F0' }}>{error}</div>
            )}

            {/* Learn controls */}
            <div style={{
                padding: '8px 12px', display: 'flex', gap: 8, alignItems: 'center',
                borderBottom: '1px solid var(--theia-border-color, #ddd)',
                background: 'var(--theia-editor-background, #f8f9fa)',
            }}>
                <button onClick={triggerLearn} disabled={learnLoading}
                    style={{
                        padding: '4px 14px', cursor: 'pointer',
                        background: '#4A90D9', color: '#fff', border: 'none', borderRadius: 4,
                        fontWeight: 600,
                    }}>
                    {learnLoading ? '学习中...' : 'Phase A 学习'}
                </button>

                {learnResult && (
                    <span style={{ color: learnResult.overall_r_squared >= 0.3 ? '#4CAF50' : '#FF9800' }}>
                        R² = {learnResult.overall_r_squared.toFixed(3)} · {learnResult.sample_count} 样本
                    </span>
                )}

                <button onClick={applyToGraph}
                    style={{
                        padding: '4px 14px', cursor: 'pointer',
                        background: '#7B61FF', color: '#fff', border: 'none', borderRadius: 4,
                    }}>
                    应用到超图
                </button>
            </div>

            {/* Main grid */}
            <div style={{
                display: 'grid',
                gridTemplateColumns: '1fr 1fr',
                gridTemplateRows: 'auto auto',
                gap: 1,
                background: 'var(--theia-border-color, #ddd)',
            }}>
                {/* Top left: Boundary equations */}
                <div style={{ background: 'var(--theia-editor-background, #fff)', padding: 8 }}>
                    <div style={{ fontWeight: 700, marginBottom: 6, color: '#4A90D9' }}>边界方程</div>
                    {boundary && Object.keys(boundary.equations).length > 0 ? (
                        <div style={{ fontFamily: 'monospace', fontSize: 11 }}>
                            {Object.entries(boundary.equations).map(([mode, eq]) => (
                                <div key={mode} style={{
                                    marginBottom: 4, padding: '3px 6px',
                                    background: 'rgba(74,144,217,0.08)', borderRadius: 3,
                                    whiteSpace: 'pre-wrap', lineHeight: 1.4,
                                }}>
                                    <strong>Mode {mode}:</strong> {eq}
                                </div>
                            ))}
                        </div>
                    ) : (
                        <div style={{ color: '#888' }}>尚无边界方程（需先执行学习）</div>
                    )}
                </div>

                {/* Top right: Experiment suggestion */}
                <div style={{ background: 'var(--theia-editor-background, #fff)' }}>
                    <ExperimentSuggestionCard backendUrl={backendUrl} />
                </div>

                {/* Bottom left: Uncertainty heatmap */}
                <div style={{ background: 'var(--theia-editor-background, #fff)' }}>
                    <UncertaintyHeatmap backendUrl={backendUrl} />
                </div>

                {/* Bottom right: Mode similarity matrix */}
                <div style={{ background: 'var(--theia-editor-background, #fff)' }}>
                    <ModeSimilarityMatrix backendUrl={backendUrl} />
                </div>
            </div>
        </div>
    );
}
