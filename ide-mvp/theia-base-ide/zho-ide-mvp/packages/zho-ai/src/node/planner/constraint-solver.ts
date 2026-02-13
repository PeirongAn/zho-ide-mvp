/**
 * Constraint Solver - 约束校验
 *
 * 根据 EntityContext 校验计划是否满足物理约束
 */

import { injectable } from '@theia/core/shared/inversify';
import {
    AtomicAction,
    EntityContext,
    ConstraintCheck,
    ConstraintSeverity,
    GeoPoint,
} from '../../common/plan-protocol';

/**
 * 约束求解器配置
 */
export interface ConstraintSolverConfig {
    /** 最低电量安全阈值 */
    minBatterySafety: number;
    /** 速度安全系数 (用于时间估算) */
    speedSafetyFactor: number;
}

const DEFAULT_CONFIG: ConstraintSolverConfig = {
    minBatterySafety: 0.2,     // 20% 电量安全余量
    speedSafetyFactor: 0.8,    // 假设实际速度为最大速度的 80%
};

@injectable()
export class ConstraintSolver {

    protected config: ConstraintSolverConfig = { ...DEFAULT_CONFIG };

    /**
     * 校验一组动作是否满足物理约束
     */
    solve(
        actions: AtomicAction[],
        contexts: EntityContext[]
    ): ConstraintCheck[] {
        const checks: ConstraintCheck[] = [];
        const contextMap = new Map(contexts.map(c => [c.entityId, c]));

        // 1. 电量校验
        checks.push(...this.checkBattery(actions, contextMap));

        // 2. 路径长度校验
        checks.push(...this.checkRange(actions, contextMap));

        // 3. 实体状态校验
        checks.push(...this.checkEntityState(actions, contextMap));

        // 4. 载荷校验
        checks.push(...this.checkPayload(actions, contextMap));

        // 5. 传感器校验
        checks.push(...this.checkSensors(actions, contextMap));

        return checks;
    }

    /**
     * 电量校验
     */
    protected checkBattery(
        actions: AtomicAction[],
        contexts: Map<string, EntityContext>
    ): ConstraintCheck[] {
        const checks: ConstraintCheck[] = [];

        // 获取涉及的实体
        const entities = new Set(actions.map(a => a.targetEntity));

        for (const entityId of entities) {
            const ctx = contexts.get(entityId);
            if (!ctx) {
                checks.push(this.createCheck(
                    `battery_${entityId}`,
                    false,
                    `实体 ${entityId} 无上下文数据`,
                    'WARNING'
                ));
                continue;
            }

            if (ctx.battery < this.config.minBatterySafety) {
                checks.push(this.createCheck(
                    `battery_${entityId}`,
                    false,
                    `${entityId} 电量过低: ${(ctx.battery * 100).toFixed(0)}% < 安全阈值 ${(this.config.minBatterySafety * 100).toFixed(0)}%`,
                    'CRITICAL'
                ));
            } else if (ctx.battery < 0.4) {
                checks.push(this.createCheck(
                    `battery_${entityId}`,
                    true,
                    `${entityId} 电量偏低: ${(ctx.battery * 100).toFixed(0)}%，建议尽快充电`,
                    'WARNING'
                ));
            } else {
                checks.push(this.createCheck(
                    `battery_${entityId}`,
                    true,
                    `${entityId} 电量充足: ${(ctx.battery * 100).toFixed(0)}%`,
                    'INFO'
                ));
            }
        }

        return checks;
    }

    /**
     * 路径长度 / 活动范围校验
     */
    protected checkRange(
        actions: AtomicAction[],
        contexts: Map<string, EntityContext>
    ): ConstraintCheck[] {
        const checks: ConstraintCheck[] = [];

        // 估算每个实体的总移动距离
        const entityDistances = new Map<string, number>();
        const entityLastPos = new Map<string, GeoPoint>();

        for (const action of actions) {
            if (action.type !== 'MOVE') continue;

            const entityId = action.targetEntity;
            const ctx = contexts.get(entityId);
            if (!ctx) continue;

            const lastPos = entityLastPos.get(entityId) || {
                x: ctx.pose.x,
                y: ctx.pose.y,
                z: ctx.pose.z,
            };

            const targetX = action.params.targetX ?? lastPos.x;
            const targetY = action.params.targetY ?? lastPos.y;
            const targetZ = action.params.targetZ ?? lastPos.z;

            const dist = Math.sqrt(
                Math.pow(targetX - lastPos.x, 2) +
                Math.pow(targetY - lastPos.y, 2) +
                Math.pow(targetZ - lastPos.z, 2)
            );

            const totalDist = (entityDistances.get(entityId) || 0) + dist;
            entityDistances.set(entityId, totalDist);
            entityLastPos.set(entityId, { x: targetX, y: targetY, z: targetZ });
        }

        for (const [entityId, distance] of entityDistances) {
            const ctx = contexts.get(entityId);
            if (!ctx) continue;

            const maxRange = ctx.constraints.maxRange;
            if (distance > maxRange) {
                checks.push(this.createCheck(
                    `range_${entityId}`,
                    false,
                    `${entityId} 路径总长 ${distance.toFixed(0)}m 超出剩余活动范围 ${maxRange.toFixed(0)}m`,
                    'CRITICAL'
                ));
            } else if (distance > maxRange * 0.8) {
                checks.push(this.createCheck(
                    `range_${entityId}`,
                    true,
                    `${entityId} 路径总长 ${distance.toFixed(0)}m 接近活动范围上限 ${maxRange.toFixed(0)}m`,
                    'WARNING'
                ));
            } else {
                checks.push(this.createCheck(
                    `range_${entityId}`,
                    true,
                    `${entityId} 路径总长 ${distance.toFixed(0)}m 在安全范围内 (max: ${maxRange.toFixed(0)}m)`,
                    'INFO'
                ));
            }
        }

        return checks;
    }

