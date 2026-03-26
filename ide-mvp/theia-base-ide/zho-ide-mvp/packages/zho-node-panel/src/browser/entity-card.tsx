import * as React from 'react';
import { EntityMeta } from '../common/protocol';

const CATEGORY_ICONS: Record<string, string> = {
    human: 'codicon codicon-person',
    machine: 'codicon codicon-server',
    object: 'codicon codicon-package',
};

// ── FSM state color coding ──────────────────────────────────────────────────

const FSM_STATE_COLORS: Record<string, string> = {
    // Robot FSM
    idle:          '#9e9e9e',
    moving:        '#42a5f5',
    scanning:      '#26a69a',
    target_marked: '#66bb6a',
    disarming:     '#ffa726',
    stuck:         '#ff7043',
    sensor_fault:  '#ef5350',
    battery_low:   '#ffcc02',
    offline:       '#616161',
    // Human FSM
    standby:        '#9e9e9e',
    reviewing:      '#7986cb',
    deciding:       '#ab47bc',
    executing:      '#42a5f5',
    resting:        '#80cbc4',
    unavailable:    '#ef5350',
    // Skill Model: waiting for human param input
    waiting_params: '#e65100',
};

function fsmStateColor(state: string): string {
    return FSM_STATE_COLORS[state.toLowerCase()] ?? '#9e9e9e';
}

// ── Mode badge colors ────────────────────────────────────────────────────────

const MODE_COLORS: Record<string, { bg: string; fg: string; label: string }> = {
    autonomous:     { bg: '#1b5e20', fg: '#81c784', label: 'A' },
    supervised:     { bg: '#e65100', fg: '#ffb74d', label: 'S' },
    remote_control: { bg: '#b71c1c', fg: '#ef9a9a', label: 'R' },
};

// ── Capability tag ────────────────────────────────────────────────────────────

function CapTag({ label, enabled, mode, proficiency }: {
    label: string;
    enabled: boolean;
    mode?: string;
    proficiency?: number;
}): React.ReactElement {
    const modeStyle = mode ? MODE_COLORS[mode] : undefined;
    return (
        <span style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 3,
            fontSize: 9,
            padding: '1px 5px',
            borderRadius: 3,
            marginRight: 3,
            marginBottom: 2,
            background: enabled ? '#1a3a5a' : '#2a2a2a',
            border: `1px solid ${enabled ? '#1976d2' : '#444'}`,
            color: enabled ? '#90caf9' : '#666',
            textDecoration: enabled ? 'none' : 'line-through',
            whiteSpace: 'nowrap',
        } as any}>
            {modeStyle && (
                <span style={{
                    display: 'inline-block',
                    width: 12, height: 12, lineHeight: '12px',
                    textAlign: 'center', fontSize: 8, fontWeight: 700,
                    borderRadius: 2,
                    background: modeStyle.bg, color: modeStyle.fg,
                    flexShrink: 0,
                } as any} title={mode}>
                    {modeStyle.label}
                </span>
            )}
            {label}
            {proficiency !== undefined && proficiency < 1.0 && (
                <span style={{
                    display: 'inline-block',
                    width: 24, height: 4, borderRadius: 2,
                    background: '#333', overflow: 'hidden',
                    flexShrink: 0,
                } as any} title={`proficiency: ${(proficiency * 100).toFixed(0)}%`}>
                    <span style={{
                        display: 'block',
                        width: `${proficiency * 100}%`, height: '100%',
                        background: proficiency > 0.7 ? '#4caf50' : proficiency > 0.4 ? '#ff9800' : '#f44336',
                        borderRadius: 2,
                    } as any} />
                </span>
            )}
        </span>
    );
}

// ── Device type icons ─────────────────────────────────────────────────────────

const DEVICE_TYPE_ICONS: Record<string, string> = {
    ring:       'codicon codicon-circle-outline',
    xr_glasses: 'codicon codicon-eye',
    glove:      'codicon codicon-grabber',
    tablet:     'codicon codicon-device-mobile',
    headset:    'codicon codicon-unmute',
};

function deviceIcon(deviceType?: string): string {
    return (deviceType && DEVICE_TYPE_ICONS[deviceType]) || 'codicon codicon-plug';
}

// ── Owned-device sub-row ─────────────────────────────────────────────────────

function DeviceRow({ device }: { device: EntityMeta }): React.ReactElement {
    const isOnline = device.state?.toUpperCase() !== 'OFFLINE' && device.state !== 'disconnected';
    const dotColor = isOnline ? '#4caf50' : '#616161';
    const label = device.name || device.id;
    const icon = deviceIcon(device.deviceType);

    return (
        <div style={{
            display: 'flex',
            alignItems: 'center',
            gap: 5,
            marginTop: 3,
            paddingLeft: 6,
            borderLeft: '2px solid #2a2a4a',
        } as any}>
            <span style={{
                width: 6, height: 6, borderRadius: '50%',
                background: dotColor, flexShrink: 0,
            } as any} title={isOnline ? 'online' : 'offline'} />
            <span className={icon} style={{ fontSize: 10, color: '#888', flexShrink: 0 } as any} />
            <span style={{ fontSize: 10, color: '#ccc', flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } as any}
                title={device.id}>
                {label}
            </span>
            {device.deviceType && (
                <span style={{ fontSize: 9, color: '#555', flexShrink: 0 } as any}>
                    {device.deviceType.replace(/_/g, ' ')}
                </span>
            )}
        </div>
    );
}

