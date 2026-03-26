/**
 * CapabilitySerializer — 将运行时实体能力、场景信息序列化为 LLM 可理解的 JSON
 *
 * 从 ContextIndexer 收集当前所有在线实体的 snapshot，
 * 结合 NavMesh 缓存和实体注册元数据，输出 PlanningContext。
 * 人和机器的能力均从 metadata 动态读取，新增能力无需改代码。
 */

import { injectable, inject, optional } from '@theia/core/shared/inversify';
import { ContextIndexer } from '../context/context-indexer';
import type { EntitySnapshot } from '../context/entity-snapshot';
import type { FeedbackStore } from './feedback-store';
import type { CapabilityAdjuster } from './capability-adjuster';
import type { BayesianCompetence } from './bayesian-competence';
import { UtilityCalculator, type CostFactors } from './utility-calculator';

export interface ScenePoint {
    id: string;
    name: string;
    position: { x: number; y: number; z: number };
    description?: string;
}

export interface SceneObstacle {
    id: string;
    type: string;
    position: { x: number; y: number; z: number };
    traversable: boolean;
    extent?: { x: number; y: number; z: number };
}

export interface ZoneSummary {
    id: string;
    display_name: string;
    type: string;
    floor: number;
    shape: string;
    center: { x: number; y: number; z?: number };
    radius?: number;
    navigable: boolean;
    tags?: string[];
}

export interface TopologyEdge {
    from: string;
    to: string;
    type?: string;
    connects_floors?: boolean;
}

export interface SceneInfo {
    bounds: { minX: number; minY: number; maxX: number; maxY: number };
    patrolPoints: ScenePoint[];
    obstacles: SceneObstacle[];
    hasNavMesh: boolean;
    navMeshSummary?: string;
    zones?: ZoneSummary[];
    topology?: TopologyEdge[];
    floors?: { floor: number; name: string; z_range?: [number, number] }[];
    sceneName?: string;
}

export interface BayesianInfo {
    alpha: number;
    beta: number;
    expectation: number;
    variance: number;
    confidence: number;
    sampleCount: number;
    interventionRate: number;
    riskLevel: string;
    suggestHumanGate: boolean;
}

export interface UtilityInfo {
    utility: number;
    components: {
        successTerm: number;
        costTerm: number;
        riskTerm: number;
        interventionTerm: number;
    };
    recommendation: string;
    explanation: string;
}

export interface MachineCapabilityInfo {
    id: string;
    type: string;
    name: string;
    params: Record<string, string>;
    reliability?: number;
    recentHistory?: string;
    bayesian?: BayesianInfo;
    utility?: UtilityInfo;
}

export interface MachineExecutorInfo {
    entityId: string;
    displayName: string;
    machineType: string;
    currentPosition: { x: number; y: number; z: number };
    battery: number;
    state: string;
    capabilities: MachineCapabilityInfo[];
    constraints: { maxSpeed: number; maxPayload: number; maxRange: number; maxClimb: number };
}

export interface HumanExecutorInfo {
    entityId: string;
    displayName: string;
    role: string;
    skillLevel: string;
    cognitiveLoad: number;
    abilities: string[];
}

export interface PlanningContext {
    scene: SceneInfo;
    executors: {
        machines: MachineExecutorInfo[];
        humans: HumanExecutorInfo[];
    };
    taskObjective: string;
}

export interface ContextCheckResult {
    ready: boolean;
    context: PlanningContext;
    warnings: string[];
    errors: string[];
}

const MACHINE_TYPES = new Set([
    // 标准归一化值（经 ProtoEntityAdaptor 处理后）
    'machine', 'robot', 'uav', 'ugv', 'vehicle', 'mech',
    // UE5 Protobuf 枚举字符串（归一化前的原始值，兼容旧快照）
    'MT_ROBOT', 'MT_UAV', 'MT_VEHICLE', 'MT_MECH', 'ENTITY_MACHINE',
    // UE5 特定 Actor 类型
    'robot_dog', 'dog', 'warhound', 'drone',
]);
const HUMAN_TYPES = new Set([
    // 标准归一化值
    'human', 'character', 'player', 'npc', 'operator', 'commander', 'observer',
    // UE5 Protobuf 枚举字符串
    'ENTITY_HUMAN',
]);
const STATIC_TYPES = new Set(['object', 'obstacle', 'building', 'wall', 'rock', 'prop', 'sensor', 'supply_point']);

