import * as React from 'react';
import { injectable, inject, postConstruct } from '@theia/core/shared/inversify';
import { ReactWidget } from '@theia/core/lib/browser/widgets/react-widget';
import { Message } from '@theia/core/lib/browser/widgets/widget';
import { ExtractableWidget } from '@theia/core/lib/browser/widgets';
import { NODE_PANEL_ID, NODE_PANEL_LABEL, NodeInfo, EntityMeta, EntityCategory, SwimLaneEntry, ApprovalStatus, nodeToEntityMeta, HistorySnapshot } from '../common/protocol';
import { SwimLaneView } from './swimlane-view';
import { TaskInputBar } from './task-input-bar';
import { NodePanelService } from './node-panel-service';

import './style.css';

@injectable()
export class NodePanelWidget extends ReactWidget implements ExtractableWidget {
    static readonly ID = NODE_PANEL_ID;
    static readonly LABEL = NODE_PANEL_LABEL;

    isExtractable: boolean = true;
    secondaryWindow: Window | undefined = undefined;

    @inject(NodePanelService)
    protected readonly nodePanelService: NodePanelService;

    protected nodes: NodeInfo[] = [];
    protected entries: SwimLaneEntry[] = [];
    protected pendingInputText = '';

    protected previousStates = new Map<string, string>();
    private entrySeq = 0;

    protected rewindTimestamp?: number;
    protected rewindSnapshot?: HistorySnapshot;
    protected selectedEntryId?: string;

    protected focusedEntityCategory?: EntityCategory;

    /** 能力筛选器：选中的能力 ID */
    protected capabilityFilter: string | null = null;
    /** 所有在线实体的能力 ID 列表（用于下拉框选项） */
    protected allCapabilityIds: string[] = [];

    /** 超图快照数据（entity-capability-task 关系） */
    protected capabilityGraphData: any = null;
    protected hypergraphExpanded: boolean = false;

    /** FSM states from HMTA py_trees tick snapshots: entityId → fsmState */
    protected fsmStates = new Map<string, string>();
    /** Latest BT tick count for display */
    protected lastBTTick: number = 0;

    @postConstruct()
    protected init(): void {
        this.id = NodePanelWidget.ID;
        this.title.label = NodePanelWidget.LABEL;
        this.title.caption = NodePanelWidget.LABEL;
        this.title.closable = true;
        this.title.iconClass = 'codicon codicon-layout';

        // ── 实体状态追踪（与任务解耦，纯人机物元数据） ────
        this.nodePanelService.onNodesChanged(nodes => {
            this.nodes = nodes;
            this.allCapabilityIds = this.nodePanelService.getAllCapabilityIds();
            this.detectStateChanges(nodes);
            this.update();
        });

        this.nodePanelService.onEntityEvent(event => {
            this.handleEntityEvent(event);
        });

        this.nodePanelService.onPathPlanResult(result => {
            this.handlePathPlanResult(result);
        });

        this.nodePanelService.onPendingPathPlanChanged(() => {
            this.update();
        });

        // ── 任务无关的 UI 订阅 ────
        this.nodePanelService.onWorkflowStatus(status => {
            this.handleWorkflowStatus(status);
        });

        this.nodePanelService.onWorkflowAutomationEvent(event => {
            this.handleAutomationEvent(event);
        });

        this.nodePanelService.onHumanAction(action => {
            this.handleHumanAction(action);
        });

        // ── 超图快照订阅 ────
        this.nodePanelService.onCapabilityGraphSnapshot((data: any) => {
            this.capabilityGraphData = data;
            this.update();
        });

        this.nodePanelService.onBTCompleted((data: any) => {
            if (!data) return;
            const status = data.status;
            if (status === 'failed') {
                const detail: string = data.detail || '未知原因';
                const failedNode: string = data.failed_node || '';
                const desc = `执行失败${failedNode ? ` [${failedNode}]` : ''}: ${detail}`;
                const entry: SwimLaneEntry = {
                    id: `bt-fail-${Date.now()}-${this.entrySeq++}`,
                    entityId: 'system',
                    category: 'machine',
                    timestamp: Date.now(),
                    description: desc,
                    source: 'system',
                    eventType: 'bt_failure',
                };
                this.entries = [...this.entries, entry];
                this.nodePanelService.historyStore.recordSnapshot(this.nodes);
                this.update();
            }
        });

        this.nodePanelService.onAllocationTrace((trace: any) => {
            if (!Array.isArray(trace) || trace.length === 0) return;
            for (const row of trace) {
                const sid = row.subtask_id || row.subtaskId || '?';
                const robots = (row.assigned || []).join(', ') || '—';
                const sup = row.human_supervisor || '—';
                const collab = row.collaboration || row.collab || '';
                const entry: SwimLaneEntry = {
                    id: `alloc-${sid}-${Date.now()}-${this.entrySeq++}`,
                    entityId: (row.assigned && row.assigned[0]) || 'system',
                    category: (row.assigned && row.assigned[0]) ? 'machine' : 'human',
                    timestamp: Date.now(),
                    description: `人机分配 · ${sid} → 机[${robots}] 人监督[${sup}]${collab ? ` · ${collab}` : ''}`,
                    source: 'system',
                    eventType: 'allocation',
                };
                this.entries = [...this.entries, entry];
            }
            this.nodePanelService.historyStore.recordSnapshot(this.nodes);
            this.update();
        });

        // ── HMTA: track per-entity FSM state from py_trees tick snapshots ────
        (this.nodePanelService as any).onBTTickSnapshot((snap: any) => {
            if (!snap?.fsm_states) return;
            let changed = false;
            for (const [entityId, state] of Object.entries(snap.fsm_states as Record<string, string>)) {
                if (this.fsmStates.get(entityId) !== state) {
                    this.fsmStates.set(entityId, state);
                    changed = true;
                }
            }
            if (snap.tick !== undefined) this.lastBTTick = snap.tick;
            if (changed) this.update();
        });

        this.refreshNodes();
    }

