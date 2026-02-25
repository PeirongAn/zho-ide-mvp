import * as React from 'react';
import { injectable, inject, postConstruct } from '@theia/core/shared/inversify';
import { ReactWidget } from '@theia/core/lib/browser/widgets/react-widget';
import { Message } from '@theia/core/lib/browser/widgets/widget';
import { NODE_PANEL_ID, NODE_PANEL_LABEL, NodeInfo, EntityMeta, EntityCategory, SwimLaneEntry, ApprovalStatus, nodeToEntityMeta, HistorySnapshot } from '../common/protocol';
import { SwimLaneView } from './swimlane-view';
import { TaskInputBar } from './task-input-bar';
import { NodePanelService } from './node-panel-service';

import './style.css';

@injectable()
export class NodePanelWidget extends ReactWidget {
    static readonly ID = NODE_PANEL_ID;
    static readonly LABEL = NODE_PANEL_LABEL;

    @inject(NodePanelService)
    protected readonly nodePanelService: NodePanelService;

    protected nodes: NodeInfo[] = [];
    protected entries: SwimLaneEntry[] = [];
    protected pendingInputText = '';
    protected lastPathPlanEntityId?: string;
    protected lastPathPlanWaypoints?: { x: number; y: number; z: number }[];

    protected previousStates = new Map<string, string>();
    private entrySeq = 0;

    protected rewindTimestamp?: number;
    protected rewindSnapshot?: HistorySnapshot;
    protected selectedEntryId?: string;

    protected focusedEntityCategory?: EntityCategory;

    @postConstruct()
    protected init(): void {
        this.id = NodePanelWidget.ID;
        this.title.label = NodePanelWidget.LABEL;
        this.title.caption = NodePanelWidget.LABEL;
        this.title.closable = true;
        this.title.iconClass = 'codicon codicon-layout';

        this.nodePanelService.onNodesChanged(nodes => {
            this.nodes = nodes;
            this.detectStateChanges(nodes);
            this.update();
        });

        this.nodePanelService.onPathPlanResult(result => {
            this.handlePathPlanResult(result);
        });

        this.nodePanelService.onEntityEvent(event => {
            this.handleEntityEvent(event);
        });

        this.nodePanelService.onWorkflowStatus(status => {
            this.handleWorkflowStatus(status);
        });

        this.nodePanelService.onWorkflowAutomationEvent(event => {
            this.handleAutomationEvent(event);
        });

        this.nodePanelService.onHumanAction(action => {
            this.handleHumanAction(action);
        });

        this.refreshNodes();
    }

    protected onActivateRequest(msg: Message): void {
        super.onActivateRequest(msg);
        this.node.focus();
    }

    protected async refreshNodes(): Promise<void> {
        this.nodes = await this.nodePanelService.getAllNodes();
        this.update();
    }

    protected detectStateChanges(nodes: NodeInfo[]): void {
        let hasChange = false;
        for (const node of nodes) {
            if (!node.online) continue;
            const currentState = node.entityState || 'IDLE';
            const prevState = this.previousStates.get(node.nodeId);

            if (prevState !== undefined && prevState !== currentState) {
                const category: EntityCategory = node.category || 'object';
                const displayName = node.displayName || node.nodeId;
                const entry: SwimLaneEntry = {
                    id: `state-${node.nodeId}-${Date.now()}-${this.entrySeq++}`,
                    entityId: node.nodeId,
                    category,
                    timestamp: Date.now(),
                    description: `${displayName}: ${prevState} → ${currentState}`,
                    source: 'system',
                    eventType: 'state_change',
                };
                this.entries = [...this.entries, entry];
                hasChange = true;
            }
            this.previousStates.set(node.nodeId, currentState);
        }

        if (hasChange) {
            this.nodePanelService.historyStore.recordSnapshot(nodes);
        }
    }

