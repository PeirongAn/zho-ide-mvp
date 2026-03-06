import * as React from 'react';
import { ManifestNode } from '../../common/protocol';

interface Props {
    node: ManifestNode;
    onTopicResolved: (resolvedTopic: string) => void;
}

/**
 * 根据 zenohTopic 中的 {param} 占位符渲染输入框，
 * 拼接完整 topic 后通知父组件。
 */
export const TopicInput: React.FC<Props> = ({ node, onTopicResolved }) => {
    const [params, setParams] = React.useState<Record<string, string>>(() => {
        const init: Record<string, string> = {};
        for (const p of node.topicParams) {
            init[p] = '';
        }
        return init;
    });

    React.useEffect(() => {
        const newParams: Record<string, string> = {};
        for (const p of node.topicParams) {
            newParams[p] = params[p] || '';
        }
        setParams(newParams);
    }, [node.protoType]);

    React.useEffect(() => {
        let topic = node.zenohTopic;
        for (const [key, value] of Object.entries(params)) {
            topic = topic.replace(`{${key}}`, value || '*');
        }
        onTopicResolved(topic);
    }, [params, node.zenohTopic]);

    if (node.topicParams.length === 0) {
        return (
            <div className='zdbg-topic-row'>
                <span className='zdbg-topic-label'>Topic:</span>
                <span className='zdbg-topic-value'>{node.zenohTopic}</span>
            </div>
        );
    }

    return (
        <div className='zdbg-topic-row'>
            <span className='zdbg-topic-label'>Topic:</span>
            <span className='zdbg-topic-parts'>
                {renderTopicWithInputs(node.zenohTopic, node.topicParams, params, (key, val) => {
                    setParams(prev => ({ ...prev, [key]: val }));
                })}
            </span>
        </div>
    );
};

function renderTopicWithInputs(
    template: string,
    topicParams: string[],
    values: Record<string, string>,
    onChange: (key: string, val: string) => void,
): React.ReactNode[] {
    const parts: React.ReactNode[] = [];
    let remaining = template;
    let idx = 0;

    for (const param of topicParams) {
        const placeholder = `{${param}}`;
        const pos = remaining.indexOf(placeholder);
        if (pos >= 0) {
            if (pos > 0) {
                parts.push(<span key={`text-${idx}`}>{remaining.substring(0, pos)}</span>);
            }
            parts.push(
                <input
                    key={`input-${param}`}
                    className='zdbg-topic-param-input'
                    placeholder={param}
                    value={values[param] || ''}
                    onChange={e => onChange(param, e.target.value)}
                />
            );
            remaining = remaining.substring(pos + placeholder.length);
            idx++;
        }
    }

    if (remaining) {
        parts.push(<span key='tail'>{remaining}</span>);
    }

    return parts;
}
