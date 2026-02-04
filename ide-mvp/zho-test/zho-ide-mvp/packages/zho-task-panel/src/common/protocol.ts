/**
 * 任务面板通用协议定义
 */

export const ZHO_TASK_PANEL_ID = 'zho-task-panel';
export const ZHO_TASK_PANEL_LABEL = '任务中心';

// 别名导出
export const TASK_PANEL_ID = ZHO_TASK_PANEL_ID;
export const TASK_PANEL_LABEL = ZHO_TASK_PANEL_LABEL;

export type TaskStatus = 'pending' | 'running' | 'completed' | 'failed' | 'cancelled';

export interface TaskInfo {
    id: string;
    name: string;
    status: TaskStatus;
    progress?: number;
    createdAt: number;
    startedAt?: number;
    completedAt?: number;
    targetNode?: string;
    error?: string;
}

export interface ChatMessage {
    id: string;
    role: 'user' | 'assistant' | 'system';
    content: string;
    timestamp: number;
}

export const TaskStatusLabels: Record<TaskStatus, string> = {
    pending: '等待中',
    running: '执行中',
    completed: '已完成',
    failed: '失败',
    cancelled: '已取消'
};

export const TaskStatusColors: Record<TaskStatus, string> = {
    pending: '#888888',
    running: '#4fc3f7',
    completed: '#4caf50',
    failed: '#ef5350',
    cancelled: '#9e9e9e'
};

export const TaskPanelCommands = {
    TOGGLE: {
        id: 'zho.taskPanel.toggle',
        label: '切换任务面板'
    },
    CLEAR_CHAT: {
        id: 'zho.taskPanel.clearChat',
        label: '清空对话'
    }
};