@injectable()
export class CapabilitySerializer {

    @inject(ContextIndexer) @optional()
    protected contextIndexer?: ContextIndexer;

    protected navMeshCache?: any;
    protected sceneMapCache?: any;
    protected patrolPoints: ScenePoint[] = [];
    protected humanMetadata: Map<string, { role: string; skillLevel: string; cognitiveLoad: number; abilities: string[] }> = new Map();
    protected machineCapabilities: Map<string, { id: string; type: string; name: string; params: Record<string, string> }[]> = new Map();
    protected feedbackStore?: FeedbackStore;
    protected capabilityAdjuster?: CapabilityAdjuster;
    protected utilityCalculator = new UtilityCalculator();

    setFeedbackStore(store: FeedbackStore): void {
        this.feedbackStore = store;
    }

    setCapabilityAdjuster(adjuster: CapabilityAdjuster): void {
        this.capabilityAdjuster = adjuster;
    }

    setNavMeshData(navMesh: any): void {
        this.navMeshCache = navMesh;
    }

    setSceneMapData(sceneMap: any): void {
        this.sceneMapCache = sceneMap;
    }

    setPatrolPoints(points: ScenePoint[]): void {
        this.patrolPoints = points;
    }

    registerHumanMeta(entityId: string, meta: { role: string; skillLevel: string; cognitiveLoad: number; abilities: string[] }): void {
        this.humanMetadata.set(entityId, meta);
    }

    registerMachineCapabilities(entityId: string, caps: { id: string; type: string; name: string; params: Record<string, string> }[]): void {
        this.machineCapabilities.set(entityId, caps);
    }

    serialize(taskObjective: string): PlanningContext {
        const allSnapshots = this.contextIndexer?.getAllContexts() ?? [];

        const machines = this.extractMachines(allSnapshots);
        const humans = this.extractHumans(allSnapshots);
        const scene = this.extractScene(allSnapshots);

        return {
            scene,
            executors: { machines, humans },
            taskObjective,
        };
    }

    /**
     * 序列化用于 LLM 的精简版上下文，限制障碍物数量避免超出 token 限制。
     * 保留距离执行者最近的 maxObstacles 个障碍物，其余用摘要替代。
     */
    serializeForLLM(taskObjective: string, maxObstacles: number = 10): PlanningContext {
        const ctx = this.serialize(taskObjective);

        if (ctx.scene.obstacles.length > maxObstacles) {
            const executorPositions = ctx.executors.machines.map(m => m.currentPosition);
            if (executorPositions.length === 0) {
                executorPositions.push({ x: 0, y: 0, z: 0 });
            }

            const centroid = {
                x: executorPositions.reduce((s, p) => s + p.x, 0) / executorPositions.length,
                y: executorPositions.reduce((s, p) => s + p.y, 0) / executorPositions.length,
            };

            const sorted = [...ctx.scene.obstacles].sort((a, b) => {
                const da = (a.position.x - centroid.x) ** 2 + (a.position.y - centroid.y) ** 2;
                const db = (b.position.x - centroid.x) ** 2 + (b.position.y - centroid.y) ** 2;
                return da - db;
            });

            const totalCount = sorted.length;
            const kept = sorted.slice(0, maxObstacles);
            ctx.scene.obstacles = kept;

            const existing = ctx.scene.navMeshSummary || '';
            ctx.scene.navMeshSummary = `${existing}（障碍物已精简: 总计 ${totalCount} 个, 保留距执行者最近的 ${maxObstacles} 个）`;
        }

        for (const obs of ctx.scene.obstacles) {
            obs.position.x = Math.round(obs.position.x);
            obs.position.y = Math.round(obs.position.y);
            obs.position.z = Math.round(obs.position.z);
            if (obs.extent) {
                obs.extent.x = Math.round(obs.extent.x);
                obs.extent.y = Math.round(obs.extent.y);
                obs.extent.z = Math.round(obs.extent.z);
            }
        }

        return ctx;
    }

