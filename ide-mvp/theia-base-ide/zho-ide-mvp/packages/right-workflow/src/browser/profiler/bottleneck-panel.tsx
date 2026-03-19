/**
 * bottleneck-panel.tsx — 任务瓶颈分析面板
 *
 * 数据源: `profiler_bottlenecks` WebSocket 消息 (from Zenoh zho/bt/profiler/bottlenecks)
 *
 * 展示：
 *   - 健康分数仪表盘
 *   - 瓶颈列表（按严重程度排序）
 *   - 每个瓶颈：节点名、执行体、耗时、占比、优化建议
 */

import * as React from 'react';

// ── Types ─────────────────────────────────────────────────────────────────────

export interface Bottleneck {
    node_id: string;
    node_name: string;
    entity_id: string;
    severity: 'critical' | 'high' | 'medium' | 'low';
    duration_ms: number;
    total_pct: number;       // 0–100, percentage of total task duration
    bottleneck_type: string; // e.g. 'long_running' | 'repeated_failure' | 'idle_wait'
    suggestion?: string;
}

export interface BottleneckData {
    task_id: string;
    health_score: number;    // 0–100
    total_duration_ms: number;
    bottlenecks: Bottleneck[];
    summary?: string;
}

interface BottleneckPanelProps {
    data: BottleneckData | null;
    /** Called when a bottleneck is selected — parent can highlight BT node */
    onNodeSelect?: (nodeId: string) => void;
    highlightedNodeId?: string | null;
}

// ── Severity meta ─────────────────────────────────────────────────────────────

const SEVERITY_META: Record<Bottleneck['severity'], { label: string; color: string; rank: number }> = {
    critical: { label: '严重', color: '#ef5350', rank: 0 },
    high:     { label: '高',   color: '#ff9800', rank: 1 },
    medium:   { label: '中',   color: '#ffc107', rank: 2 },
    low:      { label: '低',   color: '#66bb6a', rank: 3 },
};

const TYPE_LABELS: Record<string, string> = {
    long_running:     '耗时过长',
    repeated_failure: '反复失败',
    idle_wait:        '空等待',
    human_delay:      '人工延迟',
    resource_blocked: '资源阻塞',
};

// ── Health Gauge ──────────────────────────────────────────────────────────────

function HealthGauge({ score }: { score: number }): React.ReactElement {
    const clamped = Math.max(0, Math.min(100, score));
    const color = clamped >= 80 ? '#66bb6a' : clamped >= 50 ? '#ffc107' : '#ef5350';
    const label = clamped >= 80 ? '良好' : clamped >= 50 ? '一般' : '较差';

    // SVG arc gauge (half-circle)
    const R = 44;
    const cx = 52, cy = 52;
    const startAngle = -180;
    const sweepAngle = 180 * (clamped / 100);
    const toRad = (d: number) => (d * Math.PI) / 180;
    const x1 = cx + R * Math.cos(toRad(startAngle));
    const y1 = cy + R * Math.sin(toRad(startAngle));
    const x2 = cx + R * Math.cos(toRad(startAngle + sweepAngle));
    const y2 = cy + R * Math.sin(toRad(startAngle + sweepAngle));
    const largeArc = sweepAngle > 180 ? 1 : 0;

    return (
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', padding: '8px 0' } as any}>
            <svg width={104} height={60} style={{ overflow: 'visible' } as any}>
                {/* background arc */}
                <path
                    d={`M ${cx - R} ${cy} A ${R} ${R} 0 0 1 ${cx + R} ${cy}`}
                    fill="none" stroke="#333" strokeWidth={8} strokeLinecap="round"
                />
                {/* foreground arc */}
                {clamped > 0 && (
                    <path
                        d={`M ${x1} ${y1} A ${R} ${R} 0 ${largeArc} 1 ${x2} ${y2}`}
                        fill="none" stroke={color} strokeWidth={8} strokeLinecap="round"
                    />
                )}
            </svg>
            <div style={{ marginTop: -12, textAlign: 'center' } as any}>
                <div style={{ fontSize: 22, fontWeight: 700, color } as any}>{clamped}</div>
                <div style={{ fontSize: 11, color: '#888' } as any}>健康分 · {label}</div>
            </div>
        </div>
    );
}

// ── Bottleneck Row ────────────────────────────────────────────────────────────

