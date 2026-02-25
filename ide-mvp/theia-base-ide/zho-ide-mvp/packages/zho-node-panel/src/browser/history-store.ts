import { HistorySnapshot, HistoryEntityState, NodeInfo, EntityCategory } from '../common/protocol';

const MAX_SNAPSHOTS = 1000;

/**
 * HistoryStore - 内存中维护时间索引的实体状态快照。
 * 每次状态变化时记录完整快照，用于时间轴回溯。
 */
export class HistoryStore {
    private snapshots: HistorySnapshot[] = [];

    recordSnapshot(nodes: NodeInfo[]): void {
        const entities = new Map<string, HistoryEntityState>();
        for (const node of nodes) {
            if (!node.online || !node.pose) continue;
            entities.set(node.nodeId, {
                entityId: node.nodeId,
                category: (node.category || 'object') as EntityCategory,
                displayName: node.displayName || node.nodeId,
                pose: { ...node.pose },
                state: node.entityState || 'IDLE',
            });
        }
        if (entities.size === 0) return;

        this.snapshots.push({ timestamp: Date.now(), entities });

        if (this.snapshots.length > MAX_SNAPSHOTS) {
            this.snapshots = this.snapshots.slice(this.snapshots.length - MAX_SNAPSHOTS);
        }
    }

    /**
     * 获取最接近指定时间戳的快照（不超过 ts）
     */
    getSnapshotAt(ts: number): HistorySnapshot | null {
        if (this.snapshots.length === 0) return null;

        let best: HistorySnapshot | null = null;
        for (const snap of this.snapshots) {
            if (snap.timestamp <= ts) {
                best = snap;
            } else {
                break;
            }
        }
        return best;
    }

    /**
     * 获取从 fromTs 到 toTs 之间的所有快照（用于路径回放）
     */
    getSnapshotsInRange(fromTs: number, toTs: number): HistorySnapshot[] {
        return this.snapshots.filter(s => s.timestamp >= fromTs && s.timestamp <= toTs);
    }

    /**
     * 获取指定实体在时间范围内的位置轨迹
     */
    getEntityTrail(entityId: string, fromTs: number, toTs: number): Array<{ x: number; y: number; z: number; ts: number }> {
        const trail: Array<{ x: number; y: number; z: number; ts: number }> = [];
        for (const snap of this.snapshots) {
            if (snap.timestamp < fromTs) continue;
            if (snap.timestamp > toTs) break;
            const ent = snap.entities.get(entityId);
            if (ent?.pose) {
                trail.push({ x: ent.pose.x, y: ent.pose.y, z: ent.pose.z, ts: snap.timestamp });
            }
        }
        return trail;
    }

    getFirstTimestamp(): number | null {
        return this.snapshots.length > 0 ? this.snapshots[0].timestamp : null;
    }

    getSnapshotCount(): number {
        return this.snapshots.length;
    }

    clear(): void {
        this.snapshots = [];
    }
}
