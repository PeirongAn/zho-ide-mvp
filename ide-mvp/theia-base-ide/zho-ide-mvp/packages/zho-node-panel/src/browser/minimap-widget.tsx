import * as React from 'react';
import { injectable, inject, postConstruct } from '@theia/core/shared/inversify';
import { ReactWidget } from '@theia/core/lib/browser/widgets/react-widget';
import { Message } from '@theia/core/lib/browser/widgets/widget';
import { ExtractableWidget } from '@theia/core/lib/browser/widgets';
import { MINIMAP_ID, MINIMAP_LABEL, NodeInfo, HistorySnapshot } from '../common/protocol';
import { Minimap, PathWaypoint, EntityTrail } from './minimap';
import { NodePanelService, GanttLaneWaypoints } from './node-panel-service';
import { OperatorDirectiveCard, HumanDirective, HumanResponsePayload, isSpatialDirective, isBTReviewDirective } from './operator-directive-card';

import './style.css';

@injectable()
export class MinimapWidget extends ReactWidget implements ExtractableWidget {
    static readonly ID = MINIMAP_ID;
    static readonly LABEL = MINIMAP_LABEL;

    isExtractable: boolean = true;
    secondaryWindow: Window | undefined = undefined;

    @inject(NodePanelService)
    protected readonly nodePanelService: NodePanelService;

    protected nodes: NodeInfo[] = [];
    protected navMeshData: any = null;
    protected planningEntityId?: string;
    protected plannedPath?: PathWaypoint[];

    protected rewindTimestamp?: number;
    protected rewindSnapshot?: HistorySnapshot;
    protected rewindNodes: NodeInfo[] = [];
    protected rewindTrails: EntityTrail[] = [];

    protected patrolPickingMode = false;
    protected patrolPoints: PathWaypoint[] = [];
    protected confirmedPatrolPoints: PathWaypoint[] = [];
    protected ganttWaypoints: GanttLaneWaypoints[] = [];
    protected highlightEntityIds: Set<string> | null = null;

    protected pendingDirectives: HumanDirective[] = [];
    protected directiveMinimized = false;
    protected directivePatrolCount = 0;

    @postConstruct()
    protected init(): void {
        this.id = MinimapWidget.ID;
        this.title.label = MinimapWidget.LABEL;
        this.title.caption = MinimapWidget.LABEL;
        this.title.closable = true;
        this.title.iconClass = 'codicon codicon-map';

        this.nodePanelService.onNodesChanged(nodes => {
            this.nodes = nodes;
            if (!this.rewindTimestamp) {
                this.update();
            }
        });

        this.nodePanelService.onNavMeshChanged(data => {
            this.navMeshData = data;
            this.update();
        });

        this.nodePanelService.onPathPlanResult(result => {
            if (result.status === 'success' && result.waypoints) {
                this.plannedPath = result.waypoints;
            } else {
                this.plannedPath = undefined;
            }
            this.planningEntityId = undefined;
            this.update();
        });

        this.nodePanelService.onExecutePathResult(() => {
            this.plannedPath = undefined;
            this.update();
        });

        this.nodePanelService.onPlanningRequested(entityId => {
            this.startPlanning(entityId);
        });

        this.nodePanelService.onRewindChanged(state => {
            if (state) {
                this.rewindTimestamp = state.timestamp;
                this.rewindSnapshot = state.snapshot;
                this.rewindNodes = this.snapshotToNodes(state.snapshot);
                this.rewindTrails = this.computeTrails(state.snapshot, state.timestamp);
            } else {
                this.rewindTimestamp = undefined;
                this.rewindSnapshot = undefined;
                this.rewindNodes = [];
                this.rewindTrails = [];
            }
            this.update();
        });

        this.nodePanelService.onPatrolPointPicking(event => {
            this.patrolPickingMode = event.active;
            if (!event.active) {
                // picking ended externally
            }
            this.update();
        });

        this.nodePanelService.onRequestPatrolSubmit(() => {
            if (this.patrolPickingMode && this.patrolPoints.length > 0) {
                this.handleFinishPatrolPicking();
            }
        });

        this.nodePanelService.onGanttWaypointsChanged(lanes => {
            this.ganttWaypoints = lanes;
            this.update();
        });

        this.nodePanelService.onHumanDirective((directive: any) => {
            this.pendingDirectives.push(directive as HumanDirective);
            this.directiveMinimized = false;
            if (this.pendingDirectives.length === 1 && isSpatialDirective(directive?.directive_type)) {
                this.nodePanelService.startPatrolPointPicking();
            }
            this.update();
        });

        this.nodePanelService.onPatrolPointCountChanged((count: number) => {
            this.directivePatrolCount = count;
            this.update();
        });

        this.nodePanelService.onCapabilityFilterChanged(capId => {
            if (!capId) {
                this.highlightEntityIds = null;
            } else {
                const matched = new Set<string>();
                for (const node of this.nodes) {
                    if (!node.online) continue;
                    const hasCap = node.structuredCapabilities?.some(c => (c.id || c.name) === capId)
                        || node.capabilities?.includes(capId);
                    if (hasCap) matched.add(node.nodeId);
                }
                this.highlightEntityIds = matched;
            }
            this.update();
        });

        this.refreshNodes();
        this.navMeshData = this.nodePanelService.getNavMeshData();
        this.update();
    }

