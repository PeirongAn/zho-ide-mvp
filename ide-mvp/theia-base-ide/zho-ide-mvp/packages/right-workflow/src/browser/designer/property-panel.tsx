import * as React from 'react';
import { NODE_TYPE_META, WfNodeType, type WfNodeData } from './workflow-schema';

export interface PropertyPanelProps {
    nodeId: string;
    nodeType: WfNodeType;
    data: WfNodeData;
    onChange: (nodeId: string, patch: Partial<WfNodeData>) => void;
}

export function PropertyPanel({ nodeId, nodeType, data, onChange }: PropertyPanelProps): React.ReactElement {
    const meta = NODE_TYPE_META[nodeType];

    const field = (key: keyof WfNodeData, label: string, multiline = false) => {
        const val = (data[key] as string) ?? '';
        return (
            <div className='wfd-prop-field'>
                <label className='wfd-prop-label'>{label}</label>
                {multiline ? (
                    <textarea
                        className='wfd-prop-textarea'
                        value={val}
                        rows={5}
                        onChange={e => onChange(nodeId, { [key]: e.target.value })}
                    />
                ) : (
                    <input
                        className='wfd-prop-input'
                        value={val}
                        onChange={e => onChange(nodeId, { [key]: e.target.value })}
                    />
                )}
            </div>
        );
    };

    const numField = (key: keyof WfNodeData, label: string, min?: number, max?: number, step?: number) => {
        const val = (data[key] as number) ?? 0;
        return (
            <div className='wfd-prop-field'>
                <label className='wfd-prop-label'>{label}</label>
                <input
                    className='wfd-prop-input'
                    type='number'
                    value={val}
                    min={min}
                    max={max}
                    step={step}
                    onChange={e => onChange(nodeId, { [key]: parseFloat(e.target.value) || 0 })}
                />
            </div>
        );
    };

    return (
        <div className='wfd-props'>
            <div className='wfd-props-header'>
                <span className={`codicon ${meta.icon}`} style={{ color: meta.color }} />
                <span>{meta.label} 属性</span>
            </div>
            <div className='wfd-props-body'>
                {field('label', '名称')}

                {nodeType === 'llm' && (
                    <>
                        {field('model', '模型')}
                        {field('systemPrompt', 'System Prompt', true)}
                        {numField('temperature', 'Temperature', 0, 2, 0.1)}
                    </>
                )}

                {nodeType === 'code' && field('code', '代码', true)}

                {nodeType === 'question' && (
                    <>
                        {field('prompt', '提示文本')}
                        {field('options', '选项（逗号分隔）')}
                    </>
                )}

                {nodeType === 'condition' && field('expression', '条件表达式')}
            </div>
        </div>
    );
}