    protected handleEntityEvent = (event: any): void => {
        if (!event?.entityId || !event?.eventType) return;

        const node = this.nodes.find(n => n.nodeId === event.entityId);
        const category: EntityCategory = node?.category || 'machine';
        const displayName = node?.displayName || event.entityId;

        let description: string;
        switch (event.eventType) {
            case 'waypoint_reached':
                description = `${displayName} 到达路径点 ${event.data?.index ?? '?'}/${event.data?.total ?? '?'}`;
                break;
            case 'path_complete':
                description = `${displayName} 路径执行完成`;
                break;
            case 'stuck':
                description = `${displayName} 卡住`;
                break;
            default:
                description = `${displayName}: ${event.eventType}`;
        }

        const entry: SwimLaneEntry = {
            id: `event-${event.entityId}-${Date.now()}-${this.entrySeq++}`,
            entityId: event.entityId,
            category,
            timestamp: event.timestamp || Date.now(),
            description,
            source: 'event',
            eventType: event.eventType,
        };
        this.entries = [...this.entries, entry];
        this.nodePanelService.historyStore.recordSnapshot(this.nodes);
        this.update();
    };

    protected handlePathPlanResult = (result: any): void => {
        if (result.status === 'success' && result.waypoints?.length >= 2) {
            const start = result.waypoints[0];
            const end = result.waypoints[result.waypoints.length - 1];
            const entityId = result.entityId || this.lastPathPlanEntityId || 'unknown';
            const node = this.nodes.find(n => n.nodeId === entityId);
            const displayName = node?.displayName || entityId;
            const desc = `${displayName} 从 (${start.x?.toFixed(0)}, ${start.y?.toFixed(0)}) 移动到 (${end.x?.toFixed(0)}, ${end.y?.toFixed(0)})，${result.waypoints.length} 个路径点`;
            this.pendingInputText = desc;
            this.lastPathPlanEntityId = entityId;
            this.lastPathPlanWaypoints = result.waypoints;
        } else {
            this.pendingInputText = `路径规划${result.status === 'failed' ? '失败' : '结果'}: ${result.status}`;
            this.lastPathPlanWaypoints = undefined;
        }
        this.update();
    };

    protected handleWorkflowStatus = (status: any): void => {
        if (!status?.executionId) return;

        // Map workflow status to approval status for timeline
        let approvalStatus: ApprovalStatus | undefined;
        switch (status.status) {
            case 'pending_approval': approvalStatus = 'pending'; break;
            case 'approved': case 'executing': approvalStatus = status.approvedBy === 'auto' ? 'auto_approved' : 'approved'; break;
            case 'rejected': approvalStatus = 'rejected'; break;
            case 'completed': approvalStatus = status.approvedBy === 'auto' ? 'auto_approved' : 'approved'; break;
        }

        // Create or update timeline entry for this execution
        const existingIdx = this.entries.findIndex(
            e => e.workflowExecutionId === status.executionId
        );

        const node = this.nodes.find(n => n.nodeId === status.entityId);
        const displayName = node?.displayName || status.entityId;
        const category: EntityCategory = status.entityCategory || node?.category || 'machine';

        const statusLabels: Record<string, string> = {
            'pending_approval': '待审批',
            'approved': '已批准',
            'executing': '执行中',
            'completed': '已完成',
            'failed': '失败',
            'rejected': '已拒绝',
        };

        const desc = `[${status.workflowName}] ${displayName} - ${statusLabels[status.status] || status.status}`;

        if (existingIdx >= 0) {
            const updated = { ...this.entries[existingIdx], description: desc, approvalStatus };
            this.entries = [
                ...this.entries.slice(0, existingIdx),
                updated,
                ...this.entries.slice(existingIdx + 1),
            ];
        } else {
            const entry: SwimLaneEntry = {
                id: `wf-${status.executionId}-${this.entrySeq++}`,
                entityId: status.entityId || 'unknown',
                category,
                timestamp: Date.now(),
                description: desc,
                source: 'workflow',
                approvalStatus,
                workflowExecutionId: status.executionId,
            };
            this.entries = [...this.entries, entry];
        }

        this.update();
    };

    protected handleAutomationEvent = (event: any): void => {
        if (!event?.type) return;

        let desc: string;
        const category: EntityCategory = 'machine';
        if (event.type === 'graduated') {
            desc = `${event.workflowName} 已毕业为自动执行模式 (连续成功达标)`;
        } else if (event.type === 'demoted') {
            desc = `${event.workflowName} 已降级为人工审批模式 (执行失败)`;
        } else {
            return;
        }

        const entry: SwimLaneEntry = {
            id: `auto-${Date.now()}-${this.entrySeq++}`,
            entityId: event.execution?.entityId || 'system',
            category,
            timestamp: Date.now(),
            description: desc,
            source: 'system',
            eventType: event.type,
        };
        this.entries = [...this.entries, entry];
        this.nodePanelService.requestWorkflows();
        this.update();
    };

