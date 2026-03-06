import * as React from 'react';
import { Handle, Position } from '@xyflow/react';
import type { NodeProps } from '@xyflow/react';

export function ConditionNode({ data, selected }: NodeProps) {
    const d = data as any;
    return (
        <div className={`wfd-node wfd-node-condition${selected ? ' selected' : ''}`}>
            <Handle type='target' position={Position.Top} className='wfd-handle' />
            <div className='wfd-node-header'>
                <span className='wfd-node-icon codicon codicon-git-merge' />
                <span className='wfd-node-label'>{d.label ?? '条件'}</span>
            </div>
            {d.expression && (
                <div className='wfd-node-body'>
                    <div className='wfd-node-desc wfd-code-preview'>{d.expression}</div>
                </div>
            )}
            <div className='wfd-condition-handles'>
                <Handle type='source' position={Position.Bottom} id='true' className='wfd-handle wfd-handle-true' style={{ left: '30%' }} />
                <Handle type='source' position={Position.Bottom} id='false' className='wfd-handle wfd-handle-false' style={{ left: '70%' }} />
            </div>
            <div className='wfd-condition-labels'>
                <span className='wfd-cond-true'>True</span>
                <span className='wfd-cond-false'>False</span>
            </div>
        </div>
    );
}
