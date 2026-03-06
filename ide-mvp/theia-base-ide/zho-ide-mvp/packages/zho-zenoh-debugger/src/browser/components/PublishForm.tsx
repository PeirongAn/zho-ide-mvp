import * as React from 'react';
import { ManifestNode, ManifestField } from '../../common/protocol';
import { TopicInput } from './TopicInput';

interface Props {
    node: ManifestNode;
    onPublish: (topic: string, protoType: string, payload: Record<string, unknown>) => void;
}

export const PublishForm: React.FC<Props> = ({ node, onPublish }) => {
    const [resolvedTopic, setResolvedTopic] = React.useState(node.zenohTopic);
    const [formData, setFormData] = React.useState<Record<string, unknown>>({});
    const [lastResult, setLastResult] = React.useState('');

    React.useEffect(() => {
        setFormData({});
        setLastResult('');
    }, [node.protoType]);

    const handleFieldChange = (path: string, value: unknown) => {
        setFormData(prev => {
            const next = { ...prev };
            setNestedValue(next, path, value);
            return next;
        });
    };

    const handleSubmit = () => {
        onPublish(resolvedTopic, node.protoType, formData);
        setLastResult(`已发送到 ${resolvedTopic}`);
    };

    const handleFillSample = () => {
        const sample = generateSampleData(node.fields);
        setFormData(sample);
    };

    const handleReset = () => {
        setFormData({});
        setLastResult('');
    };

    return (
        <div className='zdbg-publish-form'>
            <div className='zdbg-publish-controls'>
                <TopicInput node={node} onTopicResolved={setResolvedTopic} />
                <div className='zdbg-proto-label'>Proto: {node.protoType}</div>
            </div>

            <div className='zdbg-form-fields'>
                {node.fields.map(field => (
                    <FieldEditor
                        key={field.name}
                        field={field}
                        path={field.name}
                        value={getNestedValue(formData, field.name)}
                        onChange={handleFieldChange}
                    />
                ))}
            </div>

            <div className='zdbg-publish-actions'>
                <button className='zdbg-btn zdbg-btn-primary' onClick={handleSubmit}>
                    <span className='codicon codicon-debug-start' /> 发送
                </button>
                <button className='zdbg-btn' onClick={handleFillSample}>
                    <span className='codicon codicon-sparkle' /> 填充示例
                </button>
                <button className='zdbg-btn' onClick={handleReset}>
                    <span className='codicon codicon-clear-all' /> 重置
                </button>
                {lastResult && <span className='zdbg-publish-result'>{lastResult}</span>}
            </div>
        </div>
    );
};

// ===== 字段编辑器 =====

const FieldEditor: React.FC<{
    field: ManifestField;
    path: string;
    value: unknown;
    onChange: (path: string, value: unknown) => void;
}> = ({ field, path, value, onChange }) => {

    if (field.type === 'enum' && field.enumValues) {
        return (
            <div className='zdbg-field'>
                <label className='zdbg-field-label'>{field.name}</label>
                <select
                    className='zdbg-field-input'
                    value={(value as string) || ''}
                    onChange={e => onChange(path, e.target.value)}
                >
                    <option value=''>-- 选择 --</option>
                    {Object.entries(field.enumValues).map(([k, v]) => (
                        <option key={k} value={k}>{k} ({v})</option>
                    ))}
                </select>
            </div>
        );
    }

    if (field.type === 'message' && field.fields) {
        return (
            <div className='zdbg-field-group'>
                <div className='zdbg-field-group-header'>{field.name} ({field.messageType?.split('.').pop()})</div>
                <div className='zdbg-field-group-body'>
                    {field.fields.map(sub => (
                        <FieldEditor
                            key={sub.name}
                            field={sub}
                            path={`${path}.${sub.name}`}
                            value={getNestedValue(value as Record<string, unknown> | undefined, sub.name)}
                            onChange={onChange}
                        />
                    ))}
                </div>
            </div>
        );
    }

    if (field.type === 'map') {
        return <MapEditor field={field} path={path} value={value as Record<string, string> | undefined} onChange={onChange} />;
    }

    if (field.type === 'bool') {
        return (
            <div className='zdbg-field'>
                <label className='zdbg-field-label'>{field.name}</label>
                <input
                    type='checkbox'
                    checked={!!value}
                    onChange={e => onChange(path, e.target.checked)}
                />
            </div>
        );
    }

    const isNumeric = ['int32', 'int64', 'float', 'double', 'uint32', 'uint64', 'sint32', 'sint64'].includes(field.type);

    return (
        <div className='zdbg-field'>
            <label className='zdbg-field-label'>
                {field.name}
                <span className='zdbg-field-type'>{field.type}{field.repeated ? '[]' : ''}</span>
            </label>
            <input
                className='zdbg-field-input'
                type={isNumeric ? 'number' : 'text'}
                placeholder={field.type}
                value={value !== undefined && value !== null ? String(value) : ''}
                onChange={e => {
                    const raw = e.target.value;
                    if (isNumeric) {
                        onChange(path, raw === '' ? undefined : Number(raw));
                    } else {
                        onChange(path, raw || undefined);
                    }
                }}
            />
        </div>
    );
};

