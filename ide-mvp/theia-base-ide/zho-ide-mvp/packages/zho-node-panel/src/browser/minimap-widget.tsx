import * as React from 'react';
import { injectable, inject, postConstruct } from '@theia/core/shared/inversify';
import { ReactWidget } from '@theia/core/lib/browser/widgets/react-widget';
import { Message } from '@theia/core/lib/browser/widgets/widget';
import { ExtractableWidget } from '@theia/core/lib/browser/widgets';
import { MINIMAP_ID, MINIMAP_LABEL, NodeInfo, HistorySnapshot, SceneMapData } from '../common/protocol';
import { Minimap, PathWaypoint, EntityTrail } from './minimap';
import { NodePanelService, GanttLaneWaypoints } from './node-panel-service';
import { OperatorDirectiveCard, HumanDirective, HumanResponsePayload, ZoneInfo, isSpatialDirective, isBTReviewDirective, needsNavAssist } from './operator-directive-card';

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
    protected sceneMapData: SceneMapData | null = null;
    protected rewindTimestamp?: number;
    protected rewindSnapshot?: HistorySnapshot;
    protected rewindNodes: NodeInfo[] = [];
    protected rewindTrails: EntityTrail[] = [];

    protected patrolPickingMode = false;
    protected patrolPoints: PathWaypoint[] = [];
    protected confirmedPatrolPoints: PathWaypoint[] = [];
    protected ganttWaypoints: GanttLaneWaypoints[] = [];
    protected highlightEntityIds: Set<string> | null = null;
    protected zoneCoverage: Record<string, { status: string; entity_id?: string; timestamp?: number }> = {};
    /** scanGrids: keyed by zone_id, value is a cell list (including delta-merged state) */
    protected scanGrids: Record<string, Array<{row: number; col: number; cx: number; cy: number; scanned: boolean}>> = {};

    /** Sweep grid: "robot vacuum" style coverage. Cell size in world cm. */
    protected static readonly SWEEP_CELL_SIZE = 200; // 2m per cell
    protected sweptCells: Set<string> = new Set();
    protected prevEntityPoses: Map<string, { x: number; y: number }> = new Map();

    protected pendingDirectives: HumanDirective[] = [];
    protected directiveMinimized = false;
    protected directivePatrolCount = 0;

    protected commandEntityId = '';
    protected commandMovePicking = false;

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
                this.updateSweepGrid(nodes);
                this.update();
            }
        });

        this.nodePanelService.onNavMeshChanged(data => {
            this.navMeshData = data;
            this.update();
        });

        this.nodePanelService.onSceneMapChanged(data => {
            this.sceneMapData = data;
            this.update();
        });

        this.nodePanelService.onZoneCoverageChanged(data => {
            if (data?.zones) {
                this.zoneCoverage = data.zones;
                this.update();
            }
        });

        this.nodePanelService.onScanGridChanged(data => {
            if (data?.zone_id && data?.cells) {
                const zoneId: string = data.zone_id;
                if (data.delta) {
                    // Delta update: merge scanned cells into existing state
                    const existing = this.scanGrids[zoneId] || [];
                    const scannedSet = new Set(
                        (data.cells as Array<{row: number; col: number}>).map(c => `${c.row},${c.col}`)
                    );
                    const merged = existing.map((c: {row: number; col: number; cx: number; cy: number; scanned: boolean}) =>
                        scannedSet.has(`${c.row},${c.col}`) ? { ...c, scanned: true } : c
                    );
                    this.scanGrids = { ...this.scanGrids, [zoneId]: merged };
                } else {
                    // Full state: replace entirely
                    this.scanGrids = { ...this.scanGrids, [zoneId]: data.cells };
                }
                this.update();
            }
        });

        this.nodePanelService.onPlanningRequested(entityId => {
            this.commandEntityId = entityId;
            this.update();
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
            const d = directive as HumanDirective;
            if (this.pendingDirectives.length === 1 && (isSpatialDirective(d.directive_type) || needsNavAssist(d))) {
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
        this.sceneMapData = this.nodePanelService.getSceneMapData();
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

    /**
     * Mark grid cells along each machine entity's movement path as "swept".
     * Interpolates between previous and current positions so no cells are skipped.
     */
    protected updateSweepGrid(nodes: NodeInfo[]): void {
        const cs = MinimapWidget.SWEEP_CELL_SIZE;
        let changed = false;
        for (const node of nodes) {
            if (!node.online || !node.pose) continue;
            const cat = (node as any).category;
            if (cat !== 'machine') continue;

            const cx = node.pose.x;
            const cy = node.pose.y;
            const prev = this.prevEntityPoses.get(node.nodeId);
            this.prevEntityPoses.set(node.nodeId, { x: cx, y: cy });

            if (!prev) {
                // First sighting: mark current cell
                const key = `${Math.floor(cx / cs)},${Math.floor(cy / cs)}`;
                if (!this.sweptCells.has(key)) { this.sweptCells.add(key); changed = true; }
                continue;
            }

            // Bresenham-style walk from prev to current to mark all cells in between
            const c0 = Math.floor(prev.x / cs), r0 = Math.floor(prev.y / cs);
            const c1 = Math.floor(cx / cs), r1 = Math.floor(cy / cs);
            const dc = Math.abs(c1 - c0), dr = Math.abs(r1 - r0);
            const sc = c0 < c1 ? 1 : -1, sr = r0 < r1 ? 1 : -1;
            let err = dc - dr;
            let cc = c0, rr = r0;
            const limit = dc + dr + 1;
            for (let i = 0; i < limit; i++) {
                const key = `${cc},${rr}`;
                if (!this.sweptCells.has(key)) { this.sweptCells.add(key); changed = true; }
                if (cc === c1 && rr === r1) break;
                const e2 = 2 * err;
                if (e2 > -dr) { err -= dr; cc += sc; }
                if (e2 < dc) { err += dc; rr += sr; }
            }
        }
        if (changed) {
            // Force new Set reference so React detects the change
            this.sweptCells = new Set(this.sweptCells);
        }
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
        this.commandEntityId = entityId;
        this.update();
    }

    protected handlePatrolPointPicked = (worldX: number, worldY: number): void => {
        const z = this.inferZFromSceneMap(worldX, worldY);
        this.patrolPoints.push({ x: worldX, y: worldY, z });
        this.nodePanelService.notifyPatrolPointCountChanged(this.patrolPoints.length);
        this.update();
    };

    private inferZFromSceneMap(_worldX: number, _worldY: number): number {
        const sm = this.sceneMapData;
        if (!sm?.floors?.length) return 150;
        const defaultFloor = sm.floors.find((f: any) => f.is_default) || sm.floors[0];
        if (!defaultFloor?.z_range) return 150;
        return (defaultFloor.z_range.min + defaultFloor.z_range.max) / 2;
    }

    protected handleFinishPatrolPicking = (): void => {
        const active = this.pendingDirectives[0];
        if (active && (isSpatialDirective(active.directive_type) || needsNavAssist(active)) && this.patrolPoints.length > 0) {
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
        if (next && (isSpatialDirective(next.directive_type) || needsNavAssist(next))) {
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

    // ===== 遥控指令 =====

    protected handleCommandEntityChange = (e: React.ChangeEvent<HTMLSelectElement>): void => {
        this.commandEntityId = e.target.value;
        this.update();
    };

    protected handleCommandMoveTo = (): void => {
        if (!this.commandEntityId) return;
        this.commandMovePicking = true;
        this.update();
    };

    protected handleCommandMoveDestination = (worldX: number, worldY: number): void => {
        if (!this.commandEntityId || !this.commandMovePicking) return;
        const entity = this.nodes.find(n => n.nodeId === this.commandEntityId);
        if (!entity?.pose) return;
        const z = this.inferZFromSceneMap(worldX, worldY);
        this.nodePanelService.dispatchEntityCommand(this.commandEntityId, 'navigation.move_to', {
            end: { x: worldX, y: worldY, z },
            start: { x: entity.pose.x, y: entity.pose.y, z: entity.pose.z },
        });
        this.commandMovePicking = false;
        this.update();
    };

    protected handleCommandCancelMove = (): void => {
        this.commandMovePicking = false;
        this.update();
    };

    protected handleCommandScan = (): void => {
        if (!this.commandEntityId) return;
        const entity = this.nodes.find(n => n.nodeId === this.commandEntityId);
        const zone = this.resolveNearestZone(entity);
        this.nodePanelService.dispatchEntityCommand(this.commandEntityId, 'perception.scan_zone', {
            zone_id: zone?.id,
        });
    };

    protected handleCommandPatrol = (): void => {
        if (!this.commandEntityId) return;
        this.nodePanelService.startPatrolPointPicking();
    };

    protected handleCommandHalt = (): void => {
        if (!this.commandEntityId) return;
        this.nodePanelService.dispatchEntityCommand(this.commandEntityId, 'halt', {});
    };

    private resolveNearestZone(entity: NodeInfo | undefined): { id: string; display_name: string } | undefined {
        if (!entity?.pose || !this.sceneMapData?.zones?.length) return undefined;
        const { x, y } = entity.pose;
        for (const zone of this.sceneMapData.zones) {
            if (!zone.boundary_2d?.length) continue;
            if (this.pointInPolygon(x, y, zone.boundary_2d)) {
                return { id: zone.id, display_name: zone.display_name || (zone as any).name || zone.id };
            }
        }
        return undefined;
    }

    private pointInPolygon(px: number, py: number, polygon: Array<{ x: number; y: number }>): boolean {
        let inside = false;
        for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
            const xi = polygon[i].x, yi = polygon[i].y;
            const xj = polygon[j].x, yj = polygon[j].y;
            if (((yi > py) !== (yj > py)) && (px < (xj - xi) * (py - yi) / (yj - yi) + xi)) {
                inside = !inside;
            }
        }
        return inside;
    }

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
        const controllable = this.nodes.filter(n => n.category === 'machine' || n.category === 'human');
        const activeDirective = this.pendingDirectives[0] ?? null;
        const cmdEntity = controllable.find(n => n.nodeId === this.commandEntityId);
        const availableZones: ZoneInfo[] = (this.sceneMapData?.zones || []).map(z => ({
            id: z.id,
            display_name: z.display_name || (z as any).name || z.id,
        }));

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
                            availableZones={availableZones}
                            onResponse={this.handleDirectiveResponse}
                            onSubmitPatrolPoints={(isSpatialDirective(activeDirective.directive_type) || needsNavAssist(activeDirective)) ? this.handleDirectiveSubmitPatrol : undefined}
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
                    sceneMap={this.sceneMapData}
                    nodes={displayNodes}
                    planningEntityId={this.commandMovePicking ? this.commandEntityId : undefined}
                    plannedPath={undefined}
                    entityTrails={isRewinding ? this.rewindTrails : undefined}
                    patrolPickingMode={this.patrolPickingMode}
                    patrolPoints={this.patrolPickingMode ? this.patrolPoints : this.confirmedPatrolPoints}
                    ganttWaypoints={this.ganttWaypoints}
                    highlightEntityIds={this.highlightEntityIds}
                    zoneCoverage={this.zoneCoverage}
                    scanGrids={this.scanGrids}
                    sweptCells={this.sweptCells}
                    sweepCellSize={MinimapWidget.SWEEP_CELL_SIZE}
                    onFocusEntity={this.handleMinimapFocus}
                    onDestinationPicked={this.commandMovePicking ? this.handleCommandMoveDestination : undefined}
                    onPatrolPointPicked={this.patrolPickingMode ? this.handlePatrolPointPicked : undefined}
                />
                <div className="minimap-toolbar">
                    {this.commandMovePicking ? (
                        <div className="planning-bar command-move-bar">
                            <span className="planning-label">
                                移动: {cmdEntity?.displayName || this.commandEntityId}
                            </span>
                            <span className="planning-hint">点击地图选择目标位置</span>
                            <button className="btn-cancel" onClick={this.handleCommandCancelMove}>取消</button>
                        </div>
                    ) : this.patrolPickingMode ? (
                        <div className="planning-bar patrol-picking-bar">
                            <span className="planning-label">
                                地图选点 ({this.patrolPoints.length} 个)
                            </span>
                            <span className="planning-hint">点击地图添加点（巡逻 / 路径跟随等）</span>
                            {this.patrolPoints.length > 0 && (
                                <button className="btn-cancel" onClick={this.handleUndoPatrolPoint}>撤销</button>
                            )}
                            <button className="btn-cancel" onClick={this.handleFinishPatrolPicking}
                                disabled={this.patrolPoints.length === 0}
                                style={{ opacity: this.patrolPoints.length === 0 ? 0.5 : 1 }}
                            >确认</button>
                            <button className="btn-cancel" onClick={this.handleCancelPatrolPicking}>取消</button>
                        </div>
                    ) : null}
                </div>
                {/* 遥控指令栏 */}
                {!isRewinding && (
                    <div className="minimap-command-bar">
                        <div className="command-bar-header">遥控指令</div>
                        <div className="command-bar-body">
                            <select
                                className="entity-select command-entity-select"
                                value={this.commandEntityId}
                                onChange={this.handleCommandEntityChange}
                            >
                                <option value="" disabled>选择实体...</option>
                                {controllable.map(n => (
                                    <option key={n.nodeId} value={n.nodeId}>
                                        {n.displayName || n.nodeId} ({n.online ? '' : '[离线] '}{n.category || n.nodeType})
                                    </option>
                                ))}
                            </select>
                            <div className="command-buttons">
                                <button
                                    className="command-btn command-btn-move"
                                    disabled={!this.commandEntityId}
                                    onClick={this.handleCommandMoveTo}
                                    title="navigation.move_to"
                                >
                                    <span className="codicon codicon-arrow-right" />
                                    移动到位置
                                </button>
                                <button
                                    className="command-btn command-btn-scan"
                                    disabled={!this.commandEntityId}
                                    onClick={this.handleCommandScan}
                                    title="perception.scan_zone"
                                >
                                    <span className="codicon codicon-search" />
                                    扫描
                                </button>
                                <button
                                    className="command-btn command-btn-patrol"
                                    disabled={!this.commandEntityId}
                                    onClick={this.handleCommandPatrol}
                                    title="patrol"
                                >
                                    <span className="codicon codicon-compass" />
                                    巡逻
                                </button>
                                <button
                                    className="command-btn command-btn-halt"
                                    disabled={!this.commandEntityId}
                                    onClick={this.handleCommandHalt}
                                    title="halt"
                                >
                                    <span className="codicon codicon-debug-stop" />
                                    停止
                                </button>
                            </div>
                        </div>
                    </div>
                )}
            </div>
        );
    }
}
