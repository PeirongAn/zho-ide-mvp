import * as protobuf from 'protobufjs';
import * as path from 'path';

/**
 * Protobuf 辅助类
 * 用于加载和使用 .proto 文件
 */
export class ProtoHelper {
    private root: protobuf.Root | null = null;

    /**
     * 加载 proto 文件
     */
    async load() {
        try {
            const protoPath = path.join(__dirname, '../../../proto/schema.proto');
            this.root = await protobuf.load(protoPath);
            console.log('[Proto] Schema loaded successfully');
        } catch (error) {
            console.error('[Proto] Failed to load schema:', error);
            throw error;
        }
    }

    /**
     * 获取消息类型
     * @param typeName 类型名称，如 "zho.Heartbeat"
     */
    getType(typeName: string): protobuf.Type {
        if (!this.root) {
            throw new Error('[Proto] Schema not loaded');
        }
        return this.root.lookupType(typeName);
    }

    /**
     * 编码消息
     * @param typeName 类型名称
     * @param message 消息对象
     * @returns 编码后的二进制数据
     */
    encode(typeName: string, message: any): Uint8Array {
        const Type = this.getType(typeName);
        const errMsg = Type.verify(message);
        if (errMsg) {
            throw new Error(`[Proto] Verification failed: ${errMsg}`);
        }
        const encoded = Type.encode(message).finish();
        return encoded;
    }

    /**
     * 解码消息
     * @param typeName 类型名称
     * @param buffer 二进制数据
     * @returns 解码后的消息对象
     */
    decode(typeName: string, buffer: Uint8Array): any {
        const Type = this.getType(typeName);
        const decoded = Type.decode(buffer);
        return Type.toObject(decoded, {
            longs: String,
            enums: String,
            bytes: String,
            defaults: true,
            arrays: true,
            objects: true,
            oneofs: true
        });
    }

    /**
     * 创建消息对象
     * @param typeName 类型名称
     * @param payload 消息数据
     * @returns 消息对象
     */
    create(typeName: string, payload: any): any {
        const Type = this.getType(typeName);
        return Type.create(payload);
    }
}

// 单例实例
let protoHelperInstance: ProtoHelper | null = null;

/**
 * 获取 ProtoHelper 单例
 */
export async function getProtoHelper(): Promise<ProtoHelper> {
    if (!protoHelperInstance) {
        protoHelperInstance = new ProtoHelper();
        await protoHelperInstance.load();
    }
    return protoHelperInstance;
}

/**
 * 消息类型常量
 */
export const MessageTypes = {
    // 基础通信
    HEARTBEAT: 'zho.Heartbeat',
    NODE_STATUS: 'zho.NodeStatus',
    UI_NOTIFY: 'zho.UINotify',
    REGISTER_REQUEST: 'zho.RegisterRequest',
    REGISTER_RESPONSE: 'zho.RegisterResponse',
    NODE_LIST_REQUEST: 'zho.NodeListRequest',
    NODE_LIST_RESPONSE: 'zho.NodeListResponse',
    TASK_INFO: 'zho.TaskInfo',
    TASK_EXECUTE_REQUEST: 'zho.TaskExecuteRequest',
    TASK_EXECUTE_RESPONSE: 'zho.TaskExecuteResponse',
    LOG_MESSAGE: 'zho.LogMessage',

    // Plan Mode
    GEO_POINT: 'zho.GeoPoint',
    ENTITY_REF: 'zho.EntityRef',
    MISSION_GOAL: 'zho.MissionGoal',
    ENTITY_CONTEXT: 'zho.EntityContext',
    ATOMIC_ACTION: 'zho.AtomicAction',
    PROPOSED_PLAN: 'zho.ProposedPlan',
    PLAN_DECISION: 'zho.PlanDecision',
    ACTION_SIGNAL: 'zho.ActionSignal',
    FEEDBACK_REPORT: 'zho.FeedbackReport',
    REPLAN_REQUEST: 'zho.ReplanRequest',

    // Agent 编排
    AGENT_REQUEST: 'zho.AgentRequest',
    AGENT_EVENT: 'zho.AgentEvent',

    // 人机物实体 (ZEP)
    ENTITY_PROFILE: 'zho.EntityProfile',
    ENTITY_REGISTRATION: 'zho.EntityRegistration',
    ENTITY_STATE_UPDATE: 'zho.EntityStateUpdate',
    ENTITY_EVENT: 'zho.EntityEvent',
    TELEPORT_COMMAND: 'zho.TeleportCommand',

    // 任务上下文
    TASK_CONTEXT: 'zho.TaskContextProto',
    TASK_CONTEXT_EVENT: 'zho.TaskContextEvent',
    TASK_DECISION_RECORD: 'zho.TaskDecisionRecord',
    ALLOCATION_RECORD: 'zho.AllocationRecord',

    // 工作流执行
    WORKFLOW_NODE_EVENT: 'zho.WorkflowNodeEvent',
    WORKFLOW_INTERRUPT: 'zho.WorkflowInterrupt',
    WORKFLOW_COMPLETE_EVENT: 'zho.WorkflowCompleteEvent',

    // 绩效与分配
    ALLOCATION_DECISION: 'zho.AllocationDecision',
    ALLOCATION_FEEDBACK: 'zho.AllocationFeedback',
    PERFORMANCE_METRICS: 'zho.PerformanceMetrics',
    AUTOMATION_EVENT: 'zho.AutomationEvent',
} as const;