    protected computeTrails(snapshot: HistorySnapshot | undefined, toTs: number | undefined): EntityTrail[] {
        if (!snapshot || !toTs) return [];
        const store = this.nodePanelService.historyStore;
        const fromTs = store.getFirstTimestamp();
        if (fromTs === null) return [];

        const trails: EntityTrail[] = [];
        snapshot.entities.forEach(ent => {
            const points = store.getEntityTrail(ent.entityId, fromTs, toTs);
            if (points.length >= 2) {
                trails.push({ entityId: ent.entityId, points });
            }
        });
        return trails;
    }

    protected snapshotToNodes(snapshot: HistorySnapshot | undefined): NodeInfo[] {
        if (!snapshot) return [];
        const result: NodeInfo[] = [];
        snapshot.entities.forEach(ent => {
            result.push({
                nodeId: ent.entityId,
                nodeType: ent.category,
                online: true,
                lastHeartbeat: snapshot.timestamp,
                pose: ent.pose ? { x: ent.pose.x, y: ent.pose.y, z: ent.pose.z, yaw: ent.pose.yaw } : undefined,
                entityState: ent.state,
                category: ent.category as any,
                displayName: ent.displayName,
            });
        });
        return result;
    }

    protected onActivateRequest(msg: Message): void {
        super.onActivateRequest(msg);
        this.node.focus();
    }

    protected async refreshNodes(): Promise<void> {
        this.nodes = await this.nodePanelService.getAllNodes();
        this.update();
    }

    protected handleMinimapFocus = (entityId: string): void => {
        this.nodePanelService.focusEntity(entityId);
    };

    startPlanning(entityId: string): void {
        this.planningEntityId = entityId;
        this.plannedPath = undefined;
        this.update();
    }

    protected handleCancelPlanning = (): void => {
        this.planningEntityId = undefined;
        this.plannedPath = undefined;
        this.update();
    };

    protected handleDestinationPicked = (worldX: number, worldY: number): void => {
        if (!this.planningEntityId) return;
        const entity = this.nodes.find(n => n.nodeId === this.planningEntityId);
        if (!entity?.pose) return;
        this.nodePanelService.requestPathPlan(
            this.planningEntityId,
            entity.pose,
            { x: worldX, y: worldY, z: entity.pose.z }
        );
    };

    protected handleSelectEntity = (e: React.ChangeEvent<HTMLSelectElement>): void => {
        const entityId = e.target.value;
        if (entityId) {
            this.startPlanning(entityId);
        }
    };

    protected handlePatrolPointPicked = (worldX: number, worldY: number): void => {
        this.patrolPoints.push({ x: worldX, y: worldY, z: 0 });
        this.nodePanelService.notifyPatrolPointCountChanged(this.patrolPoints.length);
        this.update();
    };

    protected handleFinishPatrolPicking = (): void => {
        const active = this.pendingDirectives[0];
        if (active && isSpatialDirective(active.directive_type) && this.patrolPoints.length > 0) {
            this.handleDirectiveSubmitPatrol();
            return;
        }
        this.nodePanelService.finishPatrolPointPicking(this.patrolPoints);
        this.confirmedPatrolPoints = [...this.patrolPoints];
        this.patrolPickingMode = false;
        this.patrolPoints = [];
        this.update();
    };

    protected handleCancelPatrolPicking = (): void => {
        this.nodePanelService.cancelPatrolPointPicking();
        this.patrolPickingMode = false;
        this.patrolPoints = [];
        // confirmedPatrolPoints 保持不变
        this.update();
    };