    protected onActivateRequest(msg: Message): void {
        super.onActivateRequest(msg);
        this.node.focus();
    }

    protected async refreshNodes(): Promise<void> {
        this.nodes = await this.nodePanelService.getAllNodes();
        this.detectStateChanges(this.nodes);
        this.update();
    }

    private static readonly STATE_LABELS: Record<string, string> = {
        'ELS_IDLE': '待命',
        'IDLE': '待命',
        'ELS_MOVING': '移动中',
        'ELS_PATROLLING': '巡逻中',
        'ELS_EXECUTING': '执行中',
        'ELS_ALERT': '警戒',
        'ELS_ERROR': '异常',
        'ELS_CHARGING': '充电中',
        'ELS_OFFLINE': '离线',
        'ONLINE': '在线',
    };

    private static normalizeState(raw: string): string {
        return raw.toUpperCase().replace(/\s+/g, '_');
    }

    private static stateLabel(raw: string): string {
        return NodePanelWidget.STATE_LABELS[raw] || raw;
    }

    private static readonly SWIMLANE_CATEGORIES = new Set<EntityCategory>(['human', 'machine', 'object']);

    /** 上次记录位置的 pose 快照 (entityId → {x,y,z}) */
    protected previousPoses: Map<string, { x: number; y: number; z: number }> = new Map();
    /** 位置变化最小距离阈值（UE 单位） */
    private static readonly POSE_MOVE_THRESHOLD = 50;

    private static formatPos(pose: { x: number; y: number; z: number }): string {
        return `(${pose.x.toFixed(0)}, ${pose.y.toFixed(0)}, ${pose.z.toFixed(0)})`;
    }