// ===== Map 编辑器 =====

const MapEditor: React.FC<{
    field: ManifestField;
    path: string;
    value: Record<string, string> | undefined;
    onChange: (path: string, value: unknown) => void;
}> = ({ field, path, value, onChange }) => {
    const entries = Object.entries(value || {});

    const addEntry = () => {
        const current = value || {};
        const key = `key_${Object.keys(current).length}`;
        onChange(path, { ...current, [key]: '' });
    };

    const removeEntry = (key: string) => {
        const current = { ...(value || {}) };
        delete current[key];
        onChange(path, current);
    };

    const updateEntry = (oldKey: string, newKey: string, val: string) => {
        const current = { ...(value || {}) };
        if (oldKey !== newKey) {
            delete current[oldKey];
        }
        current[newKey] = val;
        onChange(path, current);
    };

    return (
        <div className='zdbg-field-group'>
            <div className='zdbg-field-group-header'>
                {field.name} (map)
                <button className='zdbg-btn-small' onClick={addEntry}>+ 添加</button>
            </div>
            <div className='zdbg-field-group-body'>
                {entries.map(([k, v], i) => (
                    <div key={i} className='zdbg-map-row'>
                        <input
                            className='zdbg-field-input zdbg-map-key'
                            value={k}
                            placeholder='key'
                            onChange={e => updateEntry(k, e.target.value, v)}
                        />
                        <input
                            className='zdbg-field-input zdbg-map-value'
                            value={v}
                            placeholder='value'
                            onChange={e => updateEntry(k, k, e.target.value)}
                        />
                        <button className='zdbg-btn-small zdbg-btn-danger' onClick={() => removeEntry(k)}>×</button>
                    </div>
                ))}
            </div>
        </div>
    );
};

// ===== 工具函数 =====

function setNestedValue(obj: Record<string, unknown>, path: string, value: unknown): void {
    const parts = path.split('.');
    let current: any = obj;
    for (let i = 0; i < parts.length - 1; i++) {
        if (!current[parts[i]] || typeof current[parts[i]] !== 'object') {
            current[parts[i]] = {};
        }
        current = current[parts[i]];
    }
    current[parts[parts.length - 1]] = value;
}

function getNestedValue(obj: unknown, path: string): unknown {
    if (!obj || typeof obj !== 'object') return undefined;
    const parts = path.split('.');
    let current: any = obj;
    for (const part of parts) {
        if (current === undefined || current === null) return undefined;
        current = current[part];
    }
    return current;
}

function generateSampleData(fields: ManifestField[]): Record<string, unknown> {
    const result: Record<string, unknown> = {};
    for (const field of fields) {
        if (field.type === 'string') {
            if (field.name.includes('id')) result[field.name] = `test-${field.name}-001`;
            else if (field.name.includes('name')) result[field.name] = '测试实体';
            else result[field.name] = `sample_${field.name}`;
        } else if (field.type === 'enum' && field.enumValues) {
            const keys = Object.keys(field.enumValues);
            result[field.name] = keys.length > 1 ? keys[1] : keys[0];
        } else if (['int32', 'uint32', 'sint32'].includes(field.type)) {
            if (field.name.includes('timestamp')) result[field.name] = Date.now();
            else if (field.name.includes('seq')) result[field.name] = 1;
            else result[field.name] = 0;
        } else if (['int64', 'uint64', 'sint64'].includes(field.type)) {
            if (field.name.includes('timestamp')) result[field.name] = Date.now();
            else result[field.name] = 0;
        } else if (['float', 'double'].includes(field.type)) {
            if (['x', 'y'].includes(field.name)) result[field.name] = Math.round(Math.random() * 2000);
            else if (field.name === 'z') result[field.name] = 0;
            else if (field.name.includes('battery')) result[field.name] = 0.85;
            else if (field.name.includes('yaw')) result[field.name] = 45.0;
            else if (field.name.includes('speed')) result[field.name] = 200.0;
            else result[field.name] = 0;
        } else if (field.type === 'bool') {
            result[field.name] = true;
        } else if (field.type === 'message' && field.fields) {
            result[field.name] = generateSampleData(field.fields);
        } else if (field.type === 'map') {
            result[field.name] = { sample_key: 'sample_value' };
        }
    }
    return result;
}
