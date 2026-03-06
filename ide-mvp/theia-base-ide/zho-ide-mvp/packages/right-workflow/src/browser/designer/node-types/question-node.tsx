import * as React from 'react';
import { Handle, Position } from '@xyflow/react';
import type { NodeProps } from '@xyflow/react';

export function QuestionNode({ data, selected }: NodeProps) {
    const d = data as any;
    const opts: string[] = d.options ?? ['APPROVE', 'REJECT'];
    return (
        <div className={`wfd-node wfd-node-question${selected ? ' selected' : ''}`}>
            <Handle type='target' position={Position.Top} className='wfd-handle' />
            <div className='wfd-node-header'>
                <span className='wfd-node-icon codicon codicon-shield' />
                <span className='wfd-node-label'>{d.label ?? '审批'}</span>
            </div>
            <div className='wfd-node-body'>
                {d.prompt && <div className='wfd-node-desc'>{d.prompt}</div>}
                <div className='wfd-node-options'>
                    {opts.map((o: string) => <span key={o} className='wfd-option-chip'>{o}</span>)}
                </div>
            </div>
            <Handle type='source' position={Position.Bottom} className='wfd-handle' />
        </div>
    );
}