    checkContext(taskObjective: string, zenohConnected: boolean): ContextCheckResult {
        const context = this.serialize(taskObjective);
        const warnings: string[] = [];
        const errors: string[] = [];
        const lower = taskObjective.toLowerCase();

        if (!zenohConnected) {
            errors.push('Zenoh 未连接，实体数据不可用');
        }

        const hasMachineKeywords = ['巡逻', '机器', '狗', 'robot', 'patrol', 'uav', 'ugv', 'vehicle'].some(k => lower.includes(k));
        if (context.executors.machines.length === 0 && hasMachineKeywords) {
            errors.push('无在线机器实体（Zenoh 未连接或无设备上报）');
        }

        const hasPatrolKeywords = ['巡逻', 'patrol', '路径', '路线', 'waypoint'].some(k => lower.includes(k));
        if (context.scene.patrolPoints.length === 0 && hasPatrolKeywords) {
            warnings.push('未配置巡逻点，LLM 将自行推断');
        }

        if (context.scene.obstacles.length === 0 && !context.scene.hasNavMesh) {
            warnings.push('无障碍物数据且无 NavMesh');
        }

        const hasNavKeywords = ['导航', '移动', 'navigate', 'move', 'go to', '前往', '到达'].some(k => lower.includes(k));
        const hasZones = (context.scene.zones?.length ?? 0) > 0;
        if (!hasZones && (hasNavKeywords || hasPatrolKeywords)) {
            warnings.push('无场景区域数据（scene_map 未加载），导航将缺少坐标信息');
        }
        if (hasZones && !context.scene.topology?.length) {
            warnings.push('有区域数据但无拓扑关系，跨区域导航可能受限');
        }

        const { humans } = context.executors;
        if (humans.length === 1 && humans[0].entityId === 'operator_1') {
            warnings.push('使用默认操作员配置');
        }

        const ready = errors.length === 0;
        return { ready, context, warnings, errors };
    }

    protected isMachineEntity(snapshot: EntitySnapshot): boolean {
        if (MACHINE_TYPES.has(snapshot.entityType)) return true;
        return this.matchesMachineKeywords(snapshot.entityId)
            || this.matchesMachineKeywords(snapshot.displayName || '');
    }

    protected isHumanEntity(snapshot: EntitySnapshot): boolean {
        if (HUMAN_TYPES.has(snapshot.entityType)) return true;
        return this.matchesHumanKeywords(snapshot.entityId)
            || this.matchesHumanKeywords(snapshot.displayName || '');
    }

    private matchesMachineKeywords(name: string): boolean {
        if (!name) return false;
        // 中文
        if (name.includes('机器狗') || name.includes('机器人') || name.includes('无人机') ||
            name.includes('无人车') || name.includes('车辆') || name.includes('机甲') ||
            name.includes('战犬') || name.includes('飞行器')) return true;
        // 英文
        const lower = name.toLowerCase();
        return lower.includes('dog') || lower.includes('warhound') || lower.includes('drone') ||
               lower.includes('uav') || lower.includes('robot') || lower.includes('vehicle') ||
               lower.includes('mech') || lower.includes('ugv');
    }

    private matchesHumanKeywords(name: string): boolean {
        if (!name) return false;
        // 中文（注意"人"要精确匹配避免误判"机器人"）
        if ((name === '人' || name.startsWith('人-') || name.endsWith('-人')) ||
            name.includes('操作员') || name.includes('指挥') ||
            name.includes('观察') || name.includes('士兵') || name.includes('玩家')) return true;
        // 英文
        const lower = name.toLowerCase();
        return lower.includes('mannequin') || lower.includes('hero') || lower.includes('shooter') ||
               lower.includes('character') || lower.includes('human') || lower.includes('player') ||
               lower.includes('npc');
    }

    protected extractMachines(snapshots: EntitySnapshot[]): MachineExecutorInfo[] {
        return snapshots
            .filter(s => this.isMachineEntity(s) && s.state !== 'DEAD' && s.state !== 'DESTROYED')
            .map(s => {
                const registeredCaps = this.machineCapabilities.get(s.entityId) ?? [];

                let rawCaps: { id: string; type: string; name: string; params: Record<string, string> }[];

                if (registeredCaps.length > 0) {
                    rawCaps = registeredCaps;
                } else if (s.structuredCapabilities && s.structuredCapabilities.length > 0) {
                    rawCaps = s.structuredCapabilities
                        .filter(c => c.enabled !== false)
                        .map(c => ({ id: c.id, type: c.type, name: c.name, params: c.params }));
                } else {
                    rawCaps = s.capabilities.map(c => ({ id: c, type: 'generic', name: c, params: {} }));
                }

                const capabilities: MachineCapabilityInfo[] = rawCaps.map(cap => {
                    const enriched: MachineCapabilityInfo = { ...cap };
                    this.enrichCapabilityWithFeedback(enriched, s.entityId, s);
                    return enriched;
                });

                return {
                    entityId: s.entityId,
                    displayName: s.displayName || s.entityId,
                    machineType: s.entityType,
                    currentPosition: { x: s.pose.x, y: s.pose.y, z: s.pose.z },
                    battery: s.battery,
                    state: s.state,
                    capabilities,
                    constraints: { ...s.constraints },
                };
            });
    }

