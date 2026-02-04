import * as React from 'react';
import { injectable, inject, postConstruct } from '@theia/core/shared/inversify';
import { ReactWidget } from '@theia/core/lib/browser/widgets/react-widget';
import { Message } from '@theia/core/lib/browser/widgets/widget';
import { NODE_PANEL_ID, NODE_PANEL_LABEL, NodeInfo } from '../common/protocol';
import { NodeList } from './node-list';
import { NodePanelService } from './node-panel-service';

import './style.css';

@injectable()
export class NodePanelWidget extends ReactWidget {
    static readonly ID = NODE_PANEL_ID;
    static readonly LABEL = NODE_PANEL_LABEL;

    @inject(NodePanelService)
    protected readonly nodePanelService: NodePanelService;

    protected nodes: NodeInfo[] = [];
    protected selectedNodeId?: string;
    protected refreshTimer?: NodeJS.Timeout;

    @postConstruct()
    protected init(): void {
        this.id = NodePanelWidget.ID;
        this.title.label = NodePanelWidget.LABEL;
        this.title.caption = NodePanelWidget.LABEL;
        this.title.closable = true;
        this.title.iconClass = 'codicon codicon-server';
        
        // 订阅节点变化事件
        this.nodePanelService.onNodesChanged(nodes => {
            this.nodes = nodes;
            this.update();
        });

        // 初始加载节点
        this.refreshNodes();
        
        // 定时刷新（更新心跳时间显示）
        this.refreshTimer = setInterval(() => {
            this.update();
        }, 5000);

        this.update();
    }

    protected onActivateRequest(msg: Message): void {
        super.onActivateRequest(msg);
        this.node.focus();
    }

    dispose(): void {
        if (this.refreshTimer) {
            clearInterval(this.refreshTimer);
        }
        super.dispose();
    }

    protected async refreshNodes(): Promise<void> {
        this.nodes = await this.nodePanelService.getAllNodes();
        this.update();
    }

    protected handleSelectNode = (node: NodeInfo): void => {
        this.selectedNodeId = node.nodeId;
        this.update();
    };

    protected render(): React.ReactNode {
        const onlineCount = this.nodes.filter(n => n.online).length;
        const totalCount = this.nodes.length;

        return (
            <div className="node-panel">
                <div className="node-panel-header">
                    <h3>在线节点</h3>
                    <span className="node-count">
                        {onlineCount}/{totalCount} 个节点
                    </span>
                </div>
                <NodeList 
                    nodes={this.nodes}
                    selectedNodeId={this.selectedNodeId}
                    onSelectNode={this.handleSelectNode}
                />
            </div>
        );
    }
}
