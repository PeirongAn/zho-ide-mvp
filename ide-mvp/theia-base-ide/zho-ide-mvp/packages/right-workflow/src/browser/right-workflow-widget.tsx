import { injectable, inject, postConstruct } from '@theia/core/shared/inversify';
import { ReactWidget } from '@theia/core/lib/browser/widgets/react-widget';
import { Message } from '@theia/core/lib/browser/widgets/widget';
import { Disposable } from '@theia/core/lib/common';
import * as React from 'react';
import {
    RightWorkflowConstants,
    WorkflowNodeEvent,
    WorkflowInterrupt,
    WorkflowCompleteEvent,
    WorkflowNodeState,
    WorkflowPanelPhase,
} from '../common/protocol';
import { NodePanelService } from 'zho-node-panel/lib/browser/node-panel-service';

import './style.css';

@injectable()
export class RightWorkflowWidget extends ReactWidget {

    static readonly ID = RightWorkflowConstants.WIDGET_ID;
    static readonly LABEL = RightWorkflowConstants.WIDGET_LABEL;

    @inject(NodePanelService)
    protected readonly nodePanelService!: NodePanelService;

    protected phase: WorkflowPanelPhase = 'idle';
    protected executionId?: string;
    protected workflowName?: string;
    protected entityDisplayName?: string;
    protected nodes: WorkflowNodeState[] = [];
    protected interruptData?: any;
    protected completionOutput?: any;
    protected rejectReason = '';

    protected disposables: Disposable[] = [];

    @postConstruct()
    protected init(): void {
        this.id = RightWorkflowWidget.ID;
        this.title.label = RightWorkflowWidget.LABEL;
        this.title.caption = RightWorkflowWidget.LABEL;
        this.title.closable = false;
        this.title.iconClass = 'codicon codicon-tasklist';
        this.addClass('right-workflow-widget');

        this.disposables.push(
            this.nodePanelService.onWorkflowNode(e => this.handleNodeEvent(e)),
            this.nodePanelService.onWorkflowInterrupt(e => this.handleInterrupt(e)),
            this.nodePanelService.onWorkflowComplete(e => this.handleComplete(e)),
        );
        this.update();
    }

    protected onActivateRequest(msg: Message): void {
        super.onActivateRequest(msg);
        this.update();
    }

    protected handleNodeEvent(event: WorkflowNodeEvent): void {
        if (this.phase === 'idle' || this.phase === 'completed' || this.phase === 'failed' || this.executionId !== event.executionId) {
            this.phase = 'running';
            this.executionId = event.executionId;
            this.nodes = [];
            this.interruptData = undefined;
            this.completionOutput = undefined;
        }

        if (event.workflowName) {
            this.workflowName = event.workflowName;
        }
        if (event.entityDisplayName) {
            this.entityDisplayName = event.entityDisplayName;
        }

        const existing = this.nodes.find(n => n.nodeId === event.nodeId);
        if (existing) {
            existing.status = event.status;
            if (event.output) existing.output = event.output;
        } else {
            this.nodes.push({
                nodeId: event.nodeId,
                nodeName: event.nodeName,
                status: event.status,
                output: event.output,
            });
        }
        this.update();
    }

    protected handleInterrupt(event: WorkflowInterrupt): void {
        this.phase = 'interrupt';
        this.executionId = event.executionId;
        this.workflowName = event.workflowName;
        this.entityDisplayName = event.entityDisplayName;
        this.interruptData = event.interruptData;
        this.rejectReason = '';
        this.update();
    }

    protected handleComplete(event: WorkflowCompleteEvent): void {
        this.phase = event.status === 'completed' ? 'completed' : 'failed';
        this.completionOutput = event.output;
        this.update();
    }

    protected handleApprove = (): void => {
        if (this.executionId) {
            this.nodePanelService.sendWorkflowDecision(this.executionId, 'APPROVE');
            this.phase = 'running';
            this.interruptData = undefined;
            this.update();
        }
    };

    protected handleReject = (): void => {
        if (this.executionId) {
            this.nodePanelService.sendWorkflowDecision(this.executionId, 'REJECT', this.rejectReason || undefined);
            this.phase = 'running';
            this.interruptData = undefined;
            this.update();
        }
    };

    protected handleReset = (): void => {
        this.phase = 'idle';
        this.executionId = undefined;
        this.workflowName = undefined;
        this.entityDisplayName = undefined;
        this.nodes = [];
        this.interruptData = undefined;
        this.completionOutput = undefined;
        this.rejectReason = '';
        this.update();
    };

    protected render(): React.ReactNode {
        return (
            <div className='wf-panel'>
                <div className='wf-header'>
                    <span className='wf-header-icon codicon codicon-tasklist' />
                    <span className='wf-header-title'>任务编排</span>
                    {this.phase !== 'idle' && (
                        <span className='wf-header-badge' data-phase={this.phase}>
                            {this.phaseLabel()}
                        </span>
                    )}
                </div>
                <div className='wf-body'>
                    {this.renderContent()}
                </div>
            </div>
        );
    }

    protected phaseLabel(): string {
        switch (this.phase) {
            case 'running': return '执行中';
            case 'interrupt': return '待审批';
            case 'completed': return '已完成';
            case 'failed': return '失败';
            default: return '';
        }
    }