    /**
     * 实体状态校验
     */
    protected checkEntityState(
        actions: AtomicAction[],
        contexts: Map<string, EntityContext>
    ): ConstraintCheck[] {
        const checks: ConstraintCheck[] = [];
        const entities = new Set(actions.map(a => a.targetEntity));

        for (const entityId of entities) {
            const ctx = contexts.get(entityId);
            if (!ctx) {
                checks.push(this.createCheck(
                    `state_${entityId}`,
                    false,
                    `实体 ${entityId} 不在线或无数据`,
                    'CRITICAL'
                ));
                continue;
            }

            if (ctx.state === 'ERROR') {
                checks.push(this.createCheck(
                    `state_${entityId}`,
                    false,
                    `${entityId} 当前处于错误状态，无法执行任务`,
                    'CRITICAL'
                ));
            } else if (ctx.state === 'WORKING') {
                checks.push(this.createCheck(
                    `state_${entityId}`,
                    true,
                    `${entityId} 当前正在执行其他任务，新任务将排队`,
                    'WARNING'
                ));
            } else {
                checks.push(this.createCheck(
                    `state_${entityId}`,
                    true,
                    `${entityId} 状态正常: ${ctx.state}`,
                    'INFO'
                ));
            }
        }

        return checks;
    }

    /**
     * 载荷校验
     */
    protected checkPayload(
        actions: AtomicAction[],
        contexts: Map<string, EntityContext>
    ): ConstraintCheck[] {
        const checks: ConstraintCheck[] = [];

        for (const action of actions) {
            if (action.type !== 'PICK') continue;

            const ctx = contexts.get(action.targetEntity);
            if (!ctx) continue;

            const weight = action.params.weight || 0;
            if (weight > ctx.constraints.maxPayload) {
                checks.push(this.createCheck(
                    `payload_${action.targetEntity}_step${action.seq}`,
                    false,
                    `步骤 ${action.seq}: ${action.targetEntity} 载荷 ${weight}kg 超过最大负载 ${ctx.constraints.maxPayload}kg`,
                    'CRITICAL'
                ));
            }
        }

        return checks;
    }

    /**
     * 传感器校验
     */
    protected checkSensors(
        actions: AtomicAction[],
        contexts: Map<string, EntityContext>
    ): ConstraintCheck[] {
        const checks: ConstraintCheck[] = [];

        for (const action of actions) {
            if (action.type !== 'SCAN') continue;

            const ctx = contexts.get(action.targetEntity);
            if (!ctx) continue;

            // 检查扫描所需的传感器是否正常
            const requiredSensors = action.params.sensors as string[] || ['lidar', 'camera'];
            for (const sensor of requiredSensors) {
                const status = ctx.sensorStatus[sensor];
                if (status === 'FAIL') {
                    checks.push(this.createCheck(
                        `sensor_${action.targetEntity}_${sensor}`,
                        false,
                        `${action.targetEntity} 传感器 ${sensor} 故障，无法执行扫描`,
                        'CRITICAL'
                    ));
                } else if (status === 'WARN') {
                    checks.push(this.createCheck(
                        `sensor_${action.targetEntity}_${sensor}`,
                        true,
                        `${action.targetEntity} 传感器 ${sensor} 存在告警`,
                        'WARNING'
                    ));
                }
            }
        }

        return checks;
    }

    /**
     * 创建约束检查结果
     */
    protected createCheck(
        name: string,
        passed: boolean,
        message: string,
        severity: ConstraintSeverity
    ): ConstraintCheck {
        return { name, passed, message, severity };
    }

    /**
     * 更新配置
     */
    setConfig(config: Partial<ConstraintSolverConfig>): void {
        this.config = { ...this.config, ...config };
    }
}
