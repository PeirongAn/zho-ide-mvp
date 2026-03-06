import * as React from 'react';
import { Handle, Position } from '@xyflow/react';
import type { NodeProps } from '@xyflow/react';

export function LLMNode({ data, selected }: NodeProps) {
    const d = data as any;
    return (
        <div className={`wfd-node wfd-node-llm${selected ? ' selected' : ''}`}>
            <Handle type='target' position={Position.Top} className='wfd-handle' />
            <div className='wfd-node-header'>
                <span className='wfd-node-icon codicon codicon-hubot' />
                <span className='wfd-node-label'>{d.label ?? 'LLM'}</span>
            </div>
            <div className='wfd-node-body'>
                {d.model && <div className='wfd-node-tag'>{d.model}</div>}
                {d.systemPrompt && (
                    <div className='wfd-node-desc' title={d.systemPrompt}>
                        {d.systemPrompt.slice(0, 40)}{d.systemPrompt.length > 40 ? '…' : ''}
                    </div>
                )}
            </div>
            <Handle type='source' position={Position.Bottom} className='wfd-handle' />
        </div>
    );
}
