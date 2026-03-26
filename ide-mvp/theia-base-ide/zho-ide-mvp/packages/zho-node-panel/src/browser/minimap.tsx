import * as React from 'react';
import { NodeInfo, SceneMapData } from '../common/protocol';
import type { GanttLaneWaypoints } from './node-panel-service';

const ENTITY_COLORS: Record<string, string> = {
    human: '#66bb6a',
    machine: '#42a5f5',
    object: '#9e9e9e',
    robot: '#42a5f5',
    uav: '#ff9800',
};

const NAVMESH_FILL = 'rgba(66, 165, 245, 0.12)';
const NAVMESH_STROKE = 'rgba(66, 165, 245, 0.3)';
const OBSTACLE_FILL = 'rgba(158, 158, 158, 0.25)';
const OBSTACLE_STROKE = 'rgba(158, 158, 158, 0.6)';
const DOT_RADIUS = 5;
const PADDING = 12;
const DEST_COLOR = '#ef5350';
const PATH_COLOR = '#ffa726';
const PATROL_COLOR = '#ab47bc';
const PATROL_POINT_RADIUS = 6;
const GANTT_LANE_COLORS = ['#42a5f5', '#ff9800', '#66bb6a', '#ef5350', '#ab47bc', '#26c6da'];
const GANTT_WP_RADIUS = 5;

export interface NavMeshObstacle {
    id: string;
    name?: string;
    type?: string;
    position: { x: number; y: number; z: number };
    extent?: { x: number; y: number; z: number };
    vertices?: number[][];
}

export interface NavMeshData {
    bounds: { minX: number; minY: number; maxX: number; maxY: number };
    vertices: number[][];
    triangles: number[][];
    obstacles?: NavMeshObstacle[];
}

export interface PathWaypoint {
    x: number;
    y: number;
    z: number;
}

export interface EntityTrail {
    entityId: string;
    points: Array<{ x: number; y: number; z: number; ts: number }>;
    color?: string;
}

/** Zone coverage status keyed by zone_id */
export type ZoneCoverageMap = Record<string, { status: string; entity_id?: string; timestamp?: number }>;

/** Scan grid cells keyed by zone_id */
export type ScanGridMap = Record<string, Array<{ row: number; col: number; cx: number; cy: number; scanned: boolean }>>;

interface MinimapProps {
    navMesh: NavMeshData | null;
    nodes: NodeInfo[];
    planningEntityId?: string;
    plannedPath?: PathWaypoint[];
    entityTrails?: EntityTrail[];
    patrolPickingMode?: boolean;
    patrolPoints?: PathWaypoint[];
    ganttWaypoints?: GanttLaneWaypoints[];
    /** 能力筛选器匹配的实体 ID 集合（不在集合中的实体以半透明显示） */
    highlightEntityIds?: Set<string> | null;
    /** Scene map for zone boundaries and landmarks */
    sceneMap?: SceneMapData | null;
    /** Zone coverage status for color-coding zones */
    zoneCoverage?: ZoneCoverageMap;
    /** Scan grid cells per zone for coverage visualization */
    scanGrids?: ScanGridMap;
    /** "Robot vacuum" swept cell keys ("col,row") */
    sweptCells?: Set<string>;
    /** World-unit size per sweep cell (default 200 cm = 2 m) */
    sweepCellSize?: number;
    onFocusEntity?: (entityId: string) => void;
    onDestinationPicked?: (worldX: number, worldY: number) => void;
    onPatrolPointPicked?: (worldX: number, worldY: number) => void;
}

function computeBounds(
    navMesh: NavMeshData | null,
    nodes: NodeInfo[],
    sceneMap?: SceneMapData | null,
): { minX: number; minY: number; maxX: number; maxY: number } | null {
    // Priority 1: scene map world_frame.bounds — always covers the full scene
    const wb = sceneMap?.world_frame?.bounds;
    if (wb && wb.min && wb.max) {
        const minX = Math.min(wb.min.x, wb.max.x);
        const maxX = Math.max(wb.min.x, wb.max.x);
        const minY = Math.min(wb.min.y, wb.max.y);
        const maxY = Math.max(wb.min.y, wb.max.y);
        if (maxX > minX && maxY > minY) {
            return { minX, minY, maxX, maxY };
        }
    }

    // Priority 2: navMesh bounds
    if (navMesh?.bounds) {
        return navMesh.bounds;
    }

    // Priority 3: derive from scene map zone geometry
    if (sceneMap?.zones && sceneMap.zones.length > 0) {
        let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
        for (const zone of sceneMap.zones) {
            if (zone.boundary_2d) {
                for (const pt of zone.boundary_2d) {
                    minX = Math.min(minX, pt.x); maxX = Math.max(maxX, pt.x);
                    minY = Math.min(minY, pt.y); maxY = Math.max(maxY, pt.y);
                }
            } else if (zone.center && zone.radius) {
                minX = Math.min(minX, zone.center.x - zone.radius);
                maxX = Math.max(maxX, zone.center.x + zone.radius);
                minY = Math.min(minY, zone.center.y - zone.radius);
                maxY = Math.max(maxY, zone.center.y + zone.radius);
            }
        }
        if (isFinite(minX) && maxX > minX && maxY > minY) {
            const pad = Math.max(maxX - minX, maxY - minY) * 0.08;
            return { minX: minX - pad, minY: minY - pad, maxX: maxX + pad, maxY: maxY + pad };
        }
    }

    // Priority 4: entity positions
    const poses = nodes.filter(n => n.pose && n.online).map(n => n.pose!);
    if (poses.length === 0) return null;

    let minX = poses[0].x, maxX = poses[0].x;
    let minY = poses[0].y, maxY = poses[0].y;
    for (const p of poses) {
        minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
        minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y);
    }
    const pad = Math.max((maxX - minX), (maxY - minY)) * 0.15 || 500;
    return { minX: minX - pad, minY: minY - pad, maxX: maxX + pad, maxY: maxY + pad };
}