    protected handleUndoPatrolPoint = (): void => {
        this.patrolPoints.pop();
        this.nodePanelService.notifyPatrolPointCountChanged(this.patrolPoints.length);
        this.update();
    };

    protected handleDirectiveResponse = (response: HumanResponsePayload): void => {
        console.log(`[MinimapWidget] directive response: id=${response.directive_id} decision=${response.decision} waypoints=${response.waypoints?.length ?? 0}`);

        const directive = this.pendingDirectives.find(d => d.directive_id === response.directive_id)
            ?? this.pendingDirectives[0];

        if (directive && isBTReviewDirective(directive.directive_type)) {
            this._routeBTReviewResponse(response, directive);
        } else {
            this.nodePanelService.sendMessage({ type: 'human_response', data: response });
        }

        const idx = this.pendingDirectives.findIndex(d => d.directive_id === response.directive_id);
        if (idx >= 0) {
            this.pendingDirectives.splice(idx, 1);
        } else {
            this.pendingDirectives.shift();
        }
        this.directivePatrolCount = 0;

        const next = this.pendingDirectives[0];
        if (next && isSpatialDirective(next.directive_type)) {
            this.nodePanelService.startPatrolPointPicking();
        }
        this.update();
    };

    protected _routeBTReviewResponse(response: HumanResponsePayload, directive: HumanDirective): void {
        const briefing = directive.situation_briefing || {};
        const tree = this.nodePanelService.pendingReviewTree;

        if (tree && !tree.rootId && tree.root_id) { tree.rootId = tree.root_id; }
        if (tree && !tree.id && tree.tree_id) { tree.id = tree.tree_id; }

        const treeId: string = briefing.tree_id || tree?.id || tree?.tree_id || '';
        const edits: any[] = response.response_data?.edits || [];

        if (edits.length > 0 && tree?.nodes) {
            for (const edit of edits) {
                if (edit.edit_type === 'reassign' && edit.node_id && edit.new_entity) {
                    const node = tree.nodes[edit.node_id];
                    if (node) {
                        node.executorId = edit.new_entity;
                        node.executor_id = edit.new_entity;
                    }
                }
            }
        }

        switch (response.decision) {
            case 'approve': {
                const approvedTree = tree
                    ? { ...tree, status: 'approved', updatedAt: new Date().toISOString() }
                    : undefined;
                this.nodePanelService.sendMessage({
                    type: 'bt_approve',
                    data: { treeId, tree: approvedTree },
                });
                console.log(`[MinimapWidget] BT plan approved via directive card: ${treeId} (${edits.length} edits)`);
                break;
            }
            case 'replan':
                this.nodePanelService.sendMessage({
                    type: 'bt_replan',
                    data: { treeId, currentTree: tree },
                });
                console.log(`[MinimapWidget] BT plan replan requested via directive card: ${treeId}`);
                break;
            case 'reject':
                console.log(`[MinimapWidget] BT plan rejected via directive card: ${treeId}`);
                break;
            default:
                this.nodePanelService.sendMessage({ type: 'human_response', data: response });
        }
    }

    protected handleDirectiveSubmitPatrol = (): void => {
        const active = this.pendingDirectives[0];
        if (!active) {
            console.warn('[MinimapWidget] submitPatrol: no active directive');
            return;
        }
        if (this.patrolPoints.length === 0) {
            console.warn('[MinimapWidget] submitPatrol: no patrol points collected');
            return;
        }

        const waypoints = [...this.patrolPoints];
        console.log(`[MinimapWidget] submitPatrol: ${waypoints.length} points for directive ${active.directive_id}`);

        this.confirmedPatrolPoints = waypoints;
        this.patrolPickingMode = false;
        this.patrolPoints = [];
        this.nodePanelService.cancelPatrolPointPicking();

        this.handleDirectiveResponse({
            directive_id: active.directive_id,
            decision: 'submit_waypoints',
            waypoints,
        });
    };

    protected handleDirectiveDismiss = (): void => {
        this.directiveMinimized = true;
        this.update();
    };

    protected handleDirectiveRestore = (): void => {
        this.directiveMinimized = false;
        this.update();
    };

    protected handleSyncToUE = (): void => {
        if (!this.rewindSnapshot) return;
        const entities: { entityId: string; pose: { x: number; y: number; z: number; yaw?: number } }[] = [];
        this.rewindSnapshot.entities.forEach(ent => {
            if (ent.pose) {
                entities.push({ entityId: ent.entityId, pose: ent.pose });
            }
        });
        this.nodePanelService.executeTeleport(entities);
    };