// ── Main component ────────────────────────────────────────────────────────────

interface EntityCardProps {
    entity: EntityMeta;
    isHistorical?: boolean;
}

export const EntityCard: React.FC<EntityCardProps> = ({ entity, isHistorical }) => {
    const icon = CATEGORY_ICONS[entity.category] || CATEGORY_ICONS.object;
    const [capsExpanded, setCapsExpanded] = React.useState(false);

    const caps = entity.capabilities ?? [];
    const hasCaps = caps.length > 0;
    const visibleCaps = capsExpanded ? caps : caps.slice(0, 4);
    const hiddenCount = caps.length - 4;

    const fsmState = entity.fsmState;
    const fsmColor = fsmState ? fsmStateColor(fsmState) : undefined;

    const entityState = entity.state;

    return (
        <div className={`entity-card ${isHistorical ? 'historical' : ''}`}>
            {/* Header row */}
            <div className="entity-card-header">
                <span className={`entity-card-icon ${icon}`} />
                <span className="entity-card-name" title={entity.id}>{entity.name}</span>
                {entityState && (
                    <span style={{
                        fontSize: 9, marginLeft: 'auto', padding: '1px 5px',
                        borderRadius: 3, background: '#2a2a3a',
                        color: '#aaa', flexShrink: 0,
                    } as any}>{entityState}</span>
                )}
            </div>

            {/* Position */}
            {entity.position && typeof entity.position.x === 'number' && !isNaN(entity.position.x) && (
                <div className="entity-card-pos" title={`x=${entity.position.x}, y=${entity.position.y}, z=${entity.position.z}`}>
                    <span className="codicon codicon-location" style={{ fontSize: 10, marginRight: 3, opacity: 0.6 } as any} />
                    ({entity.position.x.toFixed(0)}, {(entity.position.y ?? 0).toFixed(0)}, {(entity.position.z ?? 0).toFixed(0)})
                </div>
            )}

            {/* FSM state badge (from HMTA py_trees) */}
            {fsmState && (
                <div style={{ display: 'flex', alignItems: 'center', gap: 5, marginTop: 3 } as any}>
                    {fsmState === 'waiting_params' ? (
                        <span className="codicon codicon-edit" style={{ fontSize: 10, color: fsmColor, flexShrink: 0 } as any} />
                    ) : (
                        <span style={{
                            width: 7, height: 7, borderRadius: '50%',
                            background: fsmColor, flexShrink: 0,
                            boxShadow: `0 0 4px ${fsmColor}`,
                        } as any} />
                    )}
                    <span style={{ fontSize: 10, color: fsmColor, fontWeight: 600 } as any}>
                        {fsmState === 'waiting_params' ? '等待参数' : fsmState.replace(/_/g, ' ')}
                    </span>
                    <span style={{ fontSize: 9, color: '#555', marginLeft: 'auto' } as any}>FSM</span>
                </div>
            )}

            {/* Capabilities */}
            {hasCaps && (
                <div style={{ marginTop: 4 } as any}>
                    <div
                        style={{ display: 'flex', flexWrap: 'wrap', lineHeight: 1.4 } as any}
                        onClick={e => { e.stopPropagation(); setCapsExpanded(v => !v); }}
                    >
                        {visibleCaps.map(cap => {
                            const isStr = typeof cap === 'string';
                            const key = isStr ? cap : cap.id;
                            const label = isStr ? cap : (cap.name || cap.id);
                            const mode = isStr ? undefined : (cap.params?.mode as string);
                            const prof = isStr ? undefined : (cap.params?.proficiency as number);
                            return (
                                <CapTag
                                    key={key}
                                    label={label}
                                    enabled={true}
                                    mode={mode}
                                    proficiency={prof}
                                />
                            );
                        })}
                        {!capsExpanded && hiddenCount > 0 && (
                            <span
                                style={{ fontSize: 9, color: '#666', cursor: 'pointer', alignSelf: 'center' } as any}
                                title="点击展开全部">
                                +{hiddenCount}
                            </span>
                        )}
                        {capsExpanded && hiddenCount > 0 && (
                            <span style={{ fontSize: 9, color: '#666', cursor: 'pointer' } as any}>收起</span>
                        )}
                    </div>
                </div>
            )}

            {/* Owned devices */}
            {entity.devices && entity.devices.length > 0 && (
                <div style={{ marginTop: 5, paddingTop: 4, borderTop: '1px solid #1e1e2e' } as any}>
                    <div style={{ fontSize: 9, color: '#555', marginBottom: 2 } as any}>设备</div>
                    {entity.devices.map(dev => (
                        <DeviceRow key={dev.id} device={dev} />
                    ))}
                </div>
            )}
        </div>
    );
};