    private enrichCapabilityWithFeedback(cap: MachineCapabilityInfo, entityId: string, snapshot: EntitySnapshot): void {
        const structCap = snapshot.structuredCapabilities?.find(sc => sc.id === cap.id);
        if (structCap?.reliability !== undefined) {
            cap.reliability = structCap.reliability;
        }

        if (this.feedbackStore && this.capabilityAdjuster) {
            const feedbacks = this.feedbackStore.getRecent(entityId, cap.id, 10);
            if (feedbacks.length > 0) {
                const bayesianEst = this.capabilityAdjuster.getBayesianEstimate(entityId, cap.id, feedbacks);
                cap.reliability = bayesianEst.expectation;
                cap.recentHistory = this.capabilityAdjuster.generateHistorySummary(feedbacks);

                const bayesianComp: BayesianCompetence | undefined =
                    (this.capabilityAdjuster as any).getBayesianCompetence?.();
                const interventionRate = bayesianComp?.getInterventionRate(entityId, cap.id) ?? 0;
                const profile = bayesianComp?.getProfile(entityId, cap.id);

                cap.bayesian = {
                    alpha: bayesianEst.alpha,
                    beta: bayesianEst.beta,
                    expectation: bayesianEst.expectation,
                    variance: bayesianEst.variance,
                    confidence: bayesianEst.confidence,
                    sampleCount: bayesianEst.sampleCount,
                    interventionRate,
                    riskLevel: profile?.riskLevel ?? 'medium',
                    suggestHumanGate: profile?.suggestHumanGate ?? false,
                };

                const cost = this.estimateCost(entityId, snapshot);
                const utilScore = this.utilityCalculator.computeUtility(
                    entityId, cap.id, bayesianEst, cost, interventionRate,
                );
                cap.utility = {
                    utility: utilScore.utility,
                    components: utilScore.components,
                    recommendation: utilScore.recommendation,
                    explanation: utilScore.explanation,
                };
            }
        }

        if (cap.reliability === undefined) {
            cap.reliability = 1.0;
        }
    }

    private estimateCost(entityId: string, snapshot: EntitySnapshot): CostFactors {
        const battery = snapshot.battery ?? 100;
        const energyCost = 1 - battery / 100;
        const speedRatio = (snapshot.constraints?.maxSpeed ?? 5) / 10;
        const timeCost = 1 - Math.min(1, speedRatio);
        return {
            timeCostNormalized: timeCost,
            energyCostNormalized: energyCost,
            cognitiveLoadNormalized: 0.1,
        };
    }

    protected extractHumans(snapshots: EntitySnapshot[]): HumanExecutorInfo[] {
        const humansFromSnapshots = snapshots
            .filter(s => this.isHumanEntity(s));

        const humanInfos: HumanExecutorInfo[] = humansFromSnapshots.map(s => {
            const meta = this.humanMetadata.get(s.entityId);
            return {
                entityId: s.entityId,
                displayName: s.displayName || s.entityId,
                role: meta?.role || 'ROLE_OPERATOR',
                skillLevel: meta?.skillLevel || 'SKILL_INTERMEDIATE',
                cognitiveLoad: meta?.cognitiveLoad ?? 0.5,
                abilities: meta?.abilities || ['approve_plan', 'plan_path', 'edit_plan', 'remote_control'],
            };
        });

        if (humanInfos.length === 0) {
            const defaultHuman: HumanExecutorInfo = {
                entityId: 'operator_1',
                displayName: '操作员-1',
                role: 'ROLE_COMMANDER',
                skillLevel: 'SKILL_EXPERT',
                cognitiveLoad: 0.3,
                abilities: ['approve_plan', 'plan_path', 'edit_plan', 'remote_control', 'mark_danger_zone'],
            };
            humanInfos.push(defaultHuman);
        }

        for (const [entityId, meta] of this.humanMetadata.entries()) {
            if (!humanInfos.find(h => h.entityId === entityId)) {
                humanInfos.push({
                    entityId,
                    displayName: entityId,
                    role: meta.role,
                    skillLevel: meta.skillLevel,
                    cognitiveLoad: meta.cognitiveLoad,
                    abilities: meta.abilities,
                });
            }
        }

        return humanInfos;
    }

