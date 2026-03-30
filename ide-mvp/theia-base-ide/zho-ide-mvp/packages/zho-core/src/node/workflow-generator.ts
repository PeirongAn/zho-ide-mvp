/**
 * WorkflowGenerator — LLM 驱动的 DAG 生成器
 *
 * 根据用户意图和上下文生成 WorkflowDefinition DAG（当前 LLM 不可用，抛出错误）。
 */

import { WorkflowDefinition } from '../common/agent-protocol';

interface GenerateRequest {
    intent: string;
    context?: Record<string, unknown>;
    availableTools?: string;
}

export class WorkflowGenerator {
    async generate(_request: GenerateRequest): Promise<WorkflowDefinition> {
        throw new Error('Workflow generation requires LLM — not available');
    }
}
