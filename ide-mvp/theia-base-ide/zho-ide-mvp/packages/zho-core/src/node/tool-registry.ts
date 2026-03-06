/**
 * ToolRegistry — Agent 工具注册表
 *
 * 注册 Agent 可调用的原子能力（path_plan, entity_ctrl, zenoh_cmd, llm_query 等），
 * 供 AgentCore 在决策时选取匹配工具，或供 WorkflowGenerator 生成 DAG 时参考。
 */

export interface ToolInputParam {
    type: 'string' | 'number' | 'position' | 'json' | 'boolean';
    description: string;
    required?: boolean;
}

export interface AgentTool {
    id: string;
    name: string;
    description: string;
    category: 'navigation' | 'entity' | 'communication' | 'computation' | 'query';
    inputSchema: Record<string, ToolInputParam>;
    execute: (params: Record<string, unknown>) => Promise<unknown>;
}

export class ToolRegistry {
    private tools = new Map<string, AgentTool>();

    register(tool: AgentTool): void {
        this.tools.set(tool.id, tool);
    }

    unregister(toolId: string): void {
        this.tools.delete(toolId);
    }

    get(toolId: string): AgentTool | undefined {
        return this.tools.get(toolId);
    }

    getAll(): AgentTool[] {
        return Array.from(this.tools.values());
    }

    /**
     * 根据关键词在 name / description / category 中模糊匹配工具
     */
    findByIntent(intent: string): AgentTool[] {
        const lower = intent.toLowerCase();
        const keywords = lower.split(/[\s,_]+/).filter(Boolean);
        return this.getAll().filter(tool => {
            const haystack = `${tool.id} ${tool.name} ${tool.description} ${tool.category}`.toLowerCase();
            return keywords.some(kw => haystack.includes(kw));
        });
    }

    /**
     * 按 action 名直接匹配工具 ID
     */
    findByAction(action: string): AgentTool | undefined {
        return this.tools.get(action) || this.tools.get(action.replace(/-/g, '_'));
    }

    /**
     * 生成所有工具的摘要描述（用于 LLM prompt）
     */
    toPromptDescription(): string {
        const lines = this.getAll().map(t => {
            const params = Object.entries(t.inputSchema)
                .map(([k, v]) => `${k}: ${v.type}${v.required ? ' (required)' : ''}`)
                .join(', ');
            return `- ${t.id}: ${t.description} [params: ${params || 'none'}]`;
        });
        return lines.join('\n');
    }

    /**
     * 注册默认内置工具（占位 execute，由外部注入实际实现）
     */
    registerBuiltins(): void {
        this.register({
            id: 'path_plan',
            name: '路径规划',
            description: '为指定实体规划从起点到终点的路径',
            category: 'navigation',
            inputSchema: {
                entityId: { type: 'string', description: '实体 ID', required: true },
                startPos: { type: 'position', description: '起点坐标 {x,y,z}', required: true },
                endPos: { type: 'position', description: '终点坐标 {x,y,z}', required: true },
                entityType: { type: 'string', description: '实体类型' },
            },
            execute: async () => { throw new Error('path_plan: execute not wired'); },
        });

        this.register({
            id: 'execute_path',
            name: '执行路径',
            description: '将规划好的路径发送给实体执行',
            category: 'navigation',
            inputSchema: {
                entityId: { type: 'string', description: '实体 ID', required: true },
                waypoints: { type: 'json', description: '路径点数组', required: true },
                speed: { type: 'number', description: '移动速度' },
            },
            execute: async () => { throw new Error('execute_path: execute not wired'); },
        });

        this.register({
            id: 'teleport',
            name: '瞬移实体',
            description: '将实体瞬间移动到指定位置',
            category: 'entity',
            inputSchema: {
                entityId: { type: 'string', description: '实体 ID', required: true },
                pose: { type: 'position', description: '目标位姿', required: true },
            },
            execute: async () => { throw new Error('teleport: execute not wired'); },
        });

        this.register({
            id: 'zenoh_publish',
            name: 'Zenoh 发布',
            description: '向 Zenoh 消息总线发布消息',
            category: 'communication',
            inputSchema: {
                topic: { type: 'string', description: 'Zenoh topic', required: true },
                payload: { type: 'json', description: '消息内容', required: true },
            },
            execute: async () => { throw new Error('zenoh_publish: execute not wired'); },
        });

        this.register({
            id: 'llm_query',
            name: 'LLM 查询',
            description: '调用大语言模型进行推理或生成',
            category: 'computation',
            inputSchema: {
                systemPrompt: { type: 'string', description: '系统提示', required: true },
                userMessage: { type: 'string', description: '用户消息', required: true },
                temperature: { type: 'number', description: '温度参数' },
            },
            execute: async () => { throw new Error('llm_query: execute not wired'); },
        });

        this.register({
            id: 'get_entity_status',
            name: '查询实体状态',
            description: '获取指定实体的当前状态（位姿、电量、任务状态等）',
            category: 'query',
            inputSchema: {
                entityId: { type: 'string', description: '实体 ID', required: true },
            },
            execute: async () => { throw new Error('get_entity_status: execute not wired'); },
        });
    }
}
