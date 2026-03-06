import * as React from 'react';
import { Handle, Position } from '@xyflow/react';
import type { NodeProps } from '@xyflow/react';

export function CodeNode({ data, selected }: NodeProps) {
    const d = data as any;
    return (
        <div className={`wfd-node wfd-node-code${selected ? ' selected' : ''}`}>
            <Handle type='target' position={Position.Top} className='wfd-handle' />
            <div className='wfd-node-header'>
                <span className='wfd-node-icon codicon codicon-code' />
                <span className='wfd-node-label'>{d.label ?? '代码'}</span>
            </div>
            {d.code && (
                <div className='wfd-node-body'>
                    <div className='wfd-node-desc wfd-code-preview'>
                        {d.code.split('\n').slice(0, 3).join('\n')}
                    </div>
                </div>
            )}
            <Handle type='source' position={Position.Bottom} className='wfd-handle' />
        </div>
    );
}
