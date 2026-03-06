/**
 * DashboardConfigGenerator — 根据任务上下文动态生成绩效面板配置
 *
 * 策略：
 *  1. 优先使用 TaskTemplate.defaultDashboardConfig 作为基础
 *  2. 若配置了 Coze perfWorkflow，异步调用获取 AI 生成的仪表盘布局
 *  3. 根据任务特征（实体数量、距离等）进行规则增强
 */

import type { DashboardConfig, DashboardComponentConfig, TaskContext, TaskTemplate } from '../common/task-context';

export interface DashboardCozeClient {
    runWorkflow(workflowId: string, parameters: Record<string, any>): Promise<any>;
}

export class DashboardConfigGenerator {

    private cozeClient: DashboardCozeClient | null = null;
    private perfWorkflowId: string = '';

    setCozeClient(client: DashboardCozeClient, perfWorkflowId: string): void {
        this.cozeClient = client;
        this.perfWorkflowId = perfWorkflowId;
    }

    async generate(taskContext: TaskContext, template: TaskTemplate): Promise<DashboardConfig> {
        const base = template.defaultDashboardConfig ?? this.defaultConfig();

        const enhanced = this.applyRuleEnhancements(base, taskContext);

        if (this.cozeClient && this.perfWorkflowId) {
            try {
                const aiConfig = await this.fetchFromCoze(taskContext);
                if (aiConfig) {
                    return this.mergeConfigs(enhanced, aiConfig);
                }
            } catch (err) {
                console.warn('[DashboardGen] Coze workflow failed, using rule-based config:', err);
            }
        }

        return enhanced;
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

    private async fetchFromCoze(ctx: TaskContext): Promise<DashboardConfig | null> {
        if (!this.cozeClient || !this.perfWorkflowId) return null;

        const result = await this.cozeClient.runWorkflow(this.perfWorkflowId, {
            task_context: JSON.stringify({
                taskType: ctx.taskType,
                taskName: ctx.taskName,
                entities: ctx.entities.map(e => ({ id: e.entityId, category: e.category, role: e.role })),
                phase: ctx.phase,
                contextFeatures: ctx.contextFeatures,
            }),
        });

        const output = typeof result?.data?.output === 'string'
            ? JSON.parse(result.data.output)
            : result?.data?.output;

        if (output?.layout && Array.isArray(output?.components)) {
            return {
                layout: output.layout,
                components: output.components.map((c: any): DashboardComponentConfig => ({
                    id: c.id || `ai_${Date.now()}`,
                    type: c.type || 'InfoCard',
                    title: c.title || '',
                    dataKey: c.dataKey,
                    props: c.props,
                })),
            };
        }

        return null;
    }

    private mergeConfigs(base: DashboardConfig, aiConfig: DashboardConfig): DashboardConfig {
        const baseIds = new Set(base.components.map(c => c.id));
        const merged = [...base.components];

        for (const aiComp of aiConfig.components) {
            if (!baseIds.has(aiComp.id)) {
                merged.push(aiComp);
            }
        }

        return {
            layout: aiConfig.layout || base.layout,
            components: merged,
        };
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
