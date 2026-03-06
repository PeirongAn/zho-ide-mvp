import * as React from 'react';
import { ManifestNode, DebugMessage } from '../../common/protocol';
import { TopicInput } from './TopicInput';

interface Props {
    node: ManifestNode;
    messages: DebugMessage[];
    subscriptions: Map<string, { topic: string; protoType: string }>;
    onSubscribe: (topic: string, protoType: string) => void;
    onUnsubscribe: (subscriptionId: string) => void;
}

export const SubscribeView: React.FC<Props> = ({ node, messages, subscriptions, onSubscribe, onUnsubscribe }) => {
    const [resolvedTopic, setResolvedTopic] = React.useState(node.zenohTopic);

    const activeSubId = React.useMemo(() => {
        for (const [id, sub] of subscriptions.entries()) {
            if (sub.protoType === node.protoType) return id;
        }
        return null;
    }, [subscriptions, node.protoType]);

    const isSubscribed = activeSubId !== null;

    return (
        <div className='zdbg-subscribe-view'>
            <div className='zdbg-subscribe-controls'>
                <TopicInput node={node} onTopicResolved={setResolvedTopic} />
                <div className='zdbg-subscribe-actions'>
                    <span className='zdbg-proto-label'>Proto: {node.protoType}</span>
                    {isSubscribed ? (
                        <button className='zdbg-btn zdbg-btn-danger' onClick={() => onUnsubscribe(activeSubId!)}>
                            <span className='codicon codicon-debug-stop' /> 停止
                        </button>
                    ) : (
                        <button className='zdbg-btn zdbg-btn-primary' onClick={() => onSubscribe(resolvedTopic, node.protoType)}>
                            <span className='codicon codicon-debug-start' /> 订阅
                        </button>
                    )}
                </div>
            </div>

            <div className='zdbg-message-list'>
                {messages.length === 0 ? (
                    <div className='zdbg-empty'>
                        {isSubscribed ? '等待消息...' : '点击"订阅"开始接收'}
                    </div>
                ) : (
                    messages.map((msg, i) => (
                        <MessageEntry key={`${msg.timestamp}-${i}`} msg={msg} index={messages.length - i} />
                    ))
                )}
            </div>
        </div>
    );
};

const MessageEntry: React.FC<{ msg: DebugMessage; index: number }> = ({ msg, index }) => {
    const [expanded, setExpanded] = React.useState(true);
    const time = new Date(msg.timestamp);
    const timeStr = `${time.getHours().toString().padStart(2, '0')}:${time.getMinutes().toString().padStart(2, '0')}:${time.getSeconds().toString().padStart(2, '0')}.${time.getMilliseconds().toString().padStart(3, '0')}`;

    const hasError = msg.decoded && '_error' in msg.decoded;

    return (
        <div className={`zdbg-message-entry ${hasError ? 'error' : ''}`}>
            <div className='zdbg-message-header' onClick={() => setExpanded(!expanded)}>
                <span className={`codicon codicon-chevron-${expanded ? 'down' : 'right'}`} />
                <span className='zdbg-msg-index'>#{index}</span>
                <span className='zdbg-msg-time'>{timeStr}</span>
                <span className='zdbg-msg-topic'>{msg.topic}</span>
                <span className='zdbg-msg-size'>({msg.rawSize}B)</span>
            </div>
            {expanded && (
                <pre className='zdbg-message-body'>
                    {JSON.stringify(msg.decoded, null, 2)}
                </pre>
            )}
        </div>
    );
};