function computeTransform(bounds: { minX: number; minY: number; maxX: number; maxY: number }, w: number, h: number) {
    const rangeX = bounds.maxX - bounds.minX || 1;
    const rangeY = bounds.maxY - bounds.minY || 1;
    const drawW = w - PADDING * 2;
    const drawH = h - PADDING * 2;
    const scale = Math.min(drawW / rangeX, drawH / rangeY);
    const offsetX = PADDING + (drawW - rangeX * scale) / 2;
    const offsetY = PADDING + (drawH - rangeY * scale) / 2;
    return { scale, offsetX, offsetY };
}

const TRAIL_COLORS = ['#42a5f5', '#ff9800', '#66bb6a', '#ab47bc', '#ef5350'];

export const Minimap: React.FC<MinimapProps> = ({ navMesh, nodes, planningEntityId, plannedPath, entityTrails, patrolPickingMode, patrolPoints, ganttWaypoints, highlightEntityIds, sceneMap, zoneCoverage, scanGrids, sweptCells, sweepCellSize, onFocusEntity, onDestinationPicked, onPatrolPointPicked }) => {
    const canvasRef = React.useRef<HTMLCanvasElement>(null);
    const containerRef = React.useRef<HTMLDivElement>(null);
    const [size, setSize] = React.useState({ w: 300, h: 180 });
    const [mousePos, setMousePos] = React.useState<{ x: number; y: number } | null>(null);
    const [destination, setDestination] = React.useState<{ x: number; y: number } | null>(null);
    const [selectedFloor, setSelectedFloor] = React.useState<string | null>(null);

    const isPlanning = !!planningEntityId;
    const planningNode = isPlanning ? nodes.find(n => n.nodeId === planningEntityId && n.pose && n.online) : null;

    React.useEffect(() => {
        if (!planningEntityId) {
            setDestination(null);
            setMousePos(null);
        }
    }, [planningEntityId]);

    React.useEffect(() => {
        const el = containerRef.current;
        if (!el) return;
        const obs = new ResizeObserver(entries => {
            for (const e of entries) {
                setSize({ w: e.contentRect.width, h: e.contentRect.height });
            }
        });
        obs.observe(el);
        return () => obs.disconnect();
    }, []);

    // Build floor label list and numeric-floor-ID→label map from sceneMap data.
    // The actual UE data may use string `floor` ("1楼") instead of numeric + floor_name.
    const { floorLabels, floorIdToLabel } = React.useMemo(() => {
        const idToLabel = new Map<number, string>();

        // Path A: structured floors array exists
        if (sceneMap?.floors && sceneMap.floors.length > 0) {
            for (const f of sceneMap.floors) {
                idToLabel.set(f.id, f.name || `F${f.id}`);
            }
            return { floorLabels: sceneMap.floors.map(f => f.name || `F${f.id}`), floorIdToLabel: idToLabel };
        }

        // Path B: derive from zone.floor (may be string "1楼" or number 1)
        if (!sceneMap?.zones) return { floorLabels: [] as string[], floorIdToLabel: idToLabel };
        const ordered: string[] = [];
        const seen = new Set<string>();
        for (const z of sceneMap.zones) {
            const raw = (z as any).floor_name ?? (z as any).floor;
            if (raw == null) continue;
            const label = typeof raw === 'string' ? raw : `F${raw}`;
            if (label === '跨层') continue;
            // Build numeric mapping: parseInt("1楼")→1 or use raw number
            const numId = typeof raw === 'number' ? raw : parseInt(label, 10);
            if (!isNaN(numId)) idToLabel.set(numId, label);
            if (!seen.has(label)) { seen.add(label); ordered.push(label); }
        }
        return { floorLabels: ordered, floorIdToLabel: idToLabel };
    }, [sceneMap]);

    React.useEffect(() => {
        const canvas = canvasRef.current;
        if (!canvas) return;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        const dpr = window.devicePixelRatio || 1;
        canvas.width = size.w * dpr;
        canvas.height = size.h * dpr;
        ctx.scale(dpr, dpr);
        ctx.clearRect(0, 0, size.w, size.h);

        const bounds = computeBounds(navMesh, nodes, sceneMap);
        if (!bounds) {
            ctx.fillStyle = 'rgba(255,255,255,0.3)';
            ctx.font = '12px sans-serif';
            ctx.textAlign = 'center';
            ctx.fillText('等待数据...', size.w / 2, size.h / 2);
            return;
        }

        const { scale, offsetX, offsetY } = computeTransform(bounds, size.w, size.h);

        const toCanvas = (wx: number, wy: number): [number, number] => [
            offsetX + (bounds.maxX - wx) * scale,
            offsetY + (bounds.maxY - wy) * scale,
        ];

        // Nav Mesh triangles
        if (navMesh && navMesh.vertices.length > 0 && navMesh.triangles.length > 0) {
            ctx.fillStyle = NAVMESH_FILL;
            ctx.strokeStyle = NAVMESH_STROKE;
            ctx.lineWidth = 0.5;
            for (const tri of navMesh.triangles) {
                const v0 = navMesh.vertices[tri[0]];
                const v1 = navMesh.vertices[tri[1]];
                const v2 = navMesh.vertices[tri[2]];
                if (!v0 || !v1 || !v2) continue;
                const [x0, y0] = toCanvas(v0[0], v0[1]);
                const [x1, y1] = toCanvas(v1[0], v1[1]);
                const [x2, y2] = toCanvas(v2[0], v2[1]);
                ctx.beginPath();
                ctx.moveTo(x0, y0);
                ctx.lineTo(x1, y1);
                ctx.lineTo(x2, y2);
                ctx.closePath();
                ctx.fill();
                ctx.stroke();
            }
        }

        // NavMesh obstacles (物)
        if (navMesh?.obstacles && navMesh.obstacles.length > 0) {
            for (let obsIdx = 0; obsIdx < navMesh.obstacles.length; obsIdx++) {
                const obs = navMesh.obstacles[obsIdx];
                if (obs.vertices && obs.vertices.length >= 3) {
                    ctx.fillStyle = OBSTACLE_FILL;
                    ctx.strokeStyle = OBSTACLE_STROKE;
                    ctx.lineWidth = 1;
                    ctx.beginPath();
                    const [fx, fy] = toCanvas(obs.vertices[0][0], obs.vertices[0][1]);
                    ctx.moveTo(fx, fy);
                    for (let i = 1; i < obs.vertices.length; i++) {
                        const [vx, vy] = toCanvas(obs.vertices[i][0], obs.vertices[i][1]);
                        ctx.lineTo(vx, vy);
                    }
                    ctx.closePath();
                    ctx.fill();
                    ctx.stroke();
                } else if (obs.extent) {
                    const [cx, cy] = toCanvas(obs.position.x, obs.position.y);
                    const hw = obs.extent.x * scale;
                    const hh = obs.extent.y * scale;
                    ctx.fillStyle = OBSTACLE_FILL;
                    ctx.strokeStyle = OBSTACLE_STROKE;
                    ctx.lineWidth = 1;
                    ctx.fillRect(cx - hw, cy - hh, hw * 2, hh * 2);
                    ctx.strokeRect(cx - hw, cy - hh, hw * 2, hh * 2);
                } else {
                    const [cx, cy] = toCanvas(obs.position.x, obs.position.y);
                    ctx.fillStyle = OBSTACLE_FILL;
                    ctx.strokeStyle = OBSTACLE_STROKE;
                    ctx.lineWidth = 1;
                    ctx.beginPath();
                    ctx.arc(cx, cy, 4, 0, Math.PI * 2);
                    ctx.fill();
                    ctx.stroke();
                }

                const [lx, ly] = toCanvas(obs.position.x, obs.position.y);
                const numLabel = `${obsIdx + 1}`;
                ctx.font = 'bold 8px sans-serif';
                ctx.textAlign = 'center';
                ctx.textBaseline = 'middle';
                ctx.fillStyle = 'rgba(40, 40, 40, 0.8)';
                ctx.beginPath();
                ctx.arc(lx, ly, 7, 0, Math.PI * 2);
                ctx.fill();
                ctx.fillStyle = '#e0e0e0';
                ctx.fillText(numLabel, lx, ly);
                ctx.textBaseline = 'alphabetic';
            }
        }

        // ── Sweep grid ("robot vacuum" coverage) ────────────────────────────────
        if (sweptCells && sweptCells.size > 0) {
            const cs = sweepCellSize || 200;
            const cellPx = Math.max(2, cs * scale);
            ctx.fillStyle = 'rgba(102, 187, 106, 0.35)';
            for (const key of sweptCells) {
                const sep = key.indexOf(',');
                const col = parseInt(key.substring(0, sep), 10);
                const row = parseInt(key.substring(sep + 1), 10);
                const wx = (col + 0.5) * cs;
                const wy = (row + 0.5) * cs;
                const [px, py] = toCanvas(wx, wy);
                ctx.fillRect(px - cellPx / 2, py - cellPx / 2, cellPx, cellPx);
            }
        }

        // ── SceneMap zones ──────────────────────────────────────────────────────
        if (sceneMap?.zones && sceneMap.zones.length > 0) {
            const visibleZones = selectedFloor !== null
                ? sceneMap.zones.filter(z => {
                    // Resolve effective floor label (handles string "1楼", number 1, or floor_name)
                    const raw = (z as any).floor_name ?? (z as any).floor;
                    const zf = typeof raw === 'string' ? raw
                        : typeof raw === 'number' ? floorIdToLabel.get(raw)
                        : undefined;
                    if (zf === selectedFloor) return true;
                    // Cross-floor zones (e.g. stairs) are visible on any connected floor
                    const cf: number[] | undefined = (z as any).connects_floors;
                    if (cf) {
                        return cf.some(fid => floorIdToLabel.get(fid) === selectedFloor);
                    }
                    return false;
                })
                : sceneMap.zones;
            for (const zone of visibleZones) {
                const coverage = zoneCoverage?.[zone.id];
                const coverageStatus = coverage?.status ?? 'unchecked';

                // Pick fill color based on coverage status
                let fillColor: string;
                let strokeColor: string;
                if (coverageStatus === 'completed' || coverageStatus === 'cleared') {
                    fillColor = 'rgba(166, 227, 161, 0.18)';  // green
                    strokeColor = 'rgba(166, 227, 161, 0.7)';
                } else if (coverageStatus === 'executing' || coverageStatus === 'checking') {
                    fillColor = 'rgba(137, 180, 250, 0.18)';  // blue
                    strokeColor = 'rgba(137, 180, 250, 0.7)';
                } else if (coverageStatus === 'failed') {
                    fillColor = 'rgba(243, 139, 168, 0.15)';  // red
                    strokeColor = 'rgba(243, 139, 168, 0.6)';
                } else {
                    fillColor = 'rgba(180, 180, 200, 0.10)';  // gray
                    strokeColor = 'rgba(130, 130, 160, 0.5)';
                }

                // Resolve zone display label: UE data uses `name`, protocol uses `display_name`
                const zoneDisplayName = zone.display_name || (zone as any).name || zone.id;

                // When showing all floors, append floor tag to distinguish overlapping zones
                const showFloorTag = selectedFloor === null && floorLabels.length > 1;
                let zoneFloorTag = '';
                if (showFloorTag) {
                    const rawF = (zone as any).floor_name ?? (zone as any).floor;
                    zoneFloorTag = typeof rawF === 'string' ? rawF
                        : typeof rawF === 'number' ? (floorIdToLabel.get(rawF) || `F${rawF}`)
                        : '';
                }
                const zoneLabel = zoneDisplayName + (zoneFloorTag ? ` [${zoneFloorTag}]` : '');

                if (zone.boundary_2d && zone.boundary_2d.length >= 3) {
                    ctx.fillStyle = fillColor;
                    ctx.strokeStyle = strokeColor;
                    ctx.lineWidth = 1.2;
                    ctx.setLineDash([4, 3]);
                    ctx.beginPath();
                    const [fx, fy] = toCanvas(zone.boundary_2d[0].x, zone.boundary_2d[0].y);
                    ctx.moveTo(fx, fy);
                    for (let i = 1; i < zone.boundary_2d.length; i++) {
                        const [vx, vy] = toCanvas(zone.boundary_2d[i].x, zone.boundary_2d[i].y);
                        ctx.lineTo(vx, vy);
                    }
                    ctx.closePath();
                    ctx.fill();
                    ctx.stroke();
                    ctx.setLineDash([]);

                    const cx2 = zone.boundary_2d.reduce((s, p) => s + p.x, 0) / zone.boundary_2d.length;
                    const cy2 = zone.boundary_2d.reduce((s, p) => s + p.y, 0) / zone.boundary_2d.length;
                    const [lx2, ly2] = toCanvas(cx2, cy2);
                    ctx.font = '9px sans-serif';
                    ctx.fillStyle = strokeColor;
                    ctx.textAlign = 'center';
                    ctx.textBaseline = 'middle';
                    ctx.fillText(zoneLabel, lx2, ly2);
                } else if (zone.center && zone.radius) {
                    const [cx2, cy2] = toCanvas(zone.center.x, zone.center.y);
                    const r = zone.radius * scale;
                    ctx.fillStyle = fillColor;
                    ctx.strokeStyle = strokeColor;
                    ctx.lineWidth = 1.2;
                    ctx.setLineDash([4, 3]);
                    ctx.beginPath();
                    ctx.arc(cx2, cy2, r, 0, Math.PI * 2);
                    ctx.fill();
                    ctx.stroke();
                    ctx.setLineDash([]);
                    ctx.font = '9px sans-serif';
                    ctx.fillStyle = strokeColor;
                    ctx.textAlign = 'center';
                    ctx.textBaseline = 'middle';
                    ctx.fillText(zoneLabel, cx2, cy2);
                }

                // Scan grid cells for this zone
                const cells = scanGrids?.[zone.id];
                if (cells && cells.length > 0) {
                    const cellPixelSize = Math.max(2, Math.min(6, 2 * scale));
                    for (const cell of cells) {
                        const [px, py] = toCanvas(cell.cx, cell.cy);
                        if (cell.scanned) {
                            ctx.fillStyle = 'rgba(166, 227, 161, 0.55)';
                        } else {
                            ctx.fillStyle = 'rgba(137, 180, 250, 0.18)';
                        }
                        ctx.fillRect(px - cellPixelSize / 2, py - cellPixelSize / 2, cellPixelSize, cellPixelSize);
                    }
                }
            }
            ctx.textBaseline = 'alphabetic';
        }

        // Planned path waypoints
        if (plannedPath && plannedPath.length >= 2) {
            ctx.strokeStyle = PATH_COLOR;
            ctx.lineWidth = 2;
            ctx.setLineDash([]);
            ctx.beginPath();
            const [sx, sy] = toCanvas(plannedPath[0].x, plannedPath[0].y);
            ctx.moveTo(sx, sy);
            for (let i = 1; i < plannedPath.length; i++) {
                const [px, py] = toCanvas(plannedPath[i].x, plannedPath[i].y);
                ctx.lineTo(px, py);
            }
            ctx.stroke();

            // Direction arrows along path
            for (let i = 0; i < plannedPath.length - 1; i++) {
                const [ax, ay] = toCanvas(plannedPath[i].x, plannedPath[i].y);
                const [bx, by] = toCanvas(plannedPath[i + 1].x, plannedPath[i + 1].y);
                const mx = (ax + bx) / 2;
                const my = (ay + by) / 2;
                const angle = Math.atan2(by - ay, bx - ax);
                const arrowLen = 5;
                ctx.fillStyle = PATH_COLOR;
                ctx.beginPath();
                ctx.moveTo(mx + Math.cos(angle) * arrowLen, my + Math.sin(angle) * arrowLen);
                ctx.lineTo(mx + Math.cos(angle + 2.5) * arrowLen, my + Math.sin(angle + 2.5) * arrowLen);
                ctx.lineTo(mx + Math.cos(angle - 2.5) * arrowLen, my + Math.sin(angle - 2.5) * arrowLen);
                ctx.closePath();
                ctx.fill();
            }

            // Destination marker at last waypoint
            const last = plannedPath[plannedPath.length - 1];
            const [dx, dy] = toCanvas(last.x, last.y);
            drawDestMarker(ctx, dx, dy, PATH_COLOR);
        }

        // Planning mode: dashed line from entity to mouse/destination
        if (isPlanning && planningNode?.pose) {
            const [ex, ey] = toCanvas(planningNode.pose.x, planningNode.pose.y);
            const target = destination || mousePos;
            if (target) {
                ctx.strokeStyle = DEST_COLOR;
                ctx.lineWidth = 1.5;
                ctx.setLineDash([6, 4]);
                ctx.beginPath();
                ctx.moveTo(ex, ey);
                ctx.lineTo(target.x, target.y);
                ctx.stroke();
                ctx.setLineDash([]);
            }
            if (destination) {
                drawDestMarker(ctx, destination.x, destination.y, DEST_COLOR);
            }
        }

        // Entity trails (rewind replay)
        if (entityTrails && entityTrails.length > 0) {
            for (let ti = 0; ti < entityTrails.length; ti++) {
                const trail = entityTrails[ti];
                if (trail.points.length < 2) continue;
                const color = trail.color || TRAIL_COLORS[ti % TRAIL_COLORS.length];

                ctx.strokeStyle = color;
                ctx.lineWidth = 2;
                ctx.globalAlpha = 0.6;
                ctx.setLineDash([4, 3]);
                ctx.beginPath();
                const [sx, sy] = toCanvas(trail.points[0].x, trail.points[0].y);
                ctx.moveTo(sx, sy);
                for (let i = 1; i < trail.points.length; i++) {
                    const [px, py] = toCanvas(trail.points[i].x, trail.points[i].y);
                    ctx.lineTo(px, py);
                }
                ctx.stroke();
                ctx.setLineDash([]);
                ctx.globalAlpha = 1.0;

                // Time markers along trail
                for (let i = 0; i < trail.points.length; i += Math.max(1, Math.floor(trail.points.length / 5))) {
                    const pt = trail.points[i];
                    const [tx, ty] = toCanvas(pt.x, pt.y);
                    ctx.fillStyle = color;
                    ctx.beginPath();
                    ctx.arc(tx, ty, 2.5, 0, Math.PI * 2);
                    ctx.fill();
                }
            }
        }

        // Patrol points
        if (patrolPoints && patrolPoints.length > 0) {
            for (let i = 0; i < patrolPoints.length; i++) {
                const pt = patrolPoints[i];
                const [px, py] = toCanvas(pt.x, pt.y);

                ctx.beginPath();
                ctx.arc(px, py, PATROL_POINT_RADIUS, 0, Math.PI * 2);
                ctx.fillStyle = 'rgba(171, 71, 188, 0.3)';
                ctx.fill();
                ctx.strokeStyle = PATROL_COLOR;
                ctx.lineWidth = 2;
                ctx.stroke();

                ctx.fillStyle = PATROL_COLOR;
                ctx.font = 'bold 9px sans-serif';
                ctx.textAlign = 'center';
                ctx.textBaseline = 'middle';
                ctx.fillText(`P${i + 1}`, px, py);
                ctx.textBaseline = 'alphabetic';
            }
        }

        // Patrol picking mode hint
        if (patrolPickingMode && !isPlanning) {
            ctx.fillStyle = 'rgba(171, 71, 188, 0.85)';
            ctx.font = '11px sans-serif';
            ctx.textAlign = 'center';
            ctx.fillText(`点击添加巡逻点 (已选 ${patrolPoints?.length ?? 0} 个)`, size.w / 2, size.h - 6);
        }

        // Gantt plan waypoints per lane
        if (ganttWaypoints && ganttWaypoints.length > 0) {
            for (let li = 0; li < ganttWaypoints.length; li++) {
                const lane = ganttWaypoints[li];
                if (!lane.waypoints || lane.waypoints.length === 0) continue;
                const color = GANTT_LANE_COLORS[li % GANTT_LANE_COLORS.length];

                // Draw connecting path line
                ctx.beginPath();
                ctx.strokeStyle = color;
                ctx.lineWidth = 2;
                ctx.setLineDash([6, 3]);
                for (let wi = 0; wi < lane.waypoints.length; wi++) {
                    const [wx, wy] = toCanvas(lane.waypoints[wi].x, lane.waypoints[wi].y);
                    if (wi === 0) ctx.moveTo(wx, wy);
                    else ctx.lineTo(wx, wy);
                }
                ctx.stroke();
                ctx.setLineDash([]);

                // Draw waypoint dots with numbered labels
                for (let wi = 0; wi < lane.waypoints.length; wi++) {
                    const wp = lane.waypoints[wi];
                    const [wx, wy] = toCanvas(wp.x, wp.y);

                    ctx.beginPath();
                    ctx.arc(wx, wy, GANTT_WP_RADIUS, 0, Math.PI * 2);
                    ctx.fillStyle = color;
                    ctx.globalAlpha = 0.3;
                    ctx.fill();
                    ctx.globalAlpha = 1.0;
                    ctx.strokeStyle = color;
                    ctx.lineWidth = 1.5;
                    ctx.stroke();

                    ctx.fillStyle = '#fff';
                    ctx.font = 'bold 8px sans-serif';
                    ctx.textAlign = 'center';
                    ctx.textBaseline = 'middle';
                    ctx.fillText(`${wi + 1}`, wx, wy);
                    ctx.textBaseline = 'alphabetic';
                }

                // Lane label at first waypoint
                const [lx, ly] = toCanvas(lane.waypoints[0].x, lane.waypoints[0].y);
                ctx.fillStyle = color;
                ctx.font = '9px sans-serif';
                ctx.textAlign = 'left';
                ctx.fillText(lane.executorName || lane.executorId, lx + GANTT_WP_RADIUS + 3, ly - 2);
            }
        }

        // Entity dots — only human & machine, skip all object/obstacle entities
        const onlineNodes = nodes.filter(n => {
            if (!n.pose || !n.online) return false;
            const cat = (n as any).category;
            if (cat === 'object') return false;
            const nt = n.nodeType;
            if (nt === 'object' || nt === 'obstacle' || nt === 'building' || nt === 'wall' || nt === 'rock' || nt === 'prop') return false;
            if ((n as any).objectMeta) return false;
            return true;
        });
        for (const node of onlineNodes) {
            const [cx, cy] = toCanvas(node.pose!.x, node.pose!.y);
            const cat = (node as any).category;
            const color = (cat && ENTITY_COLORS[cat]) || ENTITY_COLORS[node.nodeType] || ENTITY_COLORS.object;
            const isSelected = node.nodeId === planningEntityId;
            const isHighlighted = !highlightEntityIds || highlightEntityIds.has(node.nodeId);

            ctx.globalAlpha = isHighlighted ? 1.0 : 0.2;

            ctx.beginPath();
            ctx.arc(cx, cy, isSelected ? DOT_RADIUS + 2 : DOT_RADIUS, 0, Math.PI * 2);
            ctx.fillStyle = color;
            ctx.fill();
            ctx.strokeStyle = isSelected ? '#fff' : 'rgba(255,255,255,0.6)';
            ctx.lineWidth = isSelected ? 2.5 : 1.5;
            ctx.stroke();

            if (isHighlighted && highlightEntityIds) {
                ctx.beginPath();
                ctx.arc(cx, cy, DOT_RADIUS + 4, 0, Math.PI * 2);
                ctx.strokeStyle = '#ffd740';
                ctx.lineWidth = 1.5;
                ctx.stroke();
            }

            if (node.pose!.yaw != null) {
                const rad = (node.pose!.yaw * Math.PI) / 180;
                ctx.beginPath();
                ctx.moveTo(cx, cy);
                ctx.lineTo(cx - Math.cos(rad) * DOT_RADIUS * 2.2, cy - Math.sin(rad) * DOT_RADIUS * 2.2);
                ctx.strokeStyle = color;
                ctx.lineWidth = 2;
                ctx.stroke();
            }

            const label = (node as any).displayName || node.nodeId;
            const shortId = label.length > 16 ? label.substring(0, 14) + '..' : label;
            ctx.fillStyle = 'rgba(255,255,255,0.85)';
            ctx.font = '10px sans-serif';
            ctx.textAlign = 'center';
            ctx.fillText(shortId, cx, cy - (isSelected ? DOT_RADIUS + 4 : DOT_RADIUS) - 3);

            ctx.globalAlpha = 1.0;
        }

        // ── Compass / north indicator ─────────────────────────────────────────
        {
            const wf = sceneMap?.world_frame;
            let northRad = Math.PI / 2;
            const axis = (wf?.north_axis || '+Y').trim();
            if (axis === '-Y') northRad = -Math.PI / 2;
            else if (axis === '+X') northRad = 0;
            else if (axis === '-X') northRad = Math.PI;
            if (wf?.north_yaw_offset) northRad += (wf.north_yaw_offset * Math.PI) / 180;

            const ndx = -Math.cos(northRad);
            const ndy = -Math.sin(northRad);

            const ccx = 26, ccy = 26, cr = 16;
            const tipLen = cr - 3, halfW = 3.5;
            const px = -ndy, py = ndx;

            ctx.save();
            ctx.beginPath();
            ctx.arc(ccx, ccy, cr + 2, 0, Math.PI * 2);
            ctx.fillStyle = 'rgba(20, 22, 30, 0.8)';
            ctx.fill();
            ctx.strokeStyle = 'rgba(255, 255, 255, 0.2)';
            ctx.lineWidth = 1;
            ctx.stroke();

            ctx.beginPath();
            ctx.moveTo(ccx + ndx * tipLen, ccy + ndy * tipLen);
            ctx.lineTo(ccx + px * halfW, ccy + py * halfW);
            ctx.lineTo(ccx, ccy);
            ctx.closePath();
            ctx.fillStyle = '#ef5350';
            ctx.fill();

            ctx.beginPath();
            ctx.moveTo(ccx + ndx * tipLen, ccy + ndy * tipLen);
            ctx.lineTo(ccx - px * halfW, ccy - py * halfW);
            ctx.lineTo(ccx, ccy);
            ctx.closePath();
            ctx.fillStyle = '#c62828';
            ctx.fill();

            ctx.beginPath();
            ctx.moveTo(ccx - ndx * tipLen * 0.6, ccy - ndy * tipLen * 0.6);
            ctx.lineTo(ccx + px * halfW, ccy + py * halfW);
            ctx.lineTo(ccx, ccy);
            ctx.closePath();
            ctx.fillStyle = 'rgba(200, 200, 210, 0.4)';
            ctx.fill();

            ctx.beginPath();
            ctx.moveTo(ccx - ndx * tipLen * 0.6, ccy - ndy * tipLen * 0.6);
            ctx.lineTo(ccx - px * halfW, ccy - py * halfW);
            ctx.lineTo(ccx, ccy);
            ctx.closePath();
            ctx.fillStyle = 'rgba(180, 180, 190, 0.25)';
            ctx.fill();

            ctx.fillStyle = '#fff';
            ctx.font = 'bold 9px sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText('N', ccx + ndx * (cr - 6), ccy + ndy * (cr - 6));
            ctx.restore();
        } // end compass block

        // Sweep coverage counter (top-right)
        if (sweptCells && sweptCells.size > 0) {
            const cs = sweepCellSize || 200;
            const areaM2 = sweptCells.size * (cs / 100) * (cs / 100);
            const label = areaM2 >= 100 ? `${(areaM2 / 10000).toFixed(2)} ha` : `${areaM2.toFixed(0)} m²`;
            ctx.save();
            ctx.font = '9px sans-serif';
            const tw = ctx.measureText(label).width;
            const bx = size.w - tw - 16, by = 6;
            ctx.fillStyle = 'rgba(20, 22, 30, 0.75)';
            ctx.beginPath();
            ctx.roundRect(bx, by, tw + 12, 16, 3);
            ctx.fill();
            ctx.fillStyle = '#66bb6a';
            ctx.textAlign = 'left';
            ctx.textBaseline = 'middle';
            ctx.fillText(label, bx + 6, by + 8);
            ctx.restore();
        }

        // Planning mode hint
        if (isPlanning && !destination) {
            ctx.fillStyle = 'rgba(239, 83, 80, 0.85)';
            ctx.font = '11px sans-serif';
            ctx.textAlign = 'center';
            ctx.fillText('点击选择目标位置', size.w / 2, size.h - 6);
        }
    }, [navMesh, nodes, size, mousePos, destination, planningEntityId, plannedPath, planningNode, isPlanning, entityTrails, patrolPickingMode, patrolPoints, ganttWaypoints, highlightEntityIds, sceneMap, zoneCoverage, scanGrids, sweptCells, sweepCellSize, selectedFloor, floorLabels, floorIdToLabel]);

    const handleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
        const canvas = canvasRef.current;
        if (!canvas) return;

        const rect = canvas.getBoundingClientRect();
        const mx = e.clientX - rect.left;
        const my = e.clientY - rect.top;

        const bounds = computeBounds(navMesh, nodes, sceneMap);
        if (!bounds) return;

        const { scale, offsetX, offsetY } = computeTransform(bounds, size.w, size.h);

        if (patrolPickingMode && onPatrolPointPicked && !isPlanning) {
            const worldX = bounds.maxX - (mx - offsetX) / scale;
            const worldY = bounds.maxY - (my - offsetY) / scale;
            onPatrolPointPicked(worldX, worldY);
            return;
        }

        if (isPlanning && onDestinationPicked) {
            const worldX = bounds.maxX - (mx - offsetX) / scale;
            const worldY = bounds.maxY - (my - offsetY) / scale;
            setDestination({ x: mx, y: my });
            onDestinationPicked(worldX, worldY);
            return;
        }

        if (!onFocusEntity) return;
        const onlineNodes = nodes.filter(n => n.pose && n.online);
        for (const node of onlineNodes) {
            const cx = offsetX + (bounds.maxX - node.pose!.x) * scale;
            const cy = offsetY + (bounds.maxY - node.pose!.y) * scale;
            const dist = Math.sqrt((mx - cx) ** 2 + (my - cy) ** 2);
            if (dist <= DOT_RADIUS * 2) {
                onFocusEntity(node.nodeId);
                return;
            }
        }
    };

    const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
        if (!isPlanning && !patrolPickingMode) return;
        const canvas = canvasRef.current;
        if (!canvas) return;
        const rect = canvas.getBoundingClientRect();
        setMousePos({ x: e.clientX - rect.left, y: e.clientY - rect.top });
    };

    const handleMouseLeave = () => {
        if (isPlanning || patrolPickingMode) setMousePos(null);
    };

    return (
        <div className="minimap-container" ref={containerRef}>
            <canvas
                ref={canvasRef}
                className={`minimap-canvas ${isPlanning ? 'planning' : ''} ${patrolPickingMode ? 'patrol-picking' : ''}`}
                style={{ width: size.w, height: size.h }}
                onClick={handleClick}
                onMouseMove={handleMouseMove}
                onMouseLeave={handleMouseLeave}
            />
            {floorLabels.length > 1 && (
                <div className="minimap-floor-selector">
                    <button
                        className={`minimap-floor-btn${selectedFloor === null ? ' active' : ''}`}
                        onClick={() => setSelectedFloor(null)}
                        title="显示所有楼层"
                    >全</button>
                    {floorLabels.map(label => (
                        <button
                            key={label}
                            className={`minimap-floor-btn${selectedFloor === label ? ' active' : ''}`}
                            onClick={() => setSelectedFloor(selectedFloor === label ? null : label)}
                            title={label}
                        >
                            {label}
                        </button>
                    ))}
                </div>
            )}
        </div>
    );
};

function drawDestMarker(ctx: CanvasRenderingContext2D, x: number, y: number, color: string) {
    const s = 5;
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x - s, y - s);
    ctx.lineTo(x + s, y + s);
    ctx.moveTo(x + s, y - s);
    ctx.lineTo(x - s, y + s);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(x, y, s + 2, 0, Math.PI * 2);
    ctx.stroke();
}
