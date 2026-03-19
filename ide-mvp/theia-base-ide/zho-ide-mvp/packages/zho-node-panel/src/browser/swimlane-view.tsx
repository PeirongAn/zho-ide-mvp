import * as React from 'react';
import { EntityMeta, SwimLaneEntry, EntityCategory, ApprovalStatus, CATEGORY_LABELS } from '../common/protocol';
import { EntityCard } from './entity-card';

const COLUMNS: EntityCategory[] = ['human', 'machine', 'object'];

const CATEGORY_COLORS: Record<EntityCategory, string> = {
    human: '#42a5f5',
    machine: '#66bb6a',
    object: '#ffa726',
};

const APPROVAL_DOT_COLORS: Record<ApprovalStatus, string> = {
    pending: '#ffb300',
    approved: '#66bb6a',
    rejected: '#ef5350',
    auto_approved: '#9e9e9e',
};

function formatTime(ts: number): string {
    const d = new Date(ts);
    return `${d.getHours().toString().padStart(2, '0')}:${d.getMinutes().toString().padStart(2, '0')}:${d.getSeconds().toString().padStart(2, '0')}`;
}

interface SwimLaneViewProps {
    entities: EntityMeta[];
    entries: SwimLaneEntry[];
    onFocusEntity?: (entityId: string) => void;
    onEntryClick?: (entry: SwimLaneEntry) => void;
    selectedEntryId?: string;
    rewindTimestamp?: number;
    onExitRewind?: () => void;
}

export const SwimLaneView: React.FC<SwimLaneViewProps> = ({
    entities, entries, onFocusEntity, onEntryClick, selectedEntryId, rewindTimestamp, onExitRewind
}) => {
    const scrollEndRef = React.useRef<HTMLDivElement>(null);
    const prevEntriesLength = React.useRef(entries.length);

    const grouped = React.useMemo(() => {
        const result: Record<EntityCategory, EntityMeta[]> = {
            human: [], machine: [], object: [],
        };
        const deviceMap = new Map<string, EntityMeta[]>(); // owner id → devices

        for (const e of entities) {
            if (e.owner) {
                // Owned device — collect into deviceMap, do NOT add to a column yet
                const list = deviceMap.get(e.owner) ?? [];
                list.push(e);
                deviceMap.set(e.owner, list);
            } else {
                result[e.category]?.push(e);
            }
        }

        // Attach devices to their owner; fallback to 'object' column if owner not found
        for (const [ownerId, devs] of deviceMap) {
            const ownerEntity = [...result.human, ...result.machine].find(e => e.id === ownerId);
            if (ownerEntity) {
                ownerEntity.devices = devs;
            } else {
                result.object.push(...devs);
            }
        }

        return result;
    }, [entities]);

    const TIME_GROUP_THRESHOLD = 1000;

    interface TimeGroup {
        timeLabel: string;
        timestamp: number;
        byCategory: Record<EntityCategory, SwimLaneEntry[]>;
        allEntries: SwimLaneEntry[];
    }

    const timeGroups = React.useMemo((): TimeGroup[] => {
        const sorted = [...entries].sort((a, b) => a.timestamp - b.timestamp);
        const groups: TimeGroup[] = [];

        for (const entry of sorted) {
            const last = groups[groups.length - 1];
            if (last && Math.abs(entry.timestamp - last.timestamp) < TIME_GROUP_THRESHOLD) {
                last.byCategory[entry.category].push(entry);
                last.allEntries.push(entry);
            } else {
                groups.push({
                    timeLabel: formatTime(entry.timestamp),
                    timestamp: entry.timestamp,
                    byCategory: {
                        human: entry.category === 'human' ? [entry] : [],
                        machine: entry.category === 'machine' ? [entry] : [],
                        object: entry.category === 'object' ? [entry] : [],
                    },
                    allEntries: [entry],
                });
            }
        }
        return groups;
    }, [entries]);

    React.useEffect(() => {
        if (entries.length > prevEntriesLength.current && !rewindTimestamp) {
            scrollEndRef.current?.scrollIntoView({ behavior: 'smooth' });
        }
        prevEntriesLength.current = entries.length;
    }, [entries.length, rewindTimestamp]);

    const isRewinding = rewindTimestamp != null;

    return (
        <div className="swimlane-view">
            {isRewinding && (
                <div className="rewind-banner">
                    <span className="rewind-icon codicon codicon-history" />
                    <span className="rewind-text">回溯到 {formatTime(rewindTimestamp!)}</span>
                    <button className="rewind-exit-btn" onClick={onExitRewind}>回到实时</button>
                </div>
            )}

            {/* Gantt header: 时间 | 人 | 机 | 物 */}
            <div className="gantt-header">
                <div className="gantt-time-col-header">时间</div>
                {COLUMNS.map(cat => (
                    <div key={cat} className="gantt-cat-col-header">
                        <span className="gantt-cat-title">{CATEGORY_LABELS[cat]}</span>
                        <span className="gantt-cat-count">{grouped[cat].length}</span>
                    </div>
                ))}
            </div>

            {/* Entity cards row */}
            <div className="gantt-entity-row">
                <div className="gantt-time-cell" />
                {COLUMNS.map(cat => (
                    <div key={cat} className="gantt-entity-cell">
                        {grouped[cat].length === 0 ? (
                            <div className="swimlane-empty">--</div>
                        ) : (
                            grouped[cat].map(entity => (
                                <EntityCard
                                    key={entity.id}
                                    entity={entity}
                                    isHistorical={isRewinding}
                                />
                            ))
                        )}
                    </div>
                ))}
            </div>

            {/* Timeline rows — grouped by time */}
            <div className="gantt-scroll">
                {timeGroups.length === 0 ? (
                    <div className="gantt-empty-row">
                        <div className="gantt-time-cell" />
                        <div className="gantt-full-cell swimlane-empty">暂无事件</div>
                    </div>
                ) : (
                    timeGroups.map((group, gi) => {
                        const isSelected = group.allEntries.some(e => e.id === selectedEntryId);
                        const firstEntry = group.allEntries[0];

                        return (
                            <div
                                key={`tg-${gi}-${group.timestamp}`}
                                className={`gantt-row ${onEntryClick ? 'clickable' : ''} ${isSelected ? 'selected' : ''}`}
                                onClick={() => onEntryClick?.(firstEntry)}
                            >
                                <div className="gantt-time-cell">
                                    <span className="gantt-time">{group.timeLabel}</span>
                                </div>
                                {COLUMNS.map(cat => {
                                    const catEntries = group.byCategory[cat];
                                    return (
                                        <div key={cat} className="gantt-cat-cell">
                                            {catEntries.map(entry => {
                                                const dotColor = entry.approvalStatus
                                                    ? APPROVAL_DOT_COLORS[entry.approvalStatus]
                                                    : CATEGORY_COLORS[entry.category];
                                                return (
                                                    <div key={entry.id} className="gantt-event">
                                                        <span
                                                            className="gantt-dot"
                                                            style={{ backgroundColor: dotColor }}
                                                        />
                                                        <span className="gantt-event-text">
                                                            {entry.description}
                                                        </span>
                                                        {entry.approvalStatus === 'pending' && (
                                                            <span className="timeline-approval-badge pending">待审批</span>
                                                        )}
                                                        {entry.approvalStatus === 'auto_approved' && (
                                                            <span className="timeline-approval-badge auto">自动</span>
                                                        )}
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    );
                                })}
                            </div>
                        );
                    })
                )}
                <div ref={scrollEndRef} />
            </div>
        </div>
    );
};
