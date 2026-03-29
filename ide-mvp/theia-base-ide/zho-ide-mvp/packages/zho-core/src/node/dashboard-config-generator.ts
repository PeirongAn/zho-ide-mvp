/**
 * DashboardConfigGenerator — 根据任务上下文动态生成绩效面板配置
 *
 * 策略：
 *  1. 优先使用 TaskTemplate.defaultDashboardConfig 作为基础
 *  2. 根据任务特征（实体数量、距离等）进行规则增强
 */

import type { DashboardConfig, TaskContext, TaskTemplate } from '../common/task-context';

export class DashboardConfigGenerator {

    async generate(taskContext: TaskContext, template: TaskTemplate): Promise<DashboardConfig> {
        const base = template.defaultDashboardConfig ?? this.defaultConfig();

        return this.applyRuleEnhancements(base, taskContext);
    }

    private applyRuleEnhancements(base: DashboardConfig, ctx: TaskContext): DashboardConfig {
        const components = [...base.components];
        const existingIds = new Set(components.map(c => c.id));

        if (ctx.entities.length > 1 && !existingIds.has('entity-overview')) {
            components.push({
                id: 'entity-overview',
                type: 'EntityTable',
                title: '实体概览',
                props: { entityCount: ctx.entities.length },
            });
        }

        const distance = ctx.contextFeatures.distance as number | undefined;
        if (typeof distance === 'number' && distance > 300 && !existingIds.has('distance-gauge')) {
            components.push({
                id: 'distance-gauge',
                type: 'Gauge',
                title: '路径距离',
                dataKey: 'distance',
                props: { value: distance, max: 1000, unit: 'm' },
            });
        }

        if (ctx.decision && !existingIds.has('decision-summary')) {
            components.push({
                id: 'decision-summary',
                type: 'InfoCard',
                title: '审批结果',
                dataKey: 'decision',
            });
        }

        let layout = base.layout;
        if (components.length > 4 && layout === 'grid-2x2') {
            layout = 'grid-1x2';
        }

        return { layout, components };
    }

    private defaultConfig(): DashboardConfig {
        return {
            layout: 'grid-2x2',
            components: [
                { id: 'progress', type: 'ProgressRing', title: '任务完成度' },
                { id: 'eta', type: 'Countdown', title: '预估剩余' },
                { id: 'steps', type: 'StepTracker', title: '执行进度' },
                { id: 'time-compare', type: 'BarChart', title: '用时对比' },
            ],
        };
    }
}