    protected renderContent(): React.ReactNode {
        if (this.phase === 'idle') {
            return this.renderIdle();
        }
        return (
            <>
                {this.renderNodeList()}
                {this.phase === 'interrupt' && this.renderInterruptPanel()}
                {(this.phase === 'completed' || this.phase === 'failed') && this.renderCompletionPanel()}
            </>
        );
    }

    protected renderIdle(): React.ReactNode {
        return (
            <div className='wf-idle'>
                <span className='wf-idle-icon codicon codicon-debug-start' />
                <span className='wf-idle-text'>等待任务...</span>
                <span className='wf-idle-hint'>在小地图上点击目标点开始路径规划</span>
            </div>
        );
    }

    protected renderNodeList(): React.ReactNode {
        return (
            <div className='wf-node-list'>
                {this.workflowName && (
                    <div className='wf-exec-info'>
                        <span className='wf-exec-name'>{this.workflowName}</span>
                        {this.entityDisplayName && (
                            <span className='wf-exec-entity'>{this.entityDisplayName}</span>
                        )}
                    </div>
                )}
                {this.nodes.map((node, i) => (
                    <div key={node.nodeId} className={`wf-node-item ${node.status}`}>
                        <span className='wf-node-indicator'>
                            {this.nodeIcon(node.status)}
                        </span>
                        <span className='wf-node-name'>{node.nodeName}</span>
                        <span className='wf-node-status'>{this.nodeStatusLabel(node.status)}</span>
                    </div>
                ))}
            </div>
        );
    }

    protected nodeIcon(status: string): string {
        switch (status) {
            case 'completed': return '●';
            case 'started': return '◉';
            case 'failed': return '✗';
            default: return '○';
        }
    }

    protected nodeStatusLabel(status: string): string {
        switch (status) {
            case 'completed': return '完成';
            case 'started': return '执行中';
            case 'failed': return '失败';
            default: return '待执行';
        }
    }

    protected renderInterruptPanel(): React.ReactNode {
        const data = this.interruptData || {};
        return (
            <div className='wf-interrupt-panel'>
                <div className='wf-interrupt-header'>
                    <span className='wf-interrupt-icon codicon codicon-shield' />
                    <span className='wf-interrupt-title'>审批决策</span>
                </div>
                <div className='wf-interrupt-body'>
                    {this.renderInterruptData(data)}
                </div>
                <div className='wf-interrupt-reason'>
                    <input
                        type='text'
                        className='wf-reason-input'
                        placeholder='拒绝理由（可选）'
                        value={this.rejectReason}
                        onChange={e => { this.rejectReason = e.target.value; this.update(); }}
                    />
                </div>
                <div className='wf-interrupt-actions'>
                    <button className='wf-btn wf-btn-approve' onClick={this.handleApprove}>
                        批准
                    </button>
                    <button className='wf-btn wf-btn-reject' onClick={this.handleReject}>
                        拒绝
                    </button>
                </div>
            </div>
        );
    }

    protected renderInterruptData(data: any): React.ReactNode {
        if (!data || typeof data !== 'object') {
            return <div className='wf-data-row'>无附加数据</div>;
        }

        const { waypoints, ...meta } = data;
        const metaEntries = Object.entries(meta);

        return (
            <div className='wf-data-grid'>
                {metaEntries.map(([key, value]) => (
                    <div key={key} className='wf-data-row'>
                        <span className='wf-data-key'>{key}</span>
                        <span className='wf-data-value'>
                            {typeof value === 'object' ? JSON.stringify(value) : String(value)}
                        </span>
                    </div>
                ))}
                {waypoints && Array.isArray(waypoints) && waypoints.length > 0 && (
                    <div className='wf-waypoint-preview'>
                        <div className='wf-waypoint-header'>
                            <span className='codicon codicon-debug-stackframe-dot' />
                            <span>路径预览 ({waypoints.length} 个点)</span>
                        </div>
                        <div className='wf-waypoint-list'>
                            {waypoints.map((wp: any, i: number) => (
                                <div key={i} className='wf-waypoint-item'>
                                    <span className='wf-wp-index'>{i + 1}</span>
                                    <span className='wf-wp-coord'>
                                        ({this.fmtN(wp.x)}, {this.fmtN(wp.y)}, {this.fmtN(wp.z)})
                                    </span>
                                </div>
                            ))}
                        </div>
                    </div>
                )}
            </div>
        );
    }

    private fmtN(v: any): string {
        const n = Number(v);
        return isNaN(n) ? String(v ?? '') : n.toFixed(0);
    }

    protected renderCompletionPanel(): React.ReactNode {
        const isSuccess = this.phase === 'completed';
        const output = this.completionOutput;
        return (
            <div className={`wf-completion ${isSuccess ? 'success' : 'error'}`}>
                <span className={`wf-completion-icon codicon ${isSuccess ? 'codicon-check' : 'codicon-error'}`} />
                <span className='wf-completion-text'>
                    {isSuccess ? '路径已发送' : '任务失败'}
                </span>
                {output && (
                    <span className='wf-completion-detail'>
                        {output.waypointCount != null
                            ? `${output.waypointCount} 个路径点已下发`
                            : output.message || output.error || ''}
                    </span>
                )}
                <button className='wf-btn wf-btn-reset' onClick={this.handleReset}>
                    清除
                </button>
            </div>
        );
    }

    dispose(): void {
        this.disposables.forEach(d => d.dispose());
        this.disposables = [];
        super.dispose();
    }
}
