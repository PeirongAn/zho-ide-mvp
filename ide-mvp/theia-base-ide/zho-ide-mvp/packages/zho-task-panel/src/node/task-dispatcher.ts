/**
 * 任务分发器 - 将 AI 解析的意图分发到对应节点
 */

import { injectable } from '@theia/core/shared/inversify';

export interface ParsedIntent {
    action: string;
    target?: string;
    parameters?: Record<string, unknown>;
    rawText: string;
}

export interface TaskResult {
    success: boolean;
    message: string;
    data?: unknown;
}

export interface NodeInfo {
    nodeId: string;
    nodeType: string;
    capabilities: string[];
    status: string;
}

@injectable()
export class TaskDispatcher {
    private nodes: Map<string, NodeInfo> = new Map();
    // 预留用于未来的任务跟踪
    // private pendingTasks: Map<string, { intent: ParsedIntent; resolve: (result: TaskResult) => void }> = new Map();
    private taskCounter = 0;

    /**
     * 注册节点
     */
    registerNode(node: NodeInfo): void {
        this.nodes.set(node.nodeId, node);
        console.log(`[TaskDispatcher] Node registered: ${node.nodeId} (${node.nodeType})`);
    }

    /**
     * 移除节点
     */
    unregisterNode(nodeId: string): void {
        this.nodes.delete(nodeId);
        console.log(`[TaskDispatcher] Node unregistered: ${nodeId}`);
    }

    /**
     * 分发任务
     */
    async dispatch(intent: ParsedIntent): Promise<TaskResult> {
        const targetNode = this.findTargetNode(intent);
        
        if (!targetNode) {
            return {
                success: false,
                message: `没有找到能处理 "${intent.action}" 的节点`
            };
        }

        const taskId = `task-${++this.taskCounter}`;
        console.log(`[TaskDispatcher] Dispatching ${intent.action} to ${targetNode.nodeId} (${taskId})`);

        // 创建任务命令（预留用于发送到节点）
        void this.buildCommand(intent, taskId);

        // 这里应该通过 Zenoh 或 WebSocket 发送命令
        // 目前返回模拟结果
        return this.simulateExecution(intent, targetNode);
    }

    /**
     * 查找目标节点
     */
    private findTargetNode(intent: ParsedIntent): NodeInfo | null {
        // 如果指定了目标，直接查找
        if (intent.target) {
            return this.nodes.get(intent.target) || null;
        }

        // 根据 action 匹配能力
        const actionCapabilityMap: Record<string, string[]> = {
            'takeoff': ['flight', 'uav'],
            'land': ['flight', 'uav'],
            'move_to': ['flight', 'movement', 'uav'],
            'build': ['compile', 'dotnet'],
            'test': ['test', 'dotnet'],
            'analyze': ['analyze', 'csharp']
        };

        const requiredCapabilities = actionCapabilityMap[intent.action] || [];
        
        for (const node of this.nodes.values()) {
            if (node.status !== 'online') continue;
            
            const hasCapability = requiredCapabilities.some(cap => 
                node.capabilities.includes(cap) || node.nodeType.includes(cap)
            );
            
            if (hasCapability) {
                return node;
            }
        }

        // 如果没有匹配，返回任意在线节点（用于演示）
        for (const node of this.nodes.values()) {
            if (node.status === 'online') {
                return node;
            }
        }

        return null;
    }

    /**
     * 构建命令
     */
    private buildCommand(intent: ParsedIntent, taskId: string): object {
        // 构建命令对象用于发送
        void intent; // 使用变量避免警告
        void taskId;
        return {
            type: 'command',
            taskId,
            action: intent.action,
            parameters: intent.parameters || {},
            timestamp: Date.now()
        };
    }

    /**
     * 模拟执行（用于演示）
     */
    private async simulateExecution(intent: ParsedIntent, node: NodeInfo): Promise<TaskResult> {
        // 模拟执行延迟
        await new Promise(resolve => setTimeout(resolve, 1000 + Math.random() * 2000));

        const messages: Record<string, string> = {
            'takeoff': `${node.nodeId} 正在起飞...`,
            'land': `${node.nodeId} 正在降落...`,
            'move_to': `${node.nodeId} 正在移动到目标位置...`,
            'build': `${node.nodeId} 编译完成`,
            'test': `${node.nodeId} 测试通过`,
            'analyze': `${node.nodeId} 分析完成`
        };

        return {
            success: true,
            message: messages[intent.action] || `${node.nodeId} 执行了 ${intent.action}`,
            data: {
                nodeId: node.nodeId,
                action: intent.action,
                parameters: intent.parameters
            }
        };
    }

    /**
     * 获取所有节点
     */
    getNodes(): NodeInfo[] {
        return Array.from(this.nodes.values());
    }

    /**
     * 获取在线节点数
     */
    getOnlineNodeCount(): number {
        return Array.from(this.nodes.values()).filter(n => n.status === 'online').length;
    }
}
