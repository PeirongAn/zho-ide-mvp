import * as React from 'react';

interface TaskInputBarProps {
    pendingText: string;
    onTextChange: (text: string) => void;
    onConvert: () => void;
    entityCategory?: string;
}

export const TaskInputBar: React.FC<TaskInputBarProps> = ({
    pendingText, onTextChange, onConvert, entityCategory,
}) => {
    const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
        if (e.key === 'Enter' && pendingText.trim()) {
            onConvert();
        }
    };

    return (
        <div className="task-input-bar">
            {entityCategory === 'human' && (
                <span className="entity-observe-badge" title="人类实体仅可观测">仅观测</span>
            )}
            <input
                className="task-input-field"
                type="text"
                placeholder="元数据输入在此处，点击确认发送"
                value={pendingText}
                onChange={e => onTextChange(e.target.value)}
                onKeyDown={handleKeyDown}
            />
            <button
                className="task-input-convert-btn"
                onClick={onConvert}
                disabled={!pendingText.trim()}
                title="转化为文本描述"
            >
                确认
            </button>
        </div>
    );
};