    protected render(): React.ReactNode {
        const isRewinding = this.rewindTimestamp != null;
        const displayNodes = isRewinding ? this.rewindNodes : this.nodes;
        const plannable = this.nodes.filter(n => n.online && n.pose);
        const activeDirective = this.pendingDirectives[0] ?? null;

        return (
            <div className="minimap-widget">
                {/* Floating operator directive overlay */}
                {activeDirective && !this.directiveMinimized && (
                    <div className="minimap-directive-overlay">
                        <OperatorDirectiveCard
                            directive={activeDirective}
                            compact={true}
                            patrolPointCount={this.directivePatrolCount}
                            queueLength={this.pendingDirectives.length}
                            availableEntities={isBTReviewDirective(activeDirective.directive_type)
                                ? plannable.map(n => n.nodeId)
                                : undefined}
                            onResponse={this.handleDirectiveResponse}
                            onSubmitPatrolPoints={isSpatialDirective(activeDirective.directive_type) ? this.handleDirectiveSubmitPatrol : undefined}
                            onDismiss={this.handleDirectiveDismiss}
                        />
                    </div>
                )}
                {activeDirective && this.directiveMinimized && (
                    <div className="minimap-directive-minimized" onClick={this.handleDirectiveRestore}>
                        <span>{'\u26A0'}</span>
                        <span>待处理指令 ({this.pendingDirectives.length})</span>
                    </div>
                )}
                {isRewinding && (
                    <div className="minimap-rewind-bar">
                        <span className="codicon codicon-history" />
                        <span>回溯模式</span>
                        <button className="minimap-sync-btn" onClick={this.handleSyncToUE}>
                            同步到UE
                        </button>
                    </div>
                )}
                <Minimap
                    navMesh={this.navMeshData}
                    nodes={displayNodes}
                    planningEntityId={isRewinding ? undefined : this.planningEntityId}
                    plannedPath={isRewinding ? undefined : this.plannedPath}
                    entityTrails={isRewinding ? this.rewindTrails : undefined}
                    patrolPickingMode={this.patrolPickingMode}
                    patrolPoints={this.patrolPickingMode ? this.patrolPoints : this.confirmedPatrolPoints}
                    ganttWaypoints={this.ganttWaypoints}
                    highlightEntityIds={this.highlightEntityIds}
                    onFocusEntity={this.handleMinimapFocus}
                    onDestinationPicked={isRewinding ? undefined : this.handleDestinationPicked}
                    onPatrolPointPicked={this.patrolPickingMode ? this.handlePatrolPointPicked : undefined}
                />
                <div className="minimap-toolbar">
                    {this.patrolPickingMode ? (
                        <div className="planning-bar patrol-picking-bar">
                            <span className="planning-label">
                                巡逻点选择 ({this.patrolPoints.length} 个)
                            </span>
                            <span className="planning-hint">点击地图添加巡逻点</span>
                            {this.patrolPoints.length > 0 && (
                                <button className="btn-cancel" onClick={this.handleUndoPatrolPoint}>撤销</button>
                            )}
                            <button className="btn-cancel" onClick={this.handleFinishPatrolPicking}
                                disabled={this.patrolPoints.length === 0}
                                style={{ opacity: this.patrolPoints.length === 0 ? 0.5 : 1 }}
                            >确认</button>
                            <button className="btn-cancel" onClick={this.handleCancelPatrolPicking}>取消</button>
                        </div>
                    ) : !isRewinding && this.planningEntityId ? (
                        <div className="planning-bar">
                            <span className="planning-label">
                                规划: {this.planningEntityId}
                            </span>
                            <span className="planning-hint">点击地图选择目标</span>
                            <button className="btn-cancel" onClick={this.handleCancelPlanning}>取消</button>
                        </div>
                    ) : !isRewinding ? (
                        <div className="minimap-action-bar">
                            {this.confirmedPatrolPoints.length > 0 && (
                                <span className="minimap-patrol-info">
                                    巡逻点: {this.confirmedPatrolPoints.length} 个
                                </span>
                            )}
                            <select
                                className="entity-select"
                                value=""
                                onChange={this.handleSelectEntity}
                            >
                                <option value="" disabled>选择实体进行路径规划...</option>
                                {plannable.map(n => (
                                    <option key={n.nodeId} value={n.nodeId}>
                                        {n.displayName || n.nodeId} ({n.category || n.nodeType})
                                    </option>
                                ))}
                            </select>
                        </div>
                    ) : null}
                </div>
            </div>
        );
    }
}