    protected handleHumanAction = (action: { action: string; entityId?: string; detail?: string }): void => {
        const entry: SwimLaneEntry = {
            id: `human-${Date.now()}-${this.entrySeq++}`,
            entityId: action.entityId || 'operator',
            category: 'human',
            timestamp: Date.now(),
            description: action.detail || action.action,
            source: 'manual',
            eventType: action.action,
        };
        this.entries = [...this.entries, entry];
        this.nodePanelService.historyStore.recordSnapshot(this.nodes);
        this.update();
    };

    protected handleTextChange = (text: string): void => {
        this.pendingInputText = text;
        this.update();
    };

    protected handleConvert = (): void => {
        const text = this.pendingInputText.trim();
        if (!text) return;

        const entityId = this.lastPathPlanEntityId;
        const node = entityId ? this.nodes.find(n => n.nodeId === entityId) : undefined;
        const category: EntityCategory = node?.category || 'machine';

        console.log(`[NodePanel] Convert clicked: entityId=${entityId}, waypoints=${this.lastPathPlanWaypoints?.length}`);

        if (entityId && this.lastPathPlanWaypoints && this.lastPathPlanWaypoints.length >= 2) {
            this.nodePanelService.executePath(entityId, this.lastPathPlanWaypoints);
        } else {
            console.warn(`[NodePanel] Cannot execute: entityId=${entityId}, waypoints=${this.lastPathPlanWaypoints?.length}`);
        }

        const entry: SwimLaneEntry = {
            id: `entry-${Date.now()}-${this.entrySeq++}`,
            entityId: entityId || 'unknown',
            category,
            timestamp: Date.now(),
            description: text,
            source: entityId ? 'path_planning' : 'manual',
        };

        this.entries = [...this.entries, entry];
        this.nodePanelService.historyStore.recordSnapshot(this.nodes);
        this.pendingInputText = '';
        this.lastPathPlanEntityId = undefined;
        this.lastPathPlanWaypoints = undefined;
        this.update();
    };

    protected handleFocusEntity = (entityId: string): void => {
        this.nodePanelService.focusEntity(entityId);
        const node = this.nodes.find(n => n.nodeId === entityId);
        this.focusedEntityCategory = node?.category;
        if (node?.category) {
            this.nodePanelService.requestWorkflows(node.category);
        }
        this.update();
    };

    protected handleEntryClick = (entry: SwimLaneEntry): void => {
        this.selectedEntryId = entry.id;
        this.rewindTimestamp = entry.timestamp;
        this.rewindSnapshot = this.nodePanelService.historyStore.getSnapshotAt(entry.timestamp) || undefined;
        this.nodePanelService.setRewindState({
            timestamp: entry.timestamp,
            snapshot: this.rewindSnapshot,
        });
        this.update();
    };

    protected handleExitRewind = (): void => {
        this.rewindTimestamp = undefined;
        this.rewindSnapshot = undefined;
        this.selectedEntryId = undefined;
        this.nodePanelService.setRewindState(null);
        this.update();
    };

    protected render(): React.ReactNode {
        let entities: EntityMeta[];

        if (this.rewindSnapshot) {
            entities = [];
            this.rewindSnapshot.entities.forEach(ent => {
                entities.push({
                    id: ent.entityId,
                    name: ent.displayName,
                    category: ent.category,
                    position: ent.pose ? { x: ent.pose.x, y: ent.pose.y, z: ent.pose.z } : undefined,
                    state: ent.state,
                });
            });
        } else {
            entities = this.nodes
                .filter(n => n.online)
                .map(nodeToEntityMeta)
                .filter((e): e is EntityMeta => e !== null);
        }

        return (
            <div className="node-panel">
                <SwimLaneView
                    entities={entities}
                    entries={this.entries}
                    onFocusEntity={this.handleFocusEntity}
                    onEntryClick={this.handleEntryClick}
                    selectedEntryId={this.selectedEntryId}
                    rewindTimestamp={this.rewindTimestamp}
                    onExitRewind={this.handleExitRewind}
                />
                <TaskInputBar
                    pendingText={this.pendingInputText}
                    onTextChange={this.handleTextChange}
                    onConvert={this.handleConvert}
                    entityCategory={this.focusedEntityCategory}
                />
            </div>
        );
    }
}