    protected extractScene(snapshots: EntitySnapshot[]): SceneInfo {
        const obstacles: SceneObstacle[] = snapshots
            .filter(s => STATIC_TYPES.has(s.entityType))
            .map(s => ({
                id: s.entityId,
                type: s.entityType,
                position: { x: s.pose.x, y: s.pose.y, z: s.pose.z },
                traversable: false,
            }));

        if (this.navMeshCache?.obstacles) {
            for (const obs of this.navMeshCache.obstacles) {
                if (!obstacles.find(o => o.id === obs.id)) {
                    obstacles.push({
                        id: obs.id || obs.name,
                        type: obs.type || 'obstacle',
                        position: obs.position ? { x: obs.position.x, y: obs.position.y, z: obs.position.z || 0 } : { x: 0, y: 0, z: 0 },
                        traversable: obs.traversable ?? false,
                        extent: obs.extent ? { x: obs.extent.x, y: obs.extent.y, z: obs.extent.z || 0 } : undefined,
                    });
                }
            }
        }

        const bounds = this.navMeshCache?.bounds ?? { minX: -5000, minY: -5000, maxX: 5000, maxY: 5000 };

        const hasNavMesh = !!(this.navMeshCache &&
            (this.navMeshCache.vertices?.length > 0 || this.navMeshCache.triangles?.length > 0));

        let navMeshSummary: string | undefined;
        if (hasNavMesh) {
            const vCount = this.navMeshCache.vertices?.length ?? 0;
            const tCount = this.navMeshCache.triangles?.length ?? 0;
            navMeshSummary = `NavMesh 可用: ${vCount} 顶点, ${tCount} 三角面, 定义了可通行区域`;
        }

        const sceneInfo: SceneInfo = {
            bounds: { minX: bounds.min_x ?? bounds.minX ?? -5000, minY: bounds.min_y ?? bounds.minY ?? -5000, maxX: bounds.max_x ?? bounds.maxX ?? 5000, maxY: bounds.max_y ?? bounds.maxY ?? 5000 },
            patrolPoints: this.patrolPoints,
            obstacles,
            hasNavMesh,
            navMeshSummary,
        };

        if (this.sceneMapCache) {
            sceneInfo.sceneName = this.sceneMapCache.scene_name;

            const sssgZones = this.sceneMapCache.zones;
            if (Array.isArray(sssgZones) && sssgZones.length > 0) {
                sceneInfo.zones = sssgZones.map((z: any) => {
                    const center = z.center ?? {};
                    const zRange = z.z_range;
                    const zVal = center.z ?? (Array.isArray(zRange) && zRange.length === 2
                        ? (zRange[0] + zRange[1]) / 2
                        : undefined);
                    return {
                        id: z.id ?? '',
                        display_name: z.display_name ?? z.id ?? '',
                        type: z.type ?? 'unknown',
                        floor: z.floor ?? 0,
                        shape: z.shape ?? 'unknown',
                        center: { x: center.x ?? 0, y: center.y ?? 0, ...(zVal !== undefined ? { z: zVal } : {}) },
                        radius: z.radius,
                        navigable: z.navigable ?? true,
                        tags: z.tags,
                    } as ZoneSummary;
                });
            }

            const topology = this.sceneMapCache.topology;
            if (Array.isArray(topology) && topology.length > 0) {
                sceneInfo.topology = topology.map((e: any) => ({
                    from: e.from,
                    to: e.to,
                    type: e.type,
                    connects_floors: e.connects_floors,
                } as TopologyEdge));
            }

            const floors = this.sceneMapCache.floors;
            if (Array.isArray(floors) && floors.length > 0) {
                sceneInfo.floors = floors.map((f: any) => ({
                    floor: f.floor ?? 0,
                    name: f.name ?? `Floor ${f.floor}`,
                    z_range: f.z_range,
                }));
            }
        }

        return sceneInfo;
    }
}
