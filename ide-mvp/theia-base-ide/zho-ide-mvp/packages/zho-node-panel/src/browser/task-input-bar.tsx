import * as React from 'react';

interface PendingPathPlan {
    entityId: string;
    displayName: string;
    waypoints: { x: number; y: number; z: number }[];
    taskContextId?: string;
}

interface TaskInputBarProps {
    pendingText: string;
    onTextChange: (text: string) => void;
    onSend: () => void;
    entityCategory?: string;
    pendingPathPlan?: PendingPathPlan;
}

export const TaskInputBar: React.FC<TaskInputBarProps> = ({
    pendingText, onTextChange, onSend, entityCategory,
    pendingPathPlan,
}) => {
    const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
        if (e.key === 'Enter' && pendingText.trim()) {
            onSend();
        }
    };

    const plan = pendingPathPlan;

    return (
        <div className="task-input-bar-container">
            {plan && (
                <div className="pending-path-banner">
                    <div className="pending-path-info">
                        <span className="codicon codicon-compass" />
                        <span className="pending-path-text">
                            {plan.displayName}: {plan.waypoints.length} 个路径点
                            {plan.waypoints.length >= 2 && (() => {
                                const s = plan.waypoints[0];
                                const e = plan.waypoints[plan.waypoints.length - 1];
                                return ` (${s.x.toFixed(0)},${s.y.toFixed(0)}) → (${e.x.toFixed(0)},${e.y.toFixed(0)})`;
                            })()}
                        </span>
                    </div>
                    <span className="pending-path-hint">请在任务面板确认下发</span>
                </div>
            )}
            <div className="task-input-bar">
                {entityCategory === 'human' && (
                    <span className="entity-observe-badge" title="人类实体仅可观测">仅观测</span>
                )}
                <input
                    className="task-input-field"
                    type="text"
                    placeholder="输入元数据或路径点坐标(如 100,200,50)，回车发送"
                    value={pendingText}
                    onChange={e => onTextChange(e.target.value)}
                    onKeyDown={handleKeyDown}
                />
                <button
                    className="task-input-convert-btn"
                    onClick={onSend}
                    disabled={!pendingText.trim()}
                    title="发送元数据到 Zenoh 消息总线"
                >
                    <span className="codicon codicon-send" />
                    发送
                </button>
            </div>
        </div>
    );
};
