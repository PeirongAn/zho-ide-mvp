import * as React from 'react';
import { Handle, Position } from '@xyflow/react';
import type { NodeProps } from '@xyflow/react';

export function StartNode({ data }: NodeProps) {
    return (
        <div className='wfd-node wfd-node-start'>
            <div className='wfd-node-icon'><span className='codicon codicon-play' /></div>
            <div className='wfd-node-label'>{(data as any).label ?? '开始'}</div>
            <Handle type='source' position={Position.Bottom} className='wfd-handle' />
        </div>
    );
}