    private static poseDist(a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }): number {
        const dx = a.x - b.x;
        const dy = a.y - b.y;
        const dz = a.z - b.z;
        return Math.sqrt(dx * dx + dy * dy + dz * dz);
    }

    private static hasPose(node: NodeInfo): node is NodeInfo & { pose: { x: number; y: number; z: number } } {
        return !!node.pose && typeof node.pose.x === 'number' && !isNaN(node.pose.x);
    }

    protected detectStateChanges(nodes: NodeInfo[]): void {
        let hasChange = false;
        for (const node of nodes) {
            const category: EntityCategory = node.category || 'object';
            if (!node.online && category !== 'object') continue;
            if (!NodePanelWidget.SWIMLANE_CATEGORIES.has(category)) continue;

            const rawState = node.entityState || 'IDLE';
            const normalized = NodePanelWidget.normalizeState(rawState);
            const prevState = this.previousStates.get(node.nodeId);
            const displayName = node.displayName || node.nodeId;
            const posStr = NodePanelWidget.hasPose(node) ? ` @ ${NodePanelWidget.formatPos(node.pose)}` : '';

            if (prevState === undefined) {
                const label = NodePanelWidget.stateLabel(rawState);
                const entry = {
                    id: `reg-${node.nodeId}-${Date.now()}-${this.entrySeq++}`,
                    entityId: node.nodeId,
                    category,
                    timestamp: Date.now(),
                    description: `${displayName} 上线 (${label})${posStr}`,
                    source: 'system' as const,
                    eventType: 'register',
                };
                this.entries = [...this.entries, entry];
                hasChange = true;
            } else if (prevState !== normalized) {
                const fromLabel = NodePanelWidget.stateLabel(prevState);
                const toLabel = NodePanelWidget.stateLabel(normalized);
                const entry = {
                    id: `state-${node.nodeId}-${Date.now()}-${this.entrySeq++}`,
                    entityId: node.nodeId,
                    category,
                    timestamp: Date.now(),
                    description: `${displayName}: ${fromLabel} → ${toLabel}${posStr}`,
                    source: 'system' as const,
                    eventType: 'state_change',
                };
                this.entries = [...this.entries, entry];
                hasChange = true;
            }
            this.previousStates.set(node.nodeId, normalized);

            if (NodePanelWidget.hasPose(node)) {
                const prevPose = this.previousPoses.get(node.nodeId);
                if (!prevPose || NodePanelWidget.poseDist(prevPose, node.pose) > NodePanelWidget.POSE_MOVE_THRESHOLD) {
                    if (prevPose) {
                        const entry = {
                            id: `pos-${node.nodeId}-${Date.now()}-${this.entrySeq++}`,
                            entityId: node.nodeId,
                            category,
                            timestamp: Date.now(),
                            description: `${displayName} 位置更新 ${NodePanelWidget.formatPos(node.pose)}`,
                            source: 'system' as const,
                            eventType: 'position',
                        };
                        this.entries = [...this.entries, entry];
                        hasChange = true;
                    }
                    this.previousPoses.set(node.nodeId, { x: node.pose.x, y: node.pose.y, z: node.pose.z });
                }
            }
        }

        if (hasChange) {
            this.nodePanelService.historyStore.recordSnapshot(nodes);
        }
    }

    protected handleEntityEvent = (event: any): void => {
        if (!event?.entityId || !event?.eventType) return;

        const et = String(event.eventType);
        const node = this.nodes.find(n => n.nodeId === event.entityId);
        let category: EntityCategory = node?.category || 'machine';
        const displayName = node?.displayName || event.entityId;

        let description: string;
        switch (et) {
            case 'waypoint_reached': {
                const idx = event.waypointIndex ?? event.data?.index ?? '?';
                const total = event.waypointTotal ?? event.data?.total ?? '?';
                description = `${displayName} 到达路径点 ${idx}/${total}`;
                break;
            }
            case 'path_complete':
                description = `${displayName} 已完成路径`;
                break;
            case 'stuck':
                description = `${displayName} 被困，需介入`;
                break;
            case 'action_complete':
                description = `${displayName} 动作完成`;
                break;
            case 'bomb_detected':
            case 'explosive_found':
                category = 'object';
                description = `物 · 检测到爆炸物威胁（报告者 ${displayName}）`;
                break;
            case 'threat_detected':
            case 'suspicious_object':
            case 'scan_positive':
                category = 'object';
                description = `物 · 可疑目标/扫描命中（${displayName}）`;
                break;
            case 'threat_confirmed':
                category = 'object';
                description = `物 · 威胁已确认（${displayName}）`;
                break;
            default:
                description = `${displayName}: ${et}`;
        }

        const laneEntityId = (category === 'object' && (event.threatEntityId || event.objectId))
            ? (event.threatEntityId || event.objectId)
            : event.entityId;

        const entry: SwimLaneEntry = {
            id: `event-${event.entityId}-${Date.now()}-${this.entrySeq++}`,
            entityId: laneEntityId,
            category,
            timestamp: event.timestamp || Date.now(),
            description,
            source: 'event',
            eventType: et,
        };
        this.entries = [...this.entries, entry];
        this.nodePanelService.historyStore.recordSnapshot(this.nodes);
        this.update();
    };

    protected handlePathPlanResult = (result: any): void => {
        const entityId = result.entityId || 'unknown';
        const node = this.nodes.find(n => n.nodeId === entityId);
        const category: EntityCategory = node?.category || 'machine';
        const displayName = node?.displayName || entityId;

        if (result.status === 'success' && result.waypoints?.length >= 2) {
            const start = result.waypoints[0];
            const end = result.waypoints[result.waypoints.length - 1];
            const desc = `${displayName} 路径规划完成: (${start.x?.toFixed(0)}, ${start.y?.toFixed(0)}) → (${end.x?.toFixed(0)}, ${end.y?.toFixed(0)})，${result.waypoints.length} 个路径点`;
            this.addSwimLaneEntry(entityId, category, desc, 'path_planning');

            this.nodePanelService.setPendingPathPlan({
                entityId,
                displayName,
                waypoints: result.waypoints,
                taskContextId: result.taskContextId,
            });
        } else {
            this.addSwimLaneEntry(entityId, category, `路径规划${result.status === 'failed' ? '失败' : '结果'}: ${result.status}`, 'path_planning');
        }
        this.update();
    };

    protected handleWorkflowStatus = (status: any): void => {
        if (!status?.executionId) return;

        // Map workflow status to approval status for timeline
        let approvalStatus: ApprovalStatus | undefined;
        switch (status.status) {
            case 'pending_approval': approvalStatus = 'pending'; break;
            case 'approved': case 'executing': approvalStatus = status.approvedBy === 'auto' ? 'auto_approved' : 'approved'; break;
            case 'rejected': approvalStatus = 'rejected'; break;
            case 'completed': approvalStatus = status.approvedBy === 'auto' ? 'auto_approved' : 'approved'; break;
        }

        // Create or update timeline entry for this execution
        const existingIdx = this.entries.findIndex(
            e => e.workflowExecutionId === status.executionId
        );

        const node = this.nodes.find(n => n.nodeId === status.entityId);
        const displayName = node?.displayName || status.entityId;
        const category: EntityCategory = status.entityCategory || node?.category || 'machine';

        const statusLabels: Record<string, string> = {
            'pending_approval': '待审批',
            'approved': '已批准',
            'executing': '执行中',
            'completed': '已完成',
            'failed': '失败',
            'rejected': '已拒绝',
        };

        const desc = `[${status.workflowName}] ${displayName} - ${statusLabels[status.status] || status.status}`;

        if (existingIdx >= 0) {
            const updated = { ...this.entries[existingIdx], description: desc, approvalStatus };
            this.entries = [
                ...this.entries.slice(0, existingIdx),
                updated,
                ...this.entries.slice(existingIdx + 1),
            ];
        } else {
            const entry: SwimLaneEntry = {
                id: `wf-${status.executionId}-${this.entrySeq++}`,
                entityId: status.entityId || 'unknown',
                category,
                timestamp: Date.now(),
                description: desc,
                source: 'workflow',
                approvalStatus,
                workflowExecutionId: status.executionId,
            };
            this.entries = [...this.entries, entry];
        }

        this.update();
    };

    protected handleAutomationEvent = (event: any): void => {
        if (!event?.type) return;

        let desc: string;
        const category: EntityCategory = 'machine';
        if (event.type === 'graduated') {
            desc = `${event.workflowName} 已毕业为自动执行模式 (连续成功达标)`;
        } else if (event.type === 'demoted') {
            desc = `${event.workflowName} 已降级为人工审批模式 (执行失败)`;
        } else {
            return;
        }

        const entry: SwimLaneEntry = {
            id: `auto-${Date.now()}-${this.entrySeq++}`,
            entityId: event.execution?.entityId || 'system',
            category,
            timestamp: Date.now(),
            description: desc,
            source: 'system',
            eventType: event.type,
        };
        this.entries = [...this.entries, entry];
        this.nodePanelService.requestWorkflows();
        this.update();
    };

    protected handleHumanAction = (action: { action: string; entityId?: string; detail?: string }): void => {
        const entry: SwimLaneEntry = {
            id: `human-${Date.now()}-${this.entrySeq++}`,
            entityId: action.entityId || 'operator',
            category: 'human',
            timestamp: Date.now(),
            description: action.detail || action.action,
            source: 'manual',
            eventType: action.action,
        };
        this.entries = [...this.entries, entry];
        this.nodePanelService.historyStore.recordSnapshot(this.nodes);
        this.update();
    };

    protected handleTextChange = (text: string): void => {
        this.pendingInputText = text;
        this.update();
    };

    protected handleSend = (): void => {
        const text = this.pendingInputText.trim();
        if (!text) return;

        const entityId = this.getFocusedEntityId();
        const node = entityId ? this.nodes.find(n => n.nodeId === entityId) : undefined;
        const category: EntityCategory = node?.category || 'human';

        const parsed = this.tryParseWaypoint(text);
        if (parsed) {
            this.addSwimLaneEntry(entityId || 'operator', category, `路径点: (${parsed.x}, ${parsed.y}, ${parsed.z})`, 'manual_waypoint');
            this.publishToZenoh(entityId, 'waypoint', { position: parsed });
        } else {
            this.addSwimLaneEntry(entityId || 'operator', category, text, 'manual');
            this.publishToZenoh(entityId, 'metadata', { text });
        }

        this.nodePanelService.historyStore.recordSnapshot(this.nodes);
        this.pendingInputText = '';
        this.update();
    };

    private getFocusedEntityId(): string | undefined {
        return this.nodes.find(n => n.category === this.focusedEntityCategory)?.nodeId;
    }

    /**
     * 将元数据/路径点通过 WebSocket→后端→Zenoh 发布
     */
    private publishToZenoh(entityId: string | undefined, dataType: string, payload: Record<string, unknown>): void {
        this.nodePanelService.sendMessage({
            type: 'publish_metadata',
            data: {
                entityId: entityId || 'operator',
                dataType,
                payload,
                timestamp: Date.now(),
            },
        });
    }

    private tryParseWaypoint(text: string): { x: number; y: number; z: number } | null {
        const parts = text.split(/[,，\s]+/).map(s => parseFloat(s.trim())).filter(n => !isNaN(n));
        if (parts.length >= 3) {
            return { x: parts[0], y: parts[1], z: parts[2] };
        }
        return null;
    }

    private addSwimLaneEntry(entityId: string, category: EntityCategory, description: string, source: SwimLaneEntry['source']): void {
        const entry: SwimLaneEntry = {
            id: `entry-${Date.now()}-${this.entrySeq++}`,
            entityId,
            category,
            timestamp: Date.now(),
            description,
            source,
        };
        this.entries = [...this.entries, entry];
    }

    protected handleFocusEntity = (entityId: string): void => {
        this.nodePanelService.focusEntity(entityId);
        this.nodePanelService.selectEntity(entityId);
        const node = this.nodes.find(n => n.nodeId === entityId);
        this.focusedEntityCategory = node?.category;
        if (node?.category) {
            this.nodePanelService.requestWorkflows(node.category);
        }
        this.update();
    };

    protected handleEntryClick = (entry: SwimLaneEntry): void => {
        this.selectedEntryId = entry.id;
        this.rewindTimestamp = entry.timestamp;
        this.rewindSnapshot = this.nodePanelService.historyStore.getSnapshotAt(entry.timestamp) || undefined;
        this.nodePanelService.setRewindState({
            timestamp: entry.timestamp,
            snapshot: this.rewindSnapshot,
        });
        this.update();
    };

    protected handleExitRewind = (): void => {
        this.rewindTimestamp = undefined;
        this.rewindSnapshot = undefined;
        this.selectedEntryId = undefined;
        this.nodePanelService.setRewindState(null);
        this.update();
    };

    protected handleCapFilterChange = (capId: string | null): void => {
        this.capabilityFilter = capId;
        this.nodePanelService.setCapabilityFilter(capId);
        this.update();
    };

    protected entityMatchesCapFilter(node: NodeInfo): boolean {
        if (!this.capabilityFilter) return true;
        if (node.category === 'object') return true;
        if (node.structuredCapabilities) {
            return node.structuredCapabilities.some(
                c => (c.id || c.name) === this.capabilityFilter
            );
        }
        if (node.capabilities) {
            return node.capabilities.includes(this.capabilityFilter);
        }
        return false;
    }

    protected render(): React.ReactNode {
        let entities: EntityMeta[];

        if (this.rewindSnapshot) {
            entities = [];
            this.rewindSnapshot.entities.forEach(ent => {
                entities.push({
                    id: ent.entityId,
                    name: ent.displayName,
                    category: ent.category,
                    position: ent.pose ? { x: ent.pose.x, y: ent.pose.y, z: ent.pose.z } : undefined,
                    state: ent.state,
                    fsmState: this.fsmStates.get(ent.entityId),
                });
            });
        } else {
            entities = this.nodes
                .filter(n => n.online || n.category === 'object')
                .filter(n => this.entityMatchesCapFilter(n))
                .map(node => {
                    const meta = nodeToEntityMeta(node);
                    if (!meta) return null;
                    const fsmState = this.fsmStates.get(node.nodeId);
                    if (fsmState) meta.fsmState = fsmState;
                    if (node.structuredCapabilities?.length) {
                        meta.capabilities = node.structuredCapabilities;
                    }
                    return meta;
                })
                .filter((e): e is EntityMeta => e !== null);
        }

        const capOptions = this.allCapabilityIds;
        const activeFilter = this.capabilityFilter;

        return (
            <div className="node-panel">
                {/* 能力筛选器 */}
                {capOptions.length > 0 && (
                    <div style={{
                        display: 'flex', alignItems: 'center', gap: 6,
                        padding: '4px 8px', borderBottom: '1px solid var(--theia-panel-border, #444)',
                        fontSize: 11, flexShrink: 0,
                    } as any}>
                        <span className="codicon codicon-filter" style={{ fontSize: 12, color: '#888' } as any} />
                        <select
                            value={activeFilter || ''}
                            onChange={e => this.handleCapFilterChange(e.target.value || null)}
                            style={{
                                flex: 1, padding: '2px 4px', fontSize: 11,
                                background: 'var(--theia-input-background)',
                                color: 'var(--theia-input-foreground)',
                                border: '1px solid var(--theia-input-border, #555)',
                                borderRadius: 3,
                            } as any}
                        >
                            <option value="">全部能力</option>
                            {capOptions.map(cap => (
                                <option key={cap} value={cap}>{cap}</option>
                            ))}
                        </select>
                        {activeFilter && (
                            <button
                                onClick={() => this.handleCapFilterChange(null)}
                                style={{
                                    background: 'none', border: 'none', cursor: 'pointer',
                                    color: '#888', padding: 2, fontSize: 12,
                                } as any}
                                title="清除筛选"
                            >
                                <span className="codicon codicon-close" />
                            </button>
                        )}
                    </div>
                )}

                {/* 超图关系面板（折叠式） */}
                {this.capabilityGraphData && (
                    <div style={{ borderBottom: '1px solid var(--theia-panel-border, #444)', flexShrink: 0 } as any}>
                        <div
                            style={{
                                display: 'flex', alignItems: 'center', gap: 4,
                                padding: '4px 8px', cursor: 'pointer', fontSize: 11,
                                color: 'var(--theia-foreground)',
                            } as any}
                            onClick={() => { this.hypergraphExpanded = !this.hypergraphExpanded; this.update(); }}
                        >
                            <span className={`codicon codicon-chevron-${this.hypergraphExpanded ? 'down' : 'right'}`}
                                style={{ fontSize: 10 } as any} />
                            <span className="codicon codicon-type-hierarchy" style={{ fontSize: 11 } as any} />
                            <span>超图关系</span>
                            <span style={{ fontSize: 9, color: '#888', marginLeft: 'auto' } as any}>
                                {this.getHypergraphSummary()}
                            </span>
                        </div>
                        {this.hypergraphExpanded && this.renderHypergraphPanel()}
                    </div>
                )}

                <SwimLaneView
                    entities={entities}
                    entries={this.entries}
                    onFocusEntity={this.handleFocusEntity}
                    onEntryClick={this.handleEntryClick}
                    selectedEntryId={this.selectedEntryId}
                    rewindTimestamp={this.rewindTimestamp}
                    onExitRewind={this.handleExitRewind}
                />
                <TaskInputBar
                    pendingText={this.pendingInputText}
                    onTextChange={this.handleTextChange}
                    onSend={this.handleSend}
                    entityCategory={this.focusedEntityCategory}
                    pendingPathPlan={this.nodePanelService.pendingPathPlan}
                />
            </div>
        );
    }

    protected getHypergraphSummary(): string {
        const g = this.capabilityGraphData;
        if (!g) return '';
        const entities = g.entities?.length ?? g.nodes?.length ?? 0;
        const capabilities = g.capabilities?.length ?? g.edges?.length ?? 0;
        return `${entities} 实体 · ${capabilities} 能力`;
    }

    protected renderHypergraphPanel(): React.ReactNode {
        const g = this.capabilityGraphData;
        if (!g) return null;

        const entityNodes: Array<{ id: string; name: string; category: string; capabilities: string[] }> = [];

        if (g.entities && Array.isArray(g.entities)) {
            for (const ent of g.entities) {
                entityNodes.push({
                    id: ent.id || ent.entity_id,
                    name: ent.name || ent.display_name || ent.id,
                    category: ent.category || ent.entity_type || 'unknown',
                    capabilities: ent.capabilities || [],
                });
            }
        } else {
            for (const node of this.nodes) {
                if (!node.online) continue;
                const cat = node.category || node.nodeType;
                if (cat === 'object') continue;
                const caps: string[] = [];
                if (node.structuredCapabilities) {
                    for (const c of node.structuredCapabilities) caps.push(c.id || c.name || 'unknown');
                } else if (node.capabilities) {
                    caps.push(...node.capabilities);
                }
                if (caps.length === 0) continue;
                entityNodes.push({
                    id: node.nodeId,
                    name: node.displayName || node.nodeId,
                    category: cat || 'unknown',
                    capabilities: caps,
                });
            }
        }

        const tasks: Array<{ id: string; name: string; entities: string[] }> = [];
        if (g.tasks && Array.isArray(g.tasks)) {
            for (const t of g.tasks) {
                tasks.push({
                    id: t.id || t.task_id,
                    name: t.name || t.objective || t.id,
                    entities: t.assigned_entities || t.entities || [],
                });
            }
        }

        const catIcons: Record<string, string> = {
            human: 'codicon-person', machine: 'codicon-server', object: 'codicon-package',
        };
        const catColors: Record<string, string> = {
            human: '#42a5f5', machine: '#66bb6a', object: '#ffa726',
        };

        return (
            <div style={{ padding: '4px 8px', maxHeight: 200, overflow: 'auto', fontSize: 11 } as any}>
                {entityNodes.map(ent => (
                    <div key={ent.id} style={{
                        marginBottom: 4, padding: '3px 6px', borderRadius: 3,
                        background: '#1e1e2e', border: '1px solid #333',
                    } as any}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 4 } as any}>
                            <span className={`codicon ${catIcons[ent.category] || 'codicon-symbol-misc'}`}
                                style={{ fontSize: 11, color: catColors[ent.category] || '#888' } as any} />
                            <span style={{ fontWeight: 600, color: 'var(--theia-foreground)' } as any}>{ent.name}</span>
                        </div>
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 2, marginTop: 2 } as any}>
                            {ent.capabilities.map(cap => (
                                <span key={cap} style={{
                                    padding: '1px 4px', borderRadius: 2, fontSize: 9,
                                    background: '#1a3a5a', border: '1px solid #1976d2', color: '#90caf9',
                                } as any}>{cap}</span>
                            ))}
                        </div>
                        {tasks.filter(t => t.entities.includes(ent.id)).map(t => (
                            <div key={t.id} style={{
                                marginTop: 2, display: 'flex', alignItems: 'center', gap: 4,
                            } as any}>
                                <span className="codicon codicon-tasklist" style={{ fontSize: 9, color: '#ffa726' } as any} />
                                <span style={{ fontSize: 10, color: '#ffa726' } as any}>{t.name}</span>
                            </div>
                        ))}
                    </div>
                ))}

                {tasks.filter(t => !entityNodes.some(e => t.entities.includes(e.id))).map(t => (
                    <div key={t.id} style={{
                        marginBottom: 4, padding: '3px 6px', borderRadius: 3,
                        background: '#2a1e1e', border: '1px solid #443',
                    } as any}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 4 } as any}>
                            <span className="codicon codicon-tasklist" style={{ fontSize: 11, color: '#ffa726' } as any} />
                            <span style={{ fontWeight: 600, color: '#ffa726' } as any}>{t.name}</span>
                            <span style={{ fontSize: 9, color: '#888', marginLeft: 'auto' } as any}>未分配</span>
                        </div>
                    </div>
                ))}

                {entityNodes.length === 0 && tasks.length === 0 && (
                    <div style={{ color: '#888', padding: '4px 0' } as any}>暂无超图数据</div>
                )}
            </div>
        );
    }
}
