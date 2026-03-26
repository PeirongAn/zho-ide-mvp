import * as React from 'react';

interface ModeSimilarityMatrixProps {
    backendUrl: string;
}

interface SimilarityData {
    matrix: number[][];
    labels: string[];
    message?: string;
}

function simToColor(v: number): string {
    const t = Math.max(0, Math.min(1, v));
    const r = Math.round(75 + 180 * (1 - t));
    const g = Math.round(75 + 180 * t);
    return `rgb(${r}, ${g}, 120)`;
}

export function ModeSimilarityMatrix({ backendUrl }: ModeSimilarityMatrixProps) {
    const [data, setData] = React.useState<SimilarityData | null>(null);
    const [error, setError] = React.useState<string | null>(null);

    const fetchData = React.useCallback(async () => {
        try {
            setError(null);
            const resp = await fetch(`${backendUrl}/api/v1/experiment/gp/mode-similarity`);
            if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
            setData(await resp.json());
        } catch (e: any) {
            setError(e.message ?? String(e));
        }
    }, [backendUrl]);

    React.useEffect(() => { fetchData(); }, [fetchData]);

    if (error) return <div style={{ padding: 8, color: '#E85D75', fontSize: 12 }}>模式相似度: {error}</div>;
    if (!data) return <div style={{ padding: 8, color: '#888', fontSize: 12 }}>加载中...</div>;

    const labels = data.labels ?? ['mode1', 'mode2', 'mode3', 'mode4', 'mode5'];
    const SHORT_LABELS = ['auto', 'supv', 'appr', 'plan', 'rctl'];

    return (
        <div style={{ padding: 8, fontSize: 12 }}>
            <div style={{ fontWeight: 700, marginBottom: 6, display: 'flex', alignItems: 'center', gap: 8 }}>
                模式相似度矩阵 (5×5)
                <button onClick={fetchData} style={{ padding: '2px 6px', cursor: 'pointer', fontSize: 11 }}>↻</button>
            </div>

            {data.message && <div style={{ color: '#888', marginBottom: 4 }}>{data.message}</div>}

            <table style={{ borderCollapse: 'collapse', textAlign: 'center' }}>
                <thead>
                    <tr>
                        <th style={{ padding: '4px 6px' }} />
                        {SHORT_LABELS.map((l, i) => (
                            <th key={i} style={{ padding: '4px 6px', fontWeight: 600, fontSize: 10 }} title={labels[i]}>{l}</th>
                        ))}
                    </tr>
                </thead>
                <tbody>
                    {data.matrix.map((row, yi) => (
                        <tr key={yi}>
                            <td style={{ padding: '4px 6px', fontWeight: 600, fontSize: 10 }} title={labels[yi]}>{SHORT_LABELS[yi]}</td>
                            {row.map((val, xi) => (
                                <td key={xi}
                                    title={`${labels[yi]} ↔ ${labels[xi]}: ${val.toFixed(3)}`}
                                    style={{
                                        padding: 0,
                                        width: 44, height: 44,
                                        background: simToColor(val),
                                        color: val > 0.5 ? '#fff' : '#333',
                                        fontWeight: yi === xi ? 700 : 400,
                                        fontSize: 11,
                                        border: '1px solid rgba(255,255,255,0.2)',
                                    }}>
                                    {val.toFixed(2)}
                                </td>
                            ))}
                        </tr>
                    ))}
                </tbody>
            </table>

            <div style={{ marginTop: 6, fontSize: 10, color: '#888' }}>
                值越接近 1.0 表示两模式在绩效表现上越相似
            </div>
        </div>
    );
}
