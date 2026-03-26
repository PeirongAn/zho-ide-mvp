import * as React from 'react';

interface UncertaintyHeatmapProps {
    backendUrl: string;
}

interface HeatmapData {
    dim_x: string;
    dim_y: string;
    x_values: number[];
    y_values: number[];
    mode_idx: number;
    z_obj_mean: number[][];
    z_obj_std: number[][];
    z_safety_mean: number[][];
    z_safety_std: number[][];
}

type Layer = 'obj_mean' | 'obj_std' | 'safety_mean' | 'safety_std';

const LAYER_LABELS: Record<Layer, string> = {
    obj_mean: '绩效均值',
    obj_std: '绩效不确定性',
    safety_mean: '安全均值',
    safety_std: '安全不确定性',
};

function valueToColor(value: number, min: number, max: number, layer: Layer): string {
    const t = max > min ? (value - min) / (max - min) : 0.5;
    if (layer === 'obj_mean' || layer === 'safety_mean') {
        const r = Math.round(255 * (1 - t));
        const g = Math.round(255 * t);
        return `rgb(${r}, ${g}, 80)`;
    }
    // Uncertainty: low=blue, high=red
    const r = Math.round(255 * t);
    const b = Math.round(255 * (1 - t));
    return `rgb(${r}, 60, ${b})`;
}

function getMinMax(matrix: number[][]): [number, number] {
    let min = Infinity, max = -Infinity;
    for (const row of matrix) {
        for (const v of row) {
            if (v < min) min = v;
            if (v > max) max = v;
        }
    }
    return [min, max];
}

export function UncertaintyHeatmap({ backendUrl }: UncertaintyHeatmapProps) {
    const [data, setData] = React.useState<HeatmapData | null>(null);
    const [layer, setLayer] = React.useState<Layer>('obj_std');
    const [modeIdx, setModeIdx] = React.useState(3);
    const [dimX, setDimX] = React.useState('complexity');
    const [dimY, setDimY] = React.useState('urgency');
    const [error, setError] = React.useState<string | null>(null);
    const [loading, setLoading] = React.useState(false);

    const fetchData = React.useCallback(async () => {
        setLoading(true);
        setError(null);
        try {
            const url = `${backendUrl}/api/v1/experiment/gp/uncertainty?dim_x=${dimX}&dim_y=${dimY}&mode_idx=${modeIdx}&resolution=15`;
            const resp = await fetch(url);
            if (!resp.ok) {
                const body = await resp.text();
                throw new Error(body || `HTTP ${resp.status}`);
            }
            setData(await resp.json());
        } catch (e: any) {
            setError(e.message ?? String(e));
        } finally {
            setLoading(false);
        }
    }, [backendUrl, dimX, dimY, modeIdx]);

    React.useEffect(() => { fetchData(); }, [fetchData]);

    const matrix = React.useMemo(() => {
        if (!data) return null;
        const map: Record<Layer, number[][]> = {
            obj_mean: data.z_obj_mean,
            obj_std: data.z_obj_std,
            safety_mean: data.z_safety_mean,
            safety_std: data.z_safety_std,
        };
        return map[layer];
    }, [data, layer]);

    const [min, max] = React.useMemo(() => matrix ? getMinMax(matrix) : [0, 1], [matrix]);

    const MODE_NAMES = ['autonomous', 'supervised', 'approve', 'plan_execute', 'remote_control'];
    const FEATURES = ['complexity', 'urgency', 'risk', 'ambiguity', 'time_pressure', 'cognitive_switch_cost'];

    return (
        <div style={{ padding: 8, fontSize: 12 }}>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 8, flexWrap: 'wrap' }}>
                <span style={{ fontWeight: 700 }}>不确定性热力图</span>

                <select value={layer} onChange={e => setLayer(e.target.value as Layer)}
                    style={{ fontSize: 11, padding: '2px 4px' }}>
                    {(Object.keys(LAYER_LABELS) as Layer[]).map(k => (
                        <option key={k} value={k}>{LAYER_LABELS[k]}</option>
                    ))}
                </select>

                <select value={modeIdx} onChange={e => setModeIdx(Number(e.target.value))}
                    style={{ fontSize: 11, padding: '2px 4px' }}>
                    {MODE_NAMES.map((name, i) => (
                        <option key={i + 1} value={i + 1}>{name}</option>
                    ))}
                </select>

                <select value={dimX} onChange={e => setDimX(e.target.value)}
                    style={{ fontSize: 11, padding: '2px 4px' }}>
                    {FEATURES.filter(f => f !== dimY).map(f => (
                        <option key={f} value={f}>{f}</option>
                    ))}
                </select>
                <span>×</span>
                <select value={dimY} onChange={e => setDimY(e.target.value)}
                    style={{ fontSize: 11, padding: '2px 4px' }}>
                    {FEATURES.filter(f => f !== dimX).map(f => (
                        <option key={f} value={f}>{f}</option>
                    ))}
                </select>

                <button onClick={fetchData} style={{ padding: '2px 8px', cursor: 'pointer' }}>↻</button>
            </div>

            {loading && <div style={{ color: '#888' }}>加载中...</div>}
            {error && <div style={{ color: '#E85D75' }}>错误: {error}</div>}

            {matrix && data && (
                <div style={{ display: 'flex', gap: 12 }}>
                    <div style={{ position: 'relative' }}>
                        <div style={{ fontSize: 10, color: '#888', marginBottom: 2, textAlign: 'center' }}>
                            {dimX} →
                        </div>
                        <div style={{ display: 'flex' }}>
                            <div style={{ writingMode: 'vertical-rl', transform: 'rotate(180deg)', fontSize: 10, color: '#888', marginRight: 2, display: 'flex', alignItems: 'center' }}>
                                {dimY} →
                            </div>
                            <div style={{ display: 'grid', gridTemplateColumns: `repeat(${data.x_values.length}, 1fr)`, gap: 1, width: 300, height: 300 }}>
                                {matrix.map((row, yi) =>
                                    row.map((val, xi) => (
                                        <div
                                            key={`${yi}-${xi}`}
                                            title={`${dimX}=${data.x_values[xi]?.toFixed(2)}, ${dimY}=${data.y_values[yi]?.toFixed(2)}\n${LAYER_LABELS[layer]}: ${val.toFixed(4)}`}
                                            style={{
                                                background: valueToColor(val, min, max, layer),
                                                aspectRatio: '1',
                                                borderRadius: 1,
                                            }}
                                        />
                                    ))
                                )}
                            </div>
                        </div>
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between', height: 300 }}>
                        <div style={{
                            width: 16, flex: 1,
                            background: layer.includes('std')
                                ? 'linear-gradient(to bottom, rgb(255,60,0), rgb(0,60,255))'
                                : 'linear-gradient(to bottom, rgb(0,255,80), rgb(255,0,80))',
                            borderRadius: 4,
                        }} />
                        <div style={{ fontSize: 10, color: '#888' }}>{max.toFixed(3)}</div>
                        <div style={{ fontSize: 10, color: '#888' }}>{min.toFixed(3)}</div>
                    </div>
                </div>
            )}
        </div>
    );
}