function BottleneckRow({
    bn, isHighlighted, onClick,
}: {
    bn: Bottleneck;
    isHighlighted: boolean;
    onClick: () => void;
}): React.ReactElement {
    const [expanded, setExpanded] = React.useState(false);
    const meta = SEVERITY_META[bn.severity] || SEVERITY_META.low;
    const typeLabel = TYPE_LABELS[bn.bottleneck_type] || bn.bottleneck_type;
    const dur = bn.duration_ms >= 1000
        ? `${(bn.duration_ms / 1000).toFixed(1)}s`
        : `${bn.duration_ms}ms`;

    return (
        <div
            style={{
                border: `1px solid ${isHighlighted ? meta.color : '#333'}`,
                borderRadius: 6, marginBottom: 6,
                background: isHighlighted ? '#1a1a2e' : '#12121e',
                overflow: 'hidden',
                transition: 'border-color 0.2s',
            } as any}
        >
            <div
                onClick={() => { onClick(); setExpanded(v => !v); }}
                style={{ cursor: 'pointer', padding: '7px 10px', display: 'flex', alignItems: 'center', gap: 8 } as any}
            >
                {/* Severity badge */}
                <span style={{
                    fontSize: 10, fontWeight: 700, color: meta.color,
                    border: `1px solid ${meta.color}`, borderRadius: 3,
                    padding: '1px 5px', flexShrink: 0,
                } as any}>{meta.label}</span>

                {/* Name */}
                <span style={{ flex: 1, fontSize: 12, color: '#e0e0e0', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } as any}>
                    {bn.node_name}
                </span>

                {/* Duration */}
                <span style={{ fontSize: 11, color: meta.color, flexShrink: 0 } as any}>{dur}</span>

                {/* Percentage bar */}
                <div style={{ width: 60, height: 6, background: '#333', borderRadius: 3, flexShrink: 0, overflow: 'hidden' } as any}>
                    <div style={{
                        width: `${Math.min(100, bn.total_pct)}%`, height: '100%',
                        background: meta.color, borderRadius: 3,
                    } as any} />
                </div>
                <span style={{ fontSize: 10, color: '#888', flexShrink: 0, minWidth: 30, textAlign: 'right' } as any}>
                    {bn.total_pct.toFixed(0)}%
                </span>

                <span className={`codicon codicon-chevron-${expanded ? 'up' : 'down'}`} style={{ color: '#666', fontSize: 12 } as any} />
            </div>

            {expanded && (
                <div style={{ padding: '6px 10px 10px', borderTop: '1px solid #2a2a3a', fontSize: 11, color: '#aaa' } as any}>
                    <div style={{ marginBottom: 3 } as any}>
                        <span style={{ color: '#666' } as any}>执行体: </span>{bn.entity_id}
                    </div>
                    <div style={{ marginBottom: 3 } as any}>
                        <span style={{ color: '#666' } as any}>类型: </span>
                        <span style={{ color: '#ffa726' } as any}>{typeLabel}</span>
                    </div>
                    {bn.suggestion && (
                        <div style={{
                            marginTop: 6, padding: '5px 8px',
                            background: '#1a2a1a', border: '1px solid #2e4a2e',
                            borderRadius: 4, color: '#a5d6a7', lineHeight: 1.5,
                        } as any}>
                            💡 {bn.suggestion}
                        </div>
                    )}
                </div>
            )}
        </div>
    );
}

// ── Main Component ────────────────────────────────────────────────────────────

export function BottleneckPanel({ data, onNodeSelect, highlightedNodeId }: BottleneckPanelProps): React.ReactElement {
    if (!data) {
        return (
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: 100, color: '#888', fontSize: 13 } as any}>
                暂无瓶颈分析数据。任务执行完成后结果将在此显示。
            </div>
        );
    }

    const sorted = [...data.bottlenecks].sort(
        (a, b) => (SEVERITY_META[a.severity]?.rank ?? 9) - (SEVERITY_META[b.severity]?.rank ?? 9)
    );

    const totalDurStr = data.total_duration_ms >= 1000
        ? `${(data.total_duration_ms / 1000).toFixed(1)}s`
        : `${data.total_duration_ms}ms`;

    return (
        <div style={{ padding: '8px 12px', fontFamily: 'var(--theia-ui-font-family, sans-serif)' } as any}>
            {/* Health score */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 16, marginBottom: 8 } as any}>
                <HealthGauge score={data.health_score} />
                <div style={{ flex: 1 } as any}>
                    <div style={{ fontSize: 11, color: '#888', marginBottom: 3 } as any}>
                        总执行时间: <span style={{ color: '#e0e0e0' } as any}>{totalDurStr}</span>
                    </div>
                    <div style={{ fontSize: 11, color: '#888', marginBottom: 3 } as any}>
                        瓶颈数量: <span style={{ color: '#ffa726' } as any}>{sorted.length}</span>
                    </div>
                    {data.summary && (
                        <div style={{ fontSize: 11, color: '#aaa', lineHeight: 1.5, marginTop: 4 } as any}>
                            {data.summary}
                        </div>
                    )}
                </div>
            </div>

            {/* Bottleneck list */}
            {sorted.length === 0 ? (
                <div style={{ color: '#66bb6a', fontSize: 12, textAlign: 'center', padding: 12 } as any}>
                    ✓ 未发现显著瓶颈，执行效率良好
                </div>
            ) : (
                <>
                    <div style={{ fontSize: 11, color: '#666', marginBottom: 6 } as any}>
                        瓶颈项 (按严重程度)
                    </div>
                    {sorted.map(bn => (
                        <BottleneckRow
                            key={bn.node_id}
                            bn={bn}
                            isHighlighted={bn.node_id === highlightedNodeId}
                            onClick={() => onNodeSelect?.(bn.node_id)}
                        />
                    ))}
                </>
            )}
        </div>
    );
}
