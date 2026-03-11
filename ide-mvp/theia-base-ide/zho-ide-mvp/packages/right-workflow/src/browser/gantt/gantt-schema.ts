/**
 * GanttPlan Schema — 人机任务分配甘特图数据模型
 *
 * 与 proto 的映射关系：
 *   GanttTask.action       ↔ AtomicAction.type
 *   GanttTask.executorType ↔ SubTaskAssignment.assignee (SA_HUMAN / SA_MACHINE)
 *   GanttTask.params       ↔ AtomicAction.params
 *   GanttTask.preconditions/postconditions ↔ AtomicAction.preconditions/postconditions
 *   GanttPlan              ↔ ProposedPlan + AllocationDecision
 */

export type TriggerType = 'immediate' | 'event' | 'dependency' | 'compound';

export interface TriggerCondition {
    type: TriggerType;
    event?: string;
    entityId?: string;
    dependencies?: string[];
    operator?: 'and' | 'or';
    expression?: string;
}

export type GanttTaskStatus = 'pending' | 'triggered' | 'running' | 'completed' | 'failed' | 'skipped';

export type ExecutorType = 'human' | 'machine';

export interface GanttTask {
    id: string;
    name: string;
    executorType: ExecutorType;
    executorId: string;
    executorName: string;
    action: string;
    params: Record<string, any>;
    trigger: TriggerCondition;
    canModifyPlan: boolean;
    estimatedStartSec: number;
    estimatedDurationSec: number;
    preconditions: string[];
    postconditions: string[];
    status: GanttTaskStatus;
    progress: number;
    actualStartTime?: number;
    actualEndTime?: number;
}

export interface GanttLane {
    executorId: string;
    executorType: ExecutorType;
    executorName: string;
    entityCategory: string;
    tasks: GanttTask[];
}

export type GanttPlanStatus = 'draft' | 'approved' | 'executing' | 'completed' | 'failed';

export interface GanttPlan {
    id: string;
    version: number;
    name: string;
    description: string;
    lanes: GanttLane[];
    createdAt: number;
    updatedAt: number;
    missionGoalId?: string;
    sourceWorkflowId?: string;
    status: GanttPlanStatus;
}

export const EXECUTOR_TYPE_META: Record<ExecutorType, { label: string; icon: string; color: string }> = {
    human:   { label: '人',  icon: 'codicon-person',   color: '#ff9800' },
    machine: { label: '机',  icon: 'codicon-robot',    color: '#2196f3' },
};

export const TASK_STATUS_META: Record<GanttTaskStatus, { label: string; color: string }> = {
    pending:   { label: '待触发', color: '#9e9e9e' },
    triggered: { label: '已触发', color: '#ff9800' },
    running:   { label: '执行中', color: '#2196f3' },
    completed: { label: '已完成', color: '#4caf50' },
    failed:    { label: '失败',   color: '#f44336' },
    skipped:   { label: '已跳过', color: '#607d8b' },
};

export const TRIGGER_TYPE_META: Record<TriggerType, { label: string; icon: string }> = {
    immediate:  { label: '立即',     icon: 'codicon-zap' },
    event:      { label: '事件触发', icon: 'codicon-bell' },
    dependency: { label: '依赖完成', icon: 'codicon-link' },
    compound:   { label: '复合条件', icon: 'codicon-filter' },
};

let _ganttSeq = 0;

export function genGanttTaskId(): string {
    return `gt_${Date.now()}_${++_ganttSeq}`;
}

export function genGanttPlanId(): string {
    return `gp_${Date.now()}_${++_ganttSeq}`;
}

