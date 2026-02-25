/**
 * Task Decomposer - LLM 驱动的任务分解
 *
 * 将 MissionGoal 分解为 AtomicAction 序列
 */

import { injectable, inject, optional } from '@theia/core/shared/inversify';
import { AIService } from '../../common/protocol';
import {
    MissionGoal,
    AtomicAction,
    EntityContext,
} from '../../common/plan-protocol';

/**
 * 预定义的动作模板库
 */
const ACTION_TEMPLATES: Record<string, AtomicAction[]> = {
    'uav.patrol': [
        { seq: 0, type: 'TAKEOFF', targetEntity: '', params: { altitude: 50 }, expectedDuration: 5000 },
        { seq: 1, type: 'MOVE', targetEntity: '', params: { waypoint: 1 }, expectedDuration: 10000 },
        { seq: 2, type: 'SCAN', targetEntity: '', params: { mode: '360' }, expectedDuration: 5000 },
        { seq: 3, type: 'MOVE', targetEntity: '', params: { waypoint: 2 }, expectedDuration: 10000 },
        { seq: 4, type: 'SCAN', targetEntity: '', params: { mode: '360' }, expectedDuration: 5000 },
        { seq: 5, type: 'MOVE', targetEntity: '', params: { waypoint: 3 }, expectedDuration: 10000 },
        { seq: 6, type: 'SCAN', targetEntity: '', params: { mode: '360' }, expectedDuration: 5000 },
        { seq: 7, type: 'MOVE', targetEntity: '', params: { home: true }, expectedDuration: 10000 },
        { seq: 8, type: 'LAND', targetEntity: '', params: {}, expectedDuration: 5000 },
    ],
    'uav.move': [
        { seq: 0, type: 'MOVE', targetEntity: '', params: {}, expectedDuration: 10000 },
    ],
    'uav.takeoff': [
        { seq: 0, type: 'TAKEOFF', targetEntity: '', params: { altitude: 30 }, expectedDuration: 5000 },
    ],
    'uav.land': [
        { seq: 0, type: 'LAND', targetEntity: '', params: {}, expectedDuration: 5000 },
    ],
    'inspect': [
        { seq: 0, type: 'MOVE', targetEntity: '', params: { target: 'inspection_point' }, expectedDuration: 15000 },
        { seq: 1, type: 'SCAN', targetEntity: '', params: { mode: 'detailed', duration: 10000 }, expectedDuration: 10000 },
        { seq: 2, type: 'WAIT', targetEntity: '', params: { seconds: 2 }, expectedDuration: 2000 },
        { seq: 3, type: 'MOVE', targetEntity: '', params: { home: true }, expectedDuration: 15000 },
    ],
};

@injectable()
export class TaskDecomposer {

    @inject(AIService) @optional()
    protected aiService?: AIService;

    /**
     * 将 MissionGoal 分解为 AtomicAction 序列
     */
    async decompose(
        goal: MissionGoal,
        contexts: EntityContext[]
    ): Promise<AtomicAction[]> {
        // Step 1: 尝试模板匹配
        const templateActions = this.matchTemplate(goal);
        if (templateActions) {
            return this.bindEntities(templateActions, goal, contexts);
        }

        // Step 2: 使用 LLM 生成动作序列
        if (this.aiService) {
            try {
                const llmActions = await this.decomposeWithLLM(goal, contexts);
                if (llmActions.length > 0) {
                    return llmActions;
                }
            } catch (error) {
                console.warn('[TaskDecomposer] LLM decompose failed:', error);
            }
        }

        // Step 3: 兜底 — 生成单步动作
        return this.createFallbackActions(goal);
    }

    /**
     * 模板匹配
     */
    protected matchTemplate(goal: MissionGoal): AtomicAction[] | null {
        const template = ACTION_TEMPLATES[goal.action];
        if (template) {
            return template.map(a => ({ ...a }));
        }
        return null;
    }

    /**
     * 将模板中的占位符绑定到具体实体
     */
    protected bindEntities(
        actions: AtomicAction[],
        goal: MissionGoal,
        _contexts: EntityContext[]
    ): AtomicAction[] {
        const primaryTarget = goal.targets[0]?.id || 'unknown';

        return actions.map((action, index) => ({
            ...action,
            seq: index,
            targetEntity: action.targetEntity || primaryTarget,
            params: {
                ...action.params,
                ...this.mergeLocationParams(action, goal),
            },
        }));
    }

    /**
     * 合并位置参数
     */
    protected mergeLocationParams(
        action: AtomicAction,
        goal: MissionGoal
    ): Record<string, any> {
        if (action.type === 'MOVE' && goal.location) {
            return {
                targetX: goal.location.x,
                targetY: goal.location.y,
                targetZ: goal.location.z,
            };
        }
        return {};
    }

    /**
     * 使用 LLM 分解任务
     */
    protected async decomposeWithLLM(
        goal: MissionGoal,
        contexts: EntityContext[]
    ): Promise<AtomicAction[]> {
        if (!this.aiService) return [];

        const contextSummary = contexts.map(c =>
            `${c.entityId}: pos=(${c.pose.x.toFixed(1)},${c.pose.y.toFixed(1)},${c.pose.z.toFixed(1)}), battery=${(c.battery * 100).toFixed(0)}%, state=${c.state}`
        ).join('\n');

        const prompt = `You are a robot task planner. Decompose the following mission into atomic actions.

Mission: ${goal.action} - "${goal.rawInput}"
Target entities: ${goal.targets.map(t => `${t.id}(${t.type})`).join(', ')}
${goal.location ? `Location: (${goal.location.x}, ${goal.location.y}, ${goal.location.z})` : ''}

Entity states:
${contextSummary}

Available atomic action types: MOVE, SCAN, WAIT, PICK, DROP, TAKEOFF, LAND, CHARGE

Return ONLY a JSON array of actions:
[{"seq": 0, "type": "ACTION_TYPE", "targetEntity": "entity-id", "params": {}, "expectedDuration": 5000}]`;

        const response = await this.aiService.chat([
            { role: 'system', content: 'You are a task decomposition engine. Return only valid JSON arrays.' },
            { role: 'user', content: prompt },
        ]);

        try {
            const jsonMatch = response.match(/\[[\s\S]*\]/);
            if (jsonMatch) {
                const parsed = JSON.parse(jsonMatch[0]) as AtomicAction[];
                return parsed.map((a, i) => ({
                    seq: i,
                    type: a.type || 'UNKNOWN',
                    targetEntity: a.targetEntity || goal.targets[0]?.id || 'unknown',
                    params: a.params || {},
                    expectedDuration: a.expectedDuration || 5000,
                }));
            }
        } catch (error) {
            console.warn('[TaskDecomposer] Failed to parse LLM response:', error);
        }

        return [];
    }

    /**
     * 兜底: 生成单步动作
     */
    protected createFallbackActions(goal: MissionGoal): AtomicAction[] {
        const primaryTarget = goal.targets[0]?.id || 'unknown';
        return [{
            seq: 0,
            type: goal.action.toUpperCase().replace('.', '_'),
            targetEntity: primaryTarget,
            params: goal.params,
            expectedDuration: 10000,
        }];
    }
}
