import * as React from 'react';
import { injectable, inject, postConstruct } from '@theia/core/shared/inversify';
import { ReactWidget } from '@theia/core/lib/browser/widgets/react-widget';
import { Message } from '@theia/core/lib/browser/widgets/widget';
import { Disposable, Emitter } from '@theia/core/lib/common';
import {
    ZENOH_DEBUGGER_WIDGET_ID,
    ZENOH_DEBUGGER_WIDGET_LABEL,
    ZenohDebuggerService,
    ManifestData,
    ManifestNode,
    DebugMessage,
} from '../common/protocol';
import { ZenohDebuggerMessageEmitter } from '../common/protocol';
import { NodeSelector } from './components/NodeSelector';
import { SubscribeView } from './components/SubscribeView';
import { PublishForm } from './components/PublishForm';
interface WidgetState {
    manifest: ManifestData | null;
    selectedNode: ManifestNode | null;
    activeTab: 'subscribe' | 'publish';
    zenohConnected: boolean;
    subscriptions: Map<string, { topic: string; protoType: string }>;
    messages: DebugMessage[];
    statusText: string;
}

@injectable()
export class ZenohDebuggerWidget extends ReactWidget {
    static readonly ID = ZENOH_DEBUGGER_WIDGET_ID;
    static readonly LABEL = ZENOH_DEBUGGER_WIDGET_LABEL;

    @inject(ZenohDebuggerService)
    protected readonly debugService!: ZenohDebuggerService;

    @inject(ZenohDebuggerMessageEmitter)
    protected readonly messageEmitter!: Emitter<DebugMessage>;

    protected state: WidgetState = {
        manifest: null,
        selectedNode: null,
        activeTab: 'subscribe',
        zenohConnected: false,
        subscriptions: new Map(),
        messages: [],
        statusText: '初始化...',
    };

    protected disposables: Disposable[] = [];
    private maxMessages = 200;

    @postConstruct()
    protected init(): void {
        this.id = ZenohDebuggerWidget.ID;
        this.title.label = ZenohDebuggerWidget.LABEL;
        this.title.caption = ZenohDebuggerWidget.LABEL;
        this.title.closable = true;
        this.title.iconClass = 'codicon codicon-debug-alt';
        this.addClass('zenoh-debugger-widget');

        this.loadManifest();
        this.checkConnection();

        const d = this.messageEmitter.event((msg: DebugMessage) => {
            this.state.messages = [msg, ...this.state.messages].slice(0, this.maxMessages);
            this.update();
        });
        this.disposables.push(d);

        this.update();
    }

    private async loadManifest(): Promise<void> {
        try {
            const manifest = await this.debugService.getManifest();
            this.state.manifest = manifest;
            this.state.statusText = `已加载 ${manifest.nodeCount} 个节点`;
            this.update();
        } catch (err: any) {
            this.state.statusText = `加载 manifest 失败: ${err?.message}`;
            this.update();
        }
    }

    private async checkConnection(): Promise<void> {
        try {
            const status = await this.debugService.getConnectionStatus();
            this.state.zenohConnected = status.zenohConnected;
            this.update();
        } catch {
            this.state.zenohConnected = false;
            this.update();
        }
    }

    protected onActivateRequest(msg: Message): void {
        super.onActivateRequest(msg);
        this.checkConnection();
        this.update();
    }

    private handleSelectNode = (node: ManifestNode) => {
        this.state.selectedNode = node;
        this.update();
    };

    private handleSubscribe = async (topic: string, protoType: string) => {
        try {
            const { subscriptionId } = await this.debugService.subscribe(topic, protoType);
            this.state.subscriptions.set(subscriptionId, { topic, protoType });
            this.state.statusText = `已订阅 ${topic}`;
            this.update();
        } catch (err: any) {
            this.state.statusText = `订阅失败: ${err?.message}`;
            this.update();
        }
    };

    private handleUnsubscribe = async (subscriptionId: string) => {
        try {
            await this.debugService.unsubscribe(subscriptionId);
            this.state.subscriptions.delete(subscriptionId);
            this.state.statusText = '已取消订阅';
            this.update();
        } catch (err: any) {
            this.state.statusText = `取消订阅失败: ${err?.message}`;
            this.update();
        }
    };

