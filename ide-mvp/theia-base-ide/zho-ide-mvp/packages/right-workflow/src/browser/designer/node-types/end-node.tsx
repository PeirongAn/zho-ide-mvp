import * as React from 'react';
import { Handle, Position } from '@xyflow/react';
import type { NodeProps } from '@xyflow/react';

export function EndNode({ data }: NodeProps) {
    return (
        <div className='wfd-node wfd-node-end'>
            <Handle type='target' position={Position.Top} className='wfd-handle' />
            <div className='wfd-node-icon'><span className='codicon codicon-debug-stop' /></div>
            <div className='wfd-node-label'>{(data as any).label ?? '结束'}</div>
        </div>
    );
}
