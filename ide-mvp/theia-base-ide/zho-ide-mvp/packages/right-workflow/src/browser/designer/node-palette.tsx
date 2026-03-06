import * as React from 'react';
import { NODE_TYPE_META, WfNodeType } from './workflow-schema';

const DRAGGABLE_TYPES: WfNodeType[] = ['llm', 'code', 'question', 'condition'];

export interface NodePaletteProps {
    collapsed?: boolean;
    onToggle?: () => void;
}

export function NodePalette({ collapsed, onToggle }: NodePaletteProps): React.ReactElement {
    const onDragStart = (e: React.DragEvent, nodeType: WfNodeType) => {
        e.stopPropagation();
        e.dataTransfer.setData('application/wfnode-type', nodeType);
        e.dataTransfer.effectAllowed = 'move';
    };

    return (
        <div className={`wfd-palette${collapsed ? ' collapsed' : ''}`}>
            <div className='wfd-palette-header' onClick={onToggle}>
                <span className='codicon codicon-extensions' />
                <span>节点</span>
                <span className={`codicon ${collapsed ? 'codicon-chevron-right' : 'codicon-chevron-down'}`} />
            </div>
            {!collapsed && (
                <div className='wfd-palette-list'>
                    {DRAGGABLE_TYPES.map(type => {
                        const meta = NODE_TYPE_META[type];
                        return (
                            <div
                                key={type}
                                className='wfd-palette-item'
                                draggable
                                onDragStart={e => onDragStart(e, type)}
                                title={meta.description}
                            >
                                <span
                                    className={`wfd-palette-icon codicon ${meta.icon}`}
                                    style={{ color: meta.color }}
                                />
                                <span className='wfd-palette-label'>{meta.label}</span>
                            </div>
                        );
                    })}
                </div>
            )}
        </div>
    );
}