export function createMockGanttPlan(): GanttPlan {
    const t1 = genGanttTaskId();
    const t2 = genGanttTaskId();
    const t3 = genGanttTaskId();
    const t4 = genGanttTaskId();
    const t5 = genGanttTaskId();
    const t6 = genGanttTaskId();
    const t7 = genGanttTaskId();

    return {
        id: genGanttPlanId(),
        version: 1,
        name: '双狗巡逻方案',
        description: 'Dog1 去 A 点, Dog2 去 B 点, 人规划路径后执行巡逻',
        status: 'draft',
        createdAt: Date.now(),
        updatedAt: Date.now(),
        lanes: [
            {
                executorId: 'dog1',
                executorType: 'machine',
                executorName: 'Dog-1',
                entityCategory: 'ENTITY_MACHINE',
                tasks: [
                    {
                        id: t1, name: '移动到 A 点', executorType: 'machine', executorId: 'dog1',
                        executorName: 'Dog-1', action: 'MOVE', params: { target: 'A' },
                        trigger: { type: 'immediate' }, canModifyPlan: false,
                        estimatedStartSec: 0, estimatedDurationSec: 15,
                        preconditions: [], postconditions: ['dog1.position == A'],
                        status: 'pending', progress: 0,
                    },
                    {
                        id: t4, name: '沿路径巡逻', executorType: 'machine', executorId: 'dog1',
                        executorName: 'Dog-1', action: 'PATROL', params: { path: '待规划' },
                        trigger: { type: 'dependency', dependencies: [t3] }, canModifyPlan: false,
                        estimatedStartSec: 35, estimatedDurationSec: 30,
                        preconditions: ['path_ready(dog1)'], postconditions: ['patrol_complete(dog1)'],
                        status: 'pending', progress: 0,
                    },
                ],
            },
            {
                executorId: 'dog2',
                executorType: 'machine',
                executorName: 'Dog-2',
                entityCategory: 'ENTITY_MACHINE',
                tasks: [
                    {
                        id: t2, name: '移动到 B 点', executorType: 'machine', executorId: 'dog2',
                        executorName: 'Dog-2', action: 'MOVE', params: { target: 'B' },
                        trigger: { type: 'immediate' }, canModifyPlan: false,
                        estimatedStartSec: 0, estimatedDurationSec: 20,
                        preconditions: [], postconditions: ['dog2.position == B'],
                        status: 'pending', progress: 0,
                    },
                    {
                        id: t6, name: '沿路径巡逻', executorType: 'machine', executorId: 'dog2',
                        executorName: 'Dog-2', action: 'PATROL', params: { path: '待规划' },
                        trigger: { type: 'dependency', dependencies: [t5] }, canModifyPlan: false,
                        estimatedStartSec: 45, estimatedDurationSec: 30,
                        preconditions: ['path_ready(dog2)'], postconditions: ['patrol_complete(dog2)'],
                        status: 'pending', progress: 0,
                    },
                ],
            },
            {
                executorId: 'operator_1',
                executorType: 'human',
                executorName: '操作员-1',
                entityCategory: 'ENTITY_HUMAN',
                tasks: [
                    {
                        id: t3, name: '审批 & 规划 Dog1 路径', executorType: 'human', executorId: 'operator_1',
                        executorName: '操作员-1', action: 'plan_path', params: { targetEntity: 'dog1' },
                        trigger: { type: 'event', event: 'waypoint_reached', entityId: 'dog1' },
                        canModifyPlan: true,
                        estimatedStartSec: 15, estimatedDurationSec: 20,
                        preconditions: ['dog1.position == A'], postconditions: ['path_ready(dog1)'],
                        status: 'pending', progress: 0,
                    },
                    {
                        id: t5, name: '审批 & 规划 Dog2 路径', executorType: 'human', executorId: 'operator_1',
                        executorName: '操作员-1', action: 'plan_path', params: { targetEntity: 'dog2' },
                        trigger: { type: 'event', event: 'waypoint_reached', entityId: 'dog2' },
                        canModifyPlan: true,
                        estimatedStartSec: 20, estimatedDurationSec: 25,
                        preconditions: ['dog2.position == B'], postconditions: ['path_ready(dog2)'],
                        status: 'pending', progress: 0,
                    },
                    {
                        id: t7, name: '审批方案', executorType: 'human', executorId: 'operator_1',
                        executorName: '操作员-1', action: 'approve_plan', params: {},
                        trigger: { type: 'immediate' }, canModifyPlan: true,
                        estimatedStartSec: 0, estimatedDurationSec: 5,
                        preconditions: [], postconditions: ['plan_approved'],
                        status: 'pending', progress: 0,
                    },
                ],
            },
        ],
    };
}