    private handlePublish = async (topic: string, protoType: string, payload: Record<string, unknown>) => {
        try {
            const result = await this.debugService.publish(topic, protoType, payload);
            if (result.success) {
                this.state.statusText = `发送成功 (${result.bytes}B)`;
            } else {
                this.state.statusText = `发送失败: ${result.error}`;
            }
            this.update();
        } catch (err: any) {
            this.state.statusText = `发送异常: ${err?.message}`;
            this.update();
        }
    };

    private handleClearMessages = () => {
        this.state.messages = [];
        this.update();
    };

    protected render(): React.ReactNode {
        const { manifest, selectedNode, activeTab, zenohConnected, subscriptions, messages, statusText } = this.state;

        return (
            <div className='zdbg-root'>
                <div className='zdbg-body'>
                    <div className='zdbg-sidebar'>
                        <div className='zdbg-sidebar-title'>节点列表</div>
                        <NodeSelector
                            manifest={manifest}
                            selectedNode={selectedNode}
                            onSelect={this.handleSelectNode}
                        />
                    </div>

                    <div className='zdbg-main'>
                        {selectedNode ? this.renderNodePanel(selectedNode, activeTab, messages) : (
                            <div className='zdbg-placeholder'>
                                <span className='codicon codicon-debug-alt' style={{ fontSize: 48, opacity: 0.3 }} />
                                <p>选择左侧节点开始调试</p>
                            </div>
                        )}
                    </div>
                </div>

                <div className='zdbg-statusbar'>
                    <span className={`zdbg-status-dot ${zenohConnected ? 'connected' : 'disconnected'}`} />
                    <span>Zenoh: {zenohConnected ? '已连接' : '未连接'}</span>
                    <span className='zdbg-status-sep'>|</span>
                    <span>活跃订阅: {subscriptions.size}</span>
                    <span className='zdbg-status-sep'>|</span>
                    <span>消息: {messages.length}</span>
                    <span className='zdbg-status-sep'>|</span>
                    <span>{statusText}</span>
                </div>
            </div>
        );
    }

    private renderNodePanel(node: ManifestNode, activeTab: string, messages: DebugMessage[]): React.ReactNode {
        return (
            <div className='zdbg-node-panel'>
                <div className='zdbg-node-header'>
                    <span className='zdbg-node-name'>{node.messageName}</span>
                    <span className='zdbg-node-source'>{node.source}</span>
                    {node.description && <span className='zdbg-node-desc'>{node.description}</span>}
                </div>

                <div className='zdbg-tabs'>
                    <button
                        className={`zdbg-tab ${activeTab === 'subscribe' ? 'active' : ''}`}
                        onClick={() => { this.state.activeTab = 'subscribe'; this.update(); }}
                    >
                        订阅
                    </button>
                    <button
                        className={`zdbg-tab ${activeTab === 'publish' ? 'active' : ''}`}
                        onClick={() => { this.state.activeTab = 'publish'; this.update(); }}
                    >
                        发布
                    </button>
                    {activeTab === 'subscribe' && messages.length > 0 && (
                        <button className='zdbg-tab-action' onClick={this.handleClearMessages}>清空</button>
                    )}
                </div>

                <div className='zdbg-tab-content'>
                    {activeTab === 'subscribe' ? (
                        <SubscribeView
                            node={node}
                            messages={messages.filter(m => m.protoType === node.protoType)}
                            subscriptions={this.state.subscriptions}
                            onSubscribe={this.handleSubscribe}
                            onUnsubscribe={this.handleUnsubscribe}
                        />
                    ) : (
                        <PublishForm
                            node={node}
                            onPublish={this.handlePublish}
                        />
                    )}
                </div>
            </div>
        );
    }

    dispose(): void {
        for (const [id] of this.state.subscriptions) {
            this.debugService.unsubscribe(id).catch(() => {});
        }
        this.disposables.forEach(d => d.dispose());
        this.disposables = [];
        super.dispose();
    }
}
