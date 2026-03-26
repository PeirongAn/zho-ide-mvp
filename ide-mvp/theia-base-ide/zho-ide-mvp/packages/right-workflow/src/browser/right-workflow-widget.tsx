import { injectable, inject, postConstruct } from '@theia/core/shared/inversify';
import { ReactWidget } from '@theia/core/lib/browser/widgets/react-widget';
import { Message } from '@theia/core/lib/browser/widgets/widget';
import { ExtractableWidget } from '@theia/core/lib/browser/widgets';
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
import { isSpatialDirective, isBTReviewDirective } from 'zho-node-panel/lib/browser/operator-directive-card';
import type { TaskContext, TaskContextEvent } from 'zho-core/lib/common/task-context';
import { WorkflowDesigner } from './designer/workflow-designer';
import type { WorkflowDefinition } from './designer/workflow-schema';
import { type BehaviorTree, normalizeBehaviorTree, extractWaypointListFromBtParams } from './bt/bt-schema';
import type { BTTickSnapshot } from './bt/bt-view';
import type { GanttData } from './profiler/gantt-chart';
import type { BottleneckData } from './profiler/bottleneck-panel';

const LazyGanttChart = React.lazy(() => import('./profiler/gantt-chart').then(m => ({ default: m.GanttChart })));
const LazyBottleneckPanel = React.lazy(() => import('./profiler/bottleneck-panel').then(m => ({ default: m.BottleneckPanel })));

const LazyBTView = React.lazy(() => import('./bt/bt-view').then(m => ({ default: m.BTView })));
const LazyTaskQueuePanel = React.lazy(() => import('./task-queue/task-queue-panel').then(m => ({ default: m.TaskQueuePanel })));
const LazyEntityWorkerStatePanel = React.lazy(() => import('./task-queue/entity-worker-state-panel').then(m => ({ default: m.EntityWorkerStatePanel })));

import './style.css';
import './designer/designer-style.css';

/** Browser fetch target for HMTA pipeline import (hmta-service FastAPI). */
const HMTA_SERVICE_BASE_URL = 'http://127.0.0.1:8000';

@injectable()
export class RightWorkflowWidget extends ReactWidget implements ExtractableWidget {

    static readonly ID = RightWorkflowConstants.WIDGET_ID;
    static readonly LABEL = RightWorkflowConstants.WIDGET_LABEL;

    isExtractable: boolean = true;
    secondaryWindow: Window | undefined = undefined;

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

    protected taskContext?: TaskContext;
    protected taskContextId?: string;

    protected activeTab: 'design' | 'task' | 'profiler' = 'task';
    protected currentWorkflow?: WorkflowDefinition;
    protected savedWorkflows: WorkflowDefinition[] = [];
    protected catalogCollapsed = false;

    protected behaviorTree?: BehaviorTree;
    protected btGenerating = false;

    /** HMTA 最近一次生成的任务分解 + 分配追溯（第一阶段可观测性） */
    protected lastGenerationPlan?: {
        task_id?: string;
        task_plan?: any;
        allocation_trace?: any[];
        allocation_quality?: Record<string, unknown>;
    };

    /** py_trees tick snapshot for node status highlighting */
    protected btTickSnapshot: BTTickSnapshot | null = null;
    /** Pending human_directives from HMTA Service (queue — first = active) */
    protected pendingDirectives: any[] = [];
    /** The directive currently shown in the UI (head of queue). */
    protected get activeDirective(): any | null {
        return this.pendingDirectives[0] ?? null;
    }

    /** Live count of patrol points being selected on minimap (updated via picking events) */
    protected _livePatrolPointCount = 0;

    /** Task queue snapshot (generic HMTA mode) */
    protected taskQueueUpdate: import('./task-queue/task-queue-panel').TaskQueueUpdate | null = null;

    /** Profiler data */
    protected profilerGantt: GanttData | null = null;
    protected profilerBottlenecks: BottleneckData | null = null;
    /** Node highlighted by clicking a gantt bar or bottleneck row */
    protected highlightedNodeId: string | null = null;
    /** Entity highlighted for BT ↔ TaskQueue ↔ EntityWorkerStatePanel linkage */
    protected highlightedEntityId: string | null = null;

    /** Mission lifecycle tracking */
    protected missionStartedAt: number | null = null;
    protected missionObjective: string = '';
    protected missionSummary: any | null = null;
    private _missionTimer: any = null;

    protected catalogWorkflows: any[] = [];
    protected zenohConnected = false;
    protected agentSelectedWorkflow?: { workflowName: string; reason: string; timestamp: number };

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
            this.nodePanelService.onTaskContextEvent(e => this.handleTaskContextEvent(e)),
            this.nodePanelService.onTaskReset(() => this.handleLocalReset()),
            this.nodePanelService.onWorkflowDefinition(wf => this.handleWorkflowDefinition(wf)),
            this.nodePanelService.onPublishResult(result => this.handlePublishResult(result)),
            this.nodePanelService.onWorkflowCatalog(data => this.handleCatalogUpdate(data)),
            this.nodePanelService.onAgentWorkflowSelected(data => this.handleAgentSelection(data)),
            this.nodePanelService.onBTPlanResult(data => this.handleBTPlanResult(data)),
            this.nodePanelService.onBTNodeStatusUpdate(data => this.handleBTNodeStatusUpdate(data)),
            this.nodePanelService.onBTHumanGateReached(data => this.handleBTHumanGateReached(data)),
            this.nodePanelService.onBTApproved(data => this.handleBTApprovedEvent(data)),
            this.nodePanelService.onBTCompleted(data => this.handleBTCompleted(data)),
            this.nodePanelService.onSessionReset(() => this.handleSessionReset()),
            // ── HMTA Service new events ────────────────────────────────────────
            (this.nodePanelService as any).onBTTickSnapshot((snap: BTTickSnapshot) => {
                this.btTickSnapshot = snap;
                this.update();
            }),
            (this.nodePanelService as any).onHumanDirective((directive: any) => {
                this.pendingDirectives.push(directive);
                this.activeTab = 'task';
                if (this.pendingDirectives.length === 1 && isSpatialDirective(directive?.directive_type)) {
                    this.nodePanelService.startPatrolPointPicking();
                    console.log(`[RightWorkflow] spatial directive (${directive.directive_type}) received — activated minimap picking for entity: ${directive.entity_id}`);
                } else if (isBTReviewDirective(directive?.directive_type)) {
                    console.log(`[RightWorkflow] BT plan review directive received — showing in task tab`);
                }
                this.update();
            }),
            this.nodePanelService.onPatrolPointsSelected(points => {
                // If there's an active path_planning directive, submit waypoints as response
                if (this.activeDirective && isSpatialDirective(this.activeDirective.directive_type) && points.length > 0) {
                    const directiveId = this.activeDirective.directive_id;
                    console.log(`[RightWorkflow] Patrol points selected (${points.length} pts) — submitting waypoints for directive: ${directiveId}`);
                    this.handleHumanResponse({
                        directive_id: directiveId,
                        decision: 'submit_waypoints',
                        waypoints: points,
                    });
                }
            }),
            this.nodePanelService.onPatrolPointCountChanged((count: number) => {
                this._livePatrolPointCount = count;
                this.update();
            }),
            (this.nodePanelService as any).onProfilerGantt((data: GanttData) => {
                const isFirst = !this.profilerGantt;
                this.profilerGantt = data;
                if (isFirst) {
                    this.activeTab = 'profiler';
                }
                this.update();
            }),
            (this.nodePanelService as any).onProfilerBottlenecks((data: BottleneckData) => {
                this.profilerBottlenecks = data;
                this.update();
            }),
            (this.nodePanelService as any).onMissionStarted?.((data: any) => {
                if (!this.missionStartedAt) {
                    this.missionStartedAt = data.mission_started_at;
                    this.missionObjective = data.objective || '';
                    this.missionSummary = null;
                    if (this._missionTimer) clearInterval(this._missionTimer);
                    this._missionTimer = setInterval(() => this.update(), 1000);
                    this.update();
                }
            }),
            (this.nodePanelService as any).onMissionSummary?.((data: any) => {
                this.missionSummary = data;
                if (this._missionTimer) { clearInterval(this._missionTimer); this._missionTimer = null; }
                this.update();
            }),
            // ── Generic HMTA task queue ────────────────────────────────────────
            (this.nodePanelService as any).onTaskQueueUpdate?.((data: any) => {
                this.taskQueueUpdate = data;
                this.update();
            }) ?? { dispose: () => {} },
            // ── Hypergraph/intervention/edit acks ─────────────────────────────
            (this.nodePanelService as any).onInterventionAck?.((data: any) => {
                if (data?.success === false) {
                    console.warn('[RightWorkflow] Intervention rejected:', data.reason);
                }
                this.update();
            }) ?? { dispose: () => {} },
            (this.nodePanelService as any).onEditAck?.((data: any) => {
                if (data?.success === false) {
                    console.warn('[RightWorkflow] BT edit rejected:', data.reason);
                }
                // If edit resulted in a new BT, receive it
                if (data?.new_tree) {
                    const normalizedEdit = normalizeBehaviorTree(data.new_tree);
                    if (normalizedEdit) {
                        this.behaviorTree = normalizedEdit;
                        this.pushBTWaypointsToMinimap(normalizedEdit);
                    }
                }
                this.update();
            }) ?? { dispose: () => {} },
            (this.nodePanelService as any).onAllocationTrace?.((data: any) => {
                if (!Array.isArray(data)) return;
                this.lastGenerationPlan = {
                    ...this.lastGenerationPlan,
                    allocation_trace: data,
                };
                if (!this.behaviorTree) {
                    this.update();
                    return;
                }
                for (const entry of data) {
                    const topScore = entry.robot_scores?.[0] ?? entry.scores?.[0];
                    if (!topScore) continue;
                    for (const nodeId of Object.keys(this.behaviorTree.nodes)) {
                        const node = this.behaviorTree.nodes[nodeId] as any;
                        if (node.entity === entry.assigned?.[0] || entry.assigned?.includes(node.executorId)) {
                            node.allocation_score = topScore.total;
                            node.allocation_breakdown = topScore.breakdown ?? topScore;
                        }
                    }
                }
                this.update();
            }) ?? { dispose: () => {} },
            (this.nodePanelService as any).onPhaseCompleted?.((data: any) => {
                if (!data) return;
                this.lastPhaseCompleted = {
                    phase_id: data.phase_id || '',
                    status: data.status || 'completed',
                    total_phases: data.total_phases || 0,
                };
                console.log(`[RightWorkflow] Phase completed: ${data.phase_id} status=${data.status} (${data.total_phases} total)`);
                this.update();
            }) ?? { dispose: () => {} },
        );

        this.update();
    }

    protected onActivateRequest(msg: Message): void {
        super.onActivateRequest(msg);
        this.update();
    }

    protected handleTaskContextEvent(event: TaskContextEvent): void {
        this.taskContext = event.taskContext;
        this.taskContextId = event.taskContextId;

        if (event.taskContext.taskName) {
            this.workflowName = event.taskContext.taskName;
        }
        const primary = event.taskContext.entities.find(e => e.role === 'primary');
        if (primary) {
            this.entityDisplayName = primary.displayName || primary.entityId;
        }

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

        if (event.taskContextId) {
            this.taskContextId = event.taskContextId;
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
        if (event.taskContextId) {
            this.taskContextId = event.taskContextId;
        }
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
        this.nodePanelService.resetCurrentTask();
    };

    protected handleLocalReset(): void {
        this.phase = 'idle';
        this.executionId = undefined;
        this.workflowName = undefined;
        this.entityDisplayName = undefined;
        this.nodes = [];
        this.interruptData = undefined;
        this.completionOutput = undefined;
        this.rejectReason = '';
        this.taskContext = undefined;
        this.taskContextId = undefined;
        this.update();
    }

    protected handleSessionReset(): void {
        this.handleLocalReset();
        this.behaviorTree = undefined;
        this.btGenerating = false;
        this.currentWorkflow = undefined;
        this.agentSelectedWorkflow = undefined;
        this.btTickSnapshot = null;
        this.pendingDirectives = [];
        this.profilerGantt = null;
        this.profilerBottlenecks = null;
        this.highlightedNodeId = null;
        this.missionStartedAt = null;
        this.missionObjective = '';
        this.missionSummary = null;
        if (this._missionTimer) { clearInterval(this._missionTimer); this._missionTimer = null; }
        console.log('[RightWorkflow] Session reset — all state cleared');
        this.update();
    }

    protected handleHumanResponse = (response: {
        directive_id: string;
        decision: string;
        additional_input?: string;
        waypoints?: { x: number; y: number; z: number }[];
        response_data?: Record<string, any>;
    }): void => {
        const directive = this.pendingDirectives.find(d => d.directive_id === response.directive_id)
            ?? this.pendingDirectives[0];

        if (directive && isBTReviewDirective(directive.directive_type)) {
            this._routeBTReviewResponse(response, directive);
        } else {
            this.nodePanelService.sendMessage({ type: 'human_response', data: response });
        }

        const idx = this.pendingDirectives.findIndex(d => d.directive_id === response.directive_id);
        if (idx >= 0) {
            this.pendingDirectives.splice(idx, 1);
        } else {
            this.pendingDirectives.shift();
        }
        const next = this.activeDirective;
        if (next && isSpatialDirective(next.directive_type)) {
            this.nodePanelService.startPatrolPointPicking();
            console.log(`[RightWorkflow] Next directive is spatial (${next.directive_type}) — re-activated minimap picking for entity: ${next.entity_id}`);
        }
        this._livePatrolPointCount = 0;
        this.update();
    };

    protected _routeBTReviewResponse(response: {
        directive_id: string; decision: string; response_data?: Record<string, any>;
    }, directive: any): void {
        const briefing = directive.situation_briefing || {};
        const rawTree = (this.nodePanelService as any).pendingReviewTree;
        const tree = rawTree ?? this.behaviorTree;

        if (tree && !tree.rootId && tree.root_id) { tree.rootId = tree.root_id; }
        if (tree && !tree.id && tree.tree_id) { tree.id = tree.tree_id; }

        const treeId: string = briefing.tree_id || tree?.id || this.behaviorTree?.id || '';
        const edits: any[] = response.response_data?.edits || [];

        if (edits.length > 0 && tree?.nodes) {
            for (const edit of edits) {
                if (edit.edit_type === 'reassign' && edit.node_id && edit.new_entity) {
                    const node = tree.nodes[edit.node_id];
                    if (node) {
                        node.executorId = edit.new_entity;
                        node.executor_id = edit.new_entity;
                    }
                }
            }
        }

        switch (response.decision) {
            case 'approve': {
                const approvedTree = tree
                    ? { ...tree, status: 'approved', updatedAt: new Date().toISOString() }
                    : undefined;
                this.nodePanelService.sendMessage({
                    type: 'bt_approve',
                    data: { treeId, tree: approvedTree },
                });
                console.log(`[RightWorkflow] BT approved via directive card: ${treeId}`);
                break;
            }
            case 'replan':
                this.nodePanelService.sendMessage({
                    type: 'bt_replan',
                    data: { treeId, currentTree: tree },
                });
                break;
            case 'reject':
                break;
            default:
                this.nodePanelService.sendMessage({ type: 'human_response', data: response });
        }
    }

    protected handleSubmitPatrolPoints = (): void => {
        this.nodePanelService.requestPatrolSubmit();
    };

    protected handleWorkflowDefinition(wf: WorkflowDefinition): void {
        this.currentWorkflow = wf;
        this.activeTab = 'design';
        console.log('[RightWorkflow] Agent-generated workflow loaded into designer:', wf.name, wf.id);
        this.update();
    }

    protected handlePublishResult(result: { success: boolean; workflowId?: string; error?: string }): void {
        if (result.success) {
            console.log('[RightWorkflow] Published successfully:', result.workflowId);
        } else {
            console.warn('[RightWorkflow] Publish failed:', result.error);
        }
        this.update();
    }

    protected handleSaveWorkflow = (wf: WorkflowDefinition): void => {
        this.currentWorkflow = wf;
        this.nodePanelService.registerAgentWorkflow(wf);
        console.log('[RightWorkflow] Workflow saved:', wf.name, wf.id);
        this.update();
    };

    protected handleRegisterWorkflow = (wf: WorkflowDefinition): void => {
        console.log('[RightWorkflow] Register to Agent requested for:', wf.name);
        this.nodePanelService.registerAgentWorkflow(wf);
    };

    protected handleImportedFromHmta = (wf: WorkflowDefinition): void => {
        this.currentWorkflow = wf;
        this.update();
    };

    protected handleNewWorkflow = (): void => {
        this.currentWorkflow = undefined;
        this.update();
    };

    protected handleCatalogUpdate(data: { workflows: any[]; zenohConnected: boolean }): void {
        this.catalogWorkflows = data.workflows;
        this.zenohConnected = data.zenohConnected;
        this.update();
    }

    protected handleAgentSelection(data: any): void {
        this.agentSelectedWorkflow = {
            workflowName: data.workflowName,
            reason: data.reason,
            timestamp: data.timestamp,
        };
        this.update();
        setTimeout(() => {
            this.agentSelectedWorkflow = undefined;
            this.update();
        }, 5000);
    }

    protected handleLoadFromCatalog = (wfId: string): void => {
        const entry = this.catalogWorkflows.find((w: any) => w.id === wfId);
        if (!entry) return;

        const loaded: WorkflowDefinition = {
            id: entry.id,
            name: entry.name,
            description: entry.description || '',
            version: entry.version || 1,
            nodes: entry.dag?.nodes || [
                { id: 'start_0', type: 'start' as const, position: { x: 250, y: 50 }, data: { label: '开始' } },
                { id: 'end_0', type: 'end' as const, position: { x: 250, y: 400 }, data: { label: '结束' } },
            ],
            edges: entry.dag?.edges || [],
            inputSchema: entry.dag?.inputSchema,
            createdAt: entry.createdAt || Date.now(),
            updatedAt: Date.now(),
        };
        this.currentWorkflow = loaded;
        this.activeTab = 'design';
        this.update();
    };

    protected handleTabChange = (tab: 'design' | 'task' | 'profiler'): void => {
        this.activeTab = tab;
        this.update();
    };

    protected handleRequestBTPlan = (objective: string): void => {
        this.btGenerating = true;
        this.update();

        this.nodePanelService.requestBTPlan(objective);

        const timeoutTimer = setTimeout(() => {
            if (this.btGenerating) {
                console.error('[RightWorkflow] BT plan generation timed out (60s)');
                this.btGenerating = false;
                this.behaviorTree = undefined;
                this.update();
            }
        }, 60000);

        const disposable = this.nodePanelService.onBTPlanResult(() => {
            clearTimeout(timeoutTimer);
            disposable.dispose();
        });
    };

    protected handleBTApprove = (tree: BehaviorTree): void => {
        this.behaviorTree = { ...tree, status: 'approved' as const, updatedAt: new Date().toISOString() };
        this.nodePanelService.sendMessage({
            type: 'bt_approve',
            data: { treeId: tree.id, tree: this.behaviorTree },
        });
        this.update();
    };

    protected handleBTStop = (): void => {
        if (!this.behaviorTree) return;
        console.log(`[RightWorkflow] Requesting BT stop for: ${this.behaviorTree.id}`);
        this.nodePanelService.sendMessage({
            type: 'bt_stop',
            data: { treeId: this.behaviorTree.id },
        });
        // Optimistically update local status while waiting for HMTA confirmation
        this.behaviorTree = { ...this.behaviorTree, status: 'stopped' as any };
        this.update();
    };

    /** Failure info from the most recent bt_completed event */
    protected lastFailureDetail?: string;
    protected lastFailedNode?: string;
    protected lastFailureType?: string;

    /** Phase transition state */
    protected lastPhaseCompleted?: { phase_id: string; status: string; total_phases: number } | null;
    protected allPhases?: Array<{ phase_id: string; name?: string }>;

    protected handleBTCompleted = (data: any): void => {
        const status = data?.status;
        if (!this.behaviorTree) return;
        const finalStatus = status === 'stopped' ? 'stopped' :
                            status === 'failed'  ? 'failed'  : 'completed';
        if (finalStatus === 'failed') {
            this.lastFailureDetail = data.detail || '';
            this.lastFailedNode = data.failed_node || '';
            this.lastFailureType = data.failure_type || '';
        } else {
            this.lastFailureDetail = undefined;
            this.lastFailedNode = undefined;
            this.lastFailureType = undefined;
        }
        this.behaviorTree = { ...this.behaviorTree, status: finalStatus as any, updatedAt: new Date().toISOString() };
        console.log(`[RightWorkflow] BT execution terminal: status=${finalStatus} detail=${this.lastFailureDetail || '(none)'} treeId=${this.behaviorTree.id}`);
        this.update();
    };

    protected handleNextPhase = (): void => {
        if (!this.allPhases || !this.lastPhaseCompleted) return;
        const currentIdx = this.allPhases.findIndex(
            p => p.phase_id === this.lastPhaseCompleted?.phase_id,
        );
        const nextPhase = this.allPhases[currentIdx + 1];
        if (!nextPhase) {
            console.log('[RightWorkflow] No more phases — mission complete');
            return;
        }
        console.log(`[RightWorkflow] Proceeding to next phase: ${nextPhase.phase_id}`);
        this.btGenerating = true;
        this.lastPhaseCompleted = null;
        this.update();
        this.nodePanelService.sendMessage({
            type: 'confirm_bt_plan',
            data: {
                objective: this.behaviorTree?.description || (this as any)._lastTaskObjective || 'continue mission',
                contextOverrides: { current_phase_id: nextPhase.phase_id },
            },
        });
        setTimeout(() => {
            if (this.btGenerating) {
                this.btGenerating = false;
                this.update();
            }
        }, 60000);
    };

    protected handleBTReplan = (): void => {
        if (this.behaviorTree) {
            this.btGenerating = true;
            this.update();
            this.nodePanelService.sendMessage({
                type: 'bt_replan',
                data: { treeId: this.behaviorTree.id, currentTree: this.behaviorTree, objective: this.behaviorTree.description },
            });

            setTimeout(() => {
                if (this.btGenerating) {
                    console.error('[RightWorkflow] BT replan timed out (60s)');
                    this.btGenerating = false;
                    this.update();
                }
            }, 60000);
        }
    };

    protected handleBTHumanDecision = (nodeId: string, decision: 'approve' | 'reject'): void => {
        console.log(`[RightWorkflow] BT human decision: ${nodeId} → ${decision}`);
        this.nodePanelService.sendMessage({
            type: 'bt_human_decision',
            data: { treeId: this.behaviorTree?.id, nodeId, decision: decision === 'approve' ? 'APPROVE' : 'REJECT' },
        });
    };

    protected handleBTTreeChange = (tree: BehaviorTree): void => {
        this.behaviorTree = tree;
        this.pushBTWaypointsToMinimap(tree);
        this.update();
    };

    protected handleBTEdit = (action: any): void => {
        console.log('[RightWorkflow] BT edit action:', action);
        this.nodePanelService.sendMessage({
            type: 'bt_edit',
            data: action,
        });
    };

    protected getAvailableEntityIds(): string[] {
        const entities: string[] = [];
        if (this.behaviorTree) {
            const seen = new Set<string>();
            for (const node of Object.values(this.behaviorTree.nodes)) {
                const entity = (node as any).entity || (node as any).executorId;
                if (entity && !seen.has(entity)) {
                    seen.add(entity);
                    entities.push(entity);
                }
            }
        }
        return entities;
    }

    protected handleBTPlanResult(data: any): void {
        this.btGenerating = false;
        if (data.success && data.tree) {
            const normalized = normalizeBehaviorTree(data.tree);
            if (normalized) {
                this.behaviorTree = normalized;
                this.activeTab = 'task';
                this.pushBTWaypointsToMinimap(normalized);
                console.log(`[RightWorkflow] BehaviorTree received (${Object.keys(normalized.nodes).length} nodes), switched to task tab`);
            } else {
                console.warn('[RightWorkflow] BT normalization failed — raw tree:', JSON.stringify(data.tree).substring(0, 200));
            }
        } else {
            console.warn('[RightWorkflow] BT plan generation failed:', data.error);
        }
        if (data.success) {
            this.lastGenerationPlan = {
                task_id: data.task_id,
                task_plan: data.task_plan,
                allocation_trace: data.allocation_trace,
                allocation_quality: data.allocation_quality,
            };
            this.allPhases = data.phases || data.task_plan?.phases || [];
            this.lastPhaseCompleted = null;
        } else {
            this.lastGenerationPlan = undefined;
        }
        this.update();
    }

    protected pushBTWaypointsToMinimap(tree: BehaviorTree): void {
        const NAVIGATION_ACTIONS = new Set([
            'PATROL', 'MOVE', 'NAVIGATE', 'FOLLOW_PATH', 'FOLLOW_BY_PATH',
            'patrol', 'move', 'navigate', 'navigation', 'follow_path', 'follow_by_path',
        ]);
        const lanes: Array<{ executorId: string; executorName: string; executorType: 'human' | 'machine'; taskName: string; waypoints: { x: number; y: number; z: number }[] }> = [];

        for (const node of Object.values(tree.nodes)) {
            if (node.type !== 'action') continue;
            const act = node.action || '';
            if (!NAVIGATION_ACTIONS.has(act)) continue;
            const waypoints = extractWaypointListFromBtParams(node.params as Record<string, unknown> | undefined);
            if (waypoints.length > 0) {
                lanes.push({
                    executorId: node.executorId || 'unknown',
                    executorName: node.executorId || 'unknown',
                    executorType: (node.executorType || 'machine') as 'human' | 'machine',
                    taskName: node.name || act,
                    waypoints,
                });
            }
        }

        this.nodePanelService.setGanttWaypoints(lanes);
    }

    protected handleBTNodeStatusUpdate(data: any): void {
        if (!this.behaviorTree || this.behaviorTree.id !== data.treeId) return;

        const node = this.behaviorTree.nodes[data.nodeId];
        if (node) {
            node.status = data.status;
            if (data.failureReason) node.failureReason = data.failureReason;
        }
        this.update();
    }

    protected handleBTHumanGateReached(data: any): void {
        if (!this.behaviorTree) return;
        console.log('[RightWorkflow] HumanGate reached:', data.gateDescription);
        this.activeTab = 'task';
        this.update();
    }

    protected handleBTApprovedEvent(data: any): void {
        if (this.behaviorTree && this.behaviorTree.id === data.treeId) {
            this.behaviorTree = { ...this.behaviorTree, status: 'running' as const };
            this.update();
        }
    }

    protected render(): React.ReactNode {
        return (
            <div className='wf-panel'>
                <div className='wf-header'>
                    <span className='wf-header-icon codicon codicon-tasklist' />
                    <span className='wf-header-title'>任务编排</span>
                    <span
                        className={`wf-zenoh-indicator ${this.zenohConnected ? 'connected' : ''}`}
                        title={this.zenohConnected ? `Zenoh 已连接 · ${this.catalogWorkflows.length} 个工作流` : 'Zenoh 未连接'}
                    />
                    {this.activeTab === 'task' && this.behaviorTree && (
                        <span className='wf-header-badge' data-phase={this.missionSummary ? 'completed' : this.behaviorTree.status === 'running' ? 'running' : this.behaviorTree.status === 'completed' ? 'completed' : this.behaviorTree.status === 'failed' ? 'failed' : 'idle'}>
                            {this.missionSummary ? '已结束' : this.behaviorTree.status}
                        </span>
                    )}
                </div>
                {this.agentSelectedWorkflow && (
                    <div className='wf-agent-selection'>
                        <span className='codicon codicon-hubot' />
                        <span>Agent 选择: <strong>{this.agentSelectedWorkflow.workflowName}</strong></span>
                    </div>
                )}
                <div className='wf-tabs'>
                    <button
                        className={`wf-tab${this.activeTab === 'design' ? ' active' : ''}`}
                        onClick={() => this.handleTabChange('design')}
                    >
                        <span className='codicon codicon-circuit-board' /> 设计
                    </button>
                    <button
                        className={`wf-tab${this.activeTab === 'task' ? ' active' : ''}`}
                        onClick={() => this.handleTabChange('task')}
                    >
                        <span className='codicon codicon-graph' /> 任务
                        {this.pendingDirectives.length > 0 && (
                            <span style={{ marginLeft: 4, color: '#ff9800', fontSize: 10 }}>
                                {this.pendingDirectives.length > 1 ? `(${this.pendingDirectives.length})` : '●'}
                            </span>
                        )}
                    </button>
                    <button
                        className={`wf-tab${this.activeTab === 'profiler' ? ' active' : ''}`}
                        onClick={() => this.handleTabChange('profiler')}
                        title='任务性能分析'
                    >
                        <span className='codicon codicon-graph-line' /> 分析
                        {this.profilerGantt && (
                            <span style={{ marginLeft: 4, color: '#66bb6a', fontSize: 10 }}>●</span>
                        )}
                    </button>
                </div>
                <div className='wf-tab-content'>
                    {this.activeTab === 'design'
                        ? this.renderDesignTab()
                        : this.activeTab === 'profiler'
                            ? this.renderProfilerTab()
                            : this.renderTaskTab()}
                </div>
            </div>
        );
    }

    protected renderDesignTab(): React.ReactNode {
        const otherWorkflows = this.catalogWorkflows.filter(wf => wf.source !== 'coze');

        return (
            <div className='wfd-design-layout'>
                <div className={`wfd-catalog-sidebar${this.catalogCollapsed ? ' collapsed' : ''}`}>
                    <div
                        className='wfd-catalog-header'
                        onClick={() => { this.catalogCollapsed = !this.catalogCollapsed; this.update(); }}
                    >
                        <span className={`codicon ${this.catalogCollapsed ? 'codicon-chevron-right' : 'codicon-chevron-down'}`} />
                        <span>工作流仓库 ({otherWorkflows.length})</span>
                    </div>
                    {!this.catalogCollapsed && (
                        <div className='wfd-catalog-body'>
                            <div className='wfd-catalog-actions'>
                                <button
                                    className='wfd-catalog-new-btn'
                                    title='新建空白工作流'
                                    onClick={this.handleNewWorkflow}
                                >
                                    <span className='codicon codicon-add' /> 新建
                                </button>
                            </div>
                            {otherWorkflows.length > 0 && (
                                <div className='wfd-catalog-section'>
                                    <div className='wfd-catalog-section-title'>
                                        <span className='codicon codicon-folder' /> 本地 ({otherWorkflows.length})
                                    </div>
                                    <div className='wfd-catalog-list'>
                                        {otherWorkflows.map(wf => (
                                            <div
                                                key={wf.id}
                                                className={`wfd-catalog-item${this.currentWorkflow?.id === wf.id ? ' active' : ''}`}
                                                title={wf.description || wf.name}
                                                onClick={() => this.handleLoadFromCatalog(wf.id)}
                                            >
                                                <span className='wfd-catalog-name'>{wf.name}</span>
                                                <span className='wfd-catalog-source'>{wf.source}</span>
                                            </div>
                                        ))}
                                    </div>
                                </div>
                            )}
                        </div>
                    )}
                </div>
                <div className='wfd-designer-main'>
                    <WorkflowDesigner
                        workflow={this.currentWorkflow}
                        onSave={this.handleSaveWorkflow}
                        onRegister={this.handleRegisterWorkflow}
                        hmtaServiceBaseUrl={HMTA_SERVICE_BASE_URL}
                        onImportedFromHmta={this.handleImportedFromHmta}
                    />
                </div>
            </div>
        );
    }

    protected renderAllocationPlanPanel(): React.ReactNode {
        const plan = this.lastGenerationPlan;
        const subtasks = plan?.task_plan?.subtasks as any[] | undefined;
        const trace = plan?.allocation_trace;
        if (!subtasks?.length && !trace?.length) {
            return null;
        }
        const rows: Array<{ sid: string; desc: string; assigned: string; sup: string; collab: string }> = [];
        if (subtasks?.length) {
            (subtasks || []).forEach((st: any, i: number) => {
                const sid = st.subtask_id || st.task_id || st.id || `st_${i}`;
                const tr = (trace || []).find((t: any) => t.subtask_id === sid);
                const assigned = (st.assigned_entity_ids || tr?.assigned || []).join(', ') || '—';
                const sup = st.interaction?.human_supervisor ?? tr?.human_supervisor ?? '—';
                const collab = st.interaction?.collaboration ?? tr?.collaboration ?? '—';
                const desc = st.description || st.name || sid;
                rows.push({ sid, desc, assigned, sup, collab });
            });
        } else if (trace?.length) {
            trace.forEach((tr: any) => {
                const sid = tr.subtask_id || '?';
                rows.push({
                    sid,
                    desc: sid,
                    assigned: (tr.assigned || []).join(', ') || '—',
                    sup: tr.human_supervisor ?? '—',
                    collab: tr.collaboration ?? '—',
                });
            });
        }
        const q = plan?.allocation_quality || {};
        return (
            <div
                style={{
                    flex: '0 0 auto',
                    maxHeight: 180,
                    overflowY: 'auto',
                    borderBottom: '1px solid #2a2a3a',
                    padding: '6px 10px',
                    fontSize: 11,
                    color: '#ccc',
                    background: 'var(--theia-editor-background, #1e1e1e)',
                }}
            >
                <div style={{ fontWeight: 600, marginBottom: 6, color: '#8ab4f8' }}>
                    人机任务分配（HMTA allocator）
                    {plan?.task_id ? <span style={{ fontWeight: 400, color: '#888', marginLeft: 8 }}>{plan.task_id}</span> : null}
                </div>
                {Object.keys(q).length > 0 && (
                    <div style={{ marginBottom: 6, color: '#888', fontSize: 10 }}>
                        {Object.entries(q).map(([k, v]) => (
                            <span key={k} style={{ marginRight: 10 }}>{k}: {String(v)}</span>
                        ))}
                    </div>
                )}
                <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                    <thead>
                        <tr style={{ color: '#888', textAlign: 'left' }}>
                            <th style={{ padding: '2px 4px' }}>子任务</th>
                            <th style={{ padding: '2px 4px' }}>执行体</th>
                            <th style={{ padding: '2px 4px' }}>人监督</th>
                            <th style={{ padding: '2px 4px' }}>协作</th>
                        </tr>
                    </thead>
                    <tbody>
                        {rows.map(row => (
                            <tr key={row.sid} style={{ borderTop: '1px solid #333' }}>
                                <td style={{ padding: '3px 4px', verticalAlign: 'top' }} title={row.desc}>
                                    {String(row.desc).slice(0, 42)}{String(row.desc).length > 42 ? '…' : ''}
                                </td>
                                <td style={{ padding: '3px 4px', color: '#81c784' }}>{row.assigned}</td>
                                <td style={{ padding: '3px 4px', color: '#64b5f6' }}>{row.sup}</td>
                                <td style={{ padding: '3px 4px', color: '#ffb74d' }}>{row.collab}</td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
        );
    }

    protected handleEntitySelect = (entityId: string) => {
        this.highlightedEntityId = this.highlightedEntityId === entityId ? null : entityId;
        this.update();
    };

    protected renderTaskTab(): React.ReactNode {
        const hasTaskQueue = this.taskQueueUpdate && (this.taskQueueUpdate.tasks?.length ?? 0) > 0;
        const entityWorkers = this.taskQueueUpdate?.entity_workers;
        const hasEntityWorkers = entityWorkers && Object.keys(entityWorkers).length > 0;
        return (
            <div className='wf-body' style={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0, overflow: 'hidden' }}>
                {hasTaskQueue ? (
                    <div style={{ flex: '0 0 auto', maxHeight: 280, minHeight: 120, overflow: 'hidden', borderBottom: '1px solid #2a2a3a' }}>
                        <React.Suspense fallback={<div style={{ padding: 12, color: '#aaa' }}>Loading task queue...</div>}>
                            <LazyTaskQueuePanel
                                update={this.taskQueueUpdate!}
                                onTaskClick={task => {
                                    this.highlightedEntityId = task.entity;
                                    this.update();
                                }}
                                highlightedEntityId={this.highlightedEntityId}
                                onEntitySelect={this.handleEntitySelect}
                            />
                        </React.Suspense>
                    </div>
                ) : (
                    this.renderAllocationPlanPanel()
                )}
                <React.Suspense fallback={<div style={{ padding: 20, color: '#aaa' }}>Loading BT View...</div>}>
                    <LazyBTView
                        tree={this.behaviorTree || null}
                        generating={this.btGenerating}
                        tickSnapshot={this.btTickSnapshot}
                        activeDirective={this.activeDirective}
                        patrolPointCount={this.nodePanelService.lastSelectedPatrolPoints?.length ?? this._livePatrolPointCount}
                        onSubmitPatrolPoints={this.handleSubmitPatrolPoints}
                        availableEntities={this.getAvailableEntityIds()}
                        onApprove={this.handleBTApprove}
                        onReplan={this.handleBTReplan}
                        onStop={this.handleBTStop}
                        onHumanDecision={this.handleBTHumanDecision}
                        onHumanResponse={this.handleHumanResponse}
                        onTreeChange={this.handleBTTreeChange}
                        onBTEdit={this.handleBTEdit}
                        failureDetail={this.lastFailureDetail}
                        failedNode={this.lastFailedNode}
                        failureType={this.lastFailureType}
                        onNextPhase={this.handleNextPhase}
                        phaseCompleted={this.lastPhaseCompleted}
                        highlightedEntityId={this.highlightedEntityId}
                        onEntityWorkerSelect={this.handleEntitySelect}
                    />
                </React.Suspense>
                {hasEntityWorkers && (
                    <div style={{ flex: '0 0 auto', maxHeight: 250, minHeight: 100, overflow: 'hidden', borderTop: '1px solid #2a2a3a' }}>
                        <React.Suspense fallback={<div style={{ padding: 8, color: '#aaa' }}>Loading...</div>}>
                            <LazyEntityWorkerStatePanel
                                entityWorkers={entityWorkers!}
                                highlightedEntityId={this.highlightedEntityId}
                                onEntitySelect={this.handleEntitySelect}
                            />
                        </React.Suspense>
                    </div>
                )}
            </div>
        );
    }

    protected renderProfilerTab(): React.ReactNode {
        return (
            <div className='wf-body' style={{ display: 'flex', flexDirection: 'column', height: '100%', overflowY: 'auto' }}>
                <React.Suspense fallback={<div style={{ padding: 16, color: '#aaa' }}>Loading...</div>}>
                    {this.renderMissionSummary()}
                    {/* Gantt chart section */}
                    <div style={{ padding: '8px 0 4px', fontSize: 12, color: '#888', paddingLeft: 12 }}>
                        执行甘特图
                    </div>
                    <div style={{ flex: '0 0 auto', minHeight: 160, borderBottom: '1px solid #2a2a3a', paddingBottom: 8 }}>
                        <LazyGanttChart
                            data={this.profilerGantt}
                            highlightedNodeId={this.highlightedNodeId}
                            onTaskSelect={nodeId => { this.highlightedNodeId = nodeId; this.update(); }}
                        />
                    </div>
                    {/* Bottleneck section */}
                    <div style={{ padding: '8px 0 4px', fontSize: 12, color: '#888', paddingLeft: 12 }}>
                        瓶颈分析
                    </div>
                    <div style={{ flex: 1 }}>
                        <LazyBottleneckPanel
                            data={this.profilerBottlenecks}
                            highlightedNodeId={this.highlightedNodeId}
                            onNodeSelect={nodeId => {
                                this.highlightedNodeId = nodeId;
                                this.update();
                            }}
                        />
                    </div>
                </React.Suspense>
            </div>
        );
    }

    protected renderMissionSummary(): React.ReactNode {
        const s = this.missionSummary;
        const fmtMs = (ms: number) => {
            if (ms >= 60000) return `${(ms / 60000).toFixed(1)}m`;
            if (ms >= 1000) return `${(ms / 1000).toFixed(1)}s`;
            return `${ms}ms`;
        };

        if (!s && this.missionStartedAt) {
            const elapsed = Date.now() - this.missionStartedAt;
            const startTime = new Date(this.missionStartedAt).toLocaleTimeString();
            return (
                <div style={{ borderBottom: '1px solid #2a2a3a', padding: '8px 12px' }}>
                    <div style={{ fontSize: 12, color: '#888', marginBottom: 6 }}>任务生命周期</div>
                    {this.missionObjective && (
                        <div style={{ fontSize: 11, color: '#aaa', marginBottom: 4, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            目标: {this.missionObjective}
                        </div>
                    )}
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, color: '#90caf9' }}>
                        <span style={{ width: 8, height: 8, borderRadius: '50%', background: '#4caf50', display: 'inline-block', animation: 'bt-dot-blink 1s infinite' }} />
                        <span>任务进行中</span>
                        <span style={{ color: '#888' }}>开始于 {startTime}</span>
                        <span style={{ color: '#ccc', fontFamily: 'monospace' }}>{fmtMs(elapsed)}</span>
                    </div>
                </div>
            );
        }

        if (!s) {
            return null;
        }
        const endReasonLabel = s.end_reason === 'mission_goal_met'
            ? '目标达成'
            : '队列完成';
        const endTime = s.mission_started_at
            ? new Date(s.mission_started_at + s.total_duration_ms).toLocaleTimeString()
            : new Date().toLocaleTimeString();

        const cellStyle = {
            padding: '3px 8px',
            borderBottom: '1px solid #2a2a3a',
            fontSize: 11,
            whiteSpace: 'nowrap',
        } as any;

        return (
            <div style={{ borderBottom: '1px solid #2a2a3a', padding: '8px 12px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
                    <span style={{
                        display: 'inline-flex', alignItems: 'center', gap: 4,
                        padding: '2px 8px', borderRadius: 4, fontSize: 12, fontWeight: 600,
                        background: s.end_reason === 'mission_goal_met' ? 'rgba(76,175,80,0.15)' : 'rgba(33,150,243,0.15)',
                        color: s.end_reason === 'mission_goal_met' ? '#4caf50' : '#42a5f5',
                        border: `1px solid ${s.end_reason === 'mission_goal_met' ? 'rgba(76,175,80,0.3)' : 'rgba(33,150,243,0.3)'}`,
                    }}>
                        <span style={{ width: 8, height: 8, borderRadius: '50%', background: 'currentColor', display: 'inline-block' }} />
                        任务已结束
                    </span>
                    <span style={{ fontSize: 11, color: '#888' }}>{endReasonLabel}</span>
                    <span style={{ fontSize: 11, color: '#666', marginLeft: 'auto' }}>结束于 {endTime}</span>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'auto 1fr', gap: '2px 12px', fontSize: 11, color: '#ccc' }}>
                    <span style={{ color: '#888' }}>总任务时间</span>
                    <span>{fmtMs(s.total_duration_ms)}</span>
                    <span style={{ color: '#888' }}>规划耗时</span>
                    <span>{fmtMs(s.planning_duration_ms)}</span>
                    <span style={{ color: '#888' }}>执行耗时</span>
                    <span>{fmtMs(s.execution_duration_ms)}</span>
                    <span style={{ color: '#888' }}>结束原因</span>
                    <span>{endReasonLabel}</span>
                    <span style={{ color: '#888' }}>任务统计</span>
                    <span>
                        <span style={{ color: '#4caf50' }}>{s.completed}</span> 完成 / {' '}
                        <span style={{ color: '#f44336' }}>{s.failed}</span> 失败 / {' '}
                        <span style={{ color: '#ff9800' }}>{s.skipped}</span> 跳过
                    </span>
                    <span style={{ color: '#888' }}>人工介入</span>
                    <span>{s.human_intervention_count} 次，共 {fmtMs(s.human_intervention_ms)}</span>
                </div>
                {s.tasks && s.tasks.length > 0 && (
                    <div style={{ marginTop: 8 }}>
                        <div style={{ fontSize: 11, color: '#888', marginBottom: 4 }}>子任务明细</div>
                        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 11, color: '#ccc' }}>
                            <thead>
                                <tr style={{ color: '#888' }}>
                                    <th style={{ ...cellStyle, textAlign: 'left' }}>ID</th>
                                    <th style={{ ...cellStyle, textAlign: 'left' }}>意图</th>
                                    <th style={{ ...cellStyle, textAlign: 'left' }}>实体</th>
                                    <th style={{ ...cellStyle, textAlign: 'center' }}>状态</th>
                                    <th style={{ ...cellStyle, textAlign: 'right' }}>耗时</th>
                                    <th style={{ ...cellStyle, textAlign: 'right' }}>介入</th>
                                    <th style={{ ...cellStyle, textAlign: 'right' }}>介入时长</th>
                                </tr>
                            </thead>
                            <tbody>
                                {s.tasks.map((t: any, i: number) => {
                                    const statusColor = t.status === 'completed' ? '#4caf50'
                                        : t.status === 'failed' ? '#f44336'
                                        : t.status === 'skipped' ? '#ff9800' : '#ccc';
                                    return (
                                        <tr key={i}>
                                            <td style={{ ...cellStyle, maxWidth: 80, overflow: 'hidden', textOverflow: 'ellipsis' }}>{t.id}</td>
                                            <td style={cellStyle}>{t.intent}</td>
                                            <td style={cellStyle}>{t.entity}</td>
                                            <td style={{ ...cellStyle, textAlign: 'center', color: statusColor }}>{t.status}</td>
                                            <td style={{ ...cellStyle, textAlign: 'right' }}>{t.elapsed_ms != null ? fmtMs(t.elapsed_ms) : '-'}</td>
                                            <td style={{ ...cellStyle, textAlign: 'right' }}>{t.human_intervention_count || 0}</td>
                                            <td style={{ ...cellStyle, textAlign: 'right' }}>{t.human_intervention_ms ? fmtMs(t.human_intervention_ms) : '-'}</td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>
                )}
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
                {this.renderSuggestions()}
                {this.phase === 'interrupt' && this.renderInterruptPanel()}
                {(this.phase === 'completed' || this.phase === 'failed') && this.renderCompletionPanel()}
            </>
        );
    }

    protected renderSuggestions(): React.ReactNode {
        const suggestions = this.taskContext?.suggestions;
        if (!suggestions || suggestions.length === 0 || this.phase === 'completed' || this.phase === 'failed') {
            return null;
        }
        return (
            <div className='wf-suggestions'>
                {suggestions.map((s, i) => (
                    <div key={i} className={`wf-suggestion wf-suggestion-${s.type}`}>
                        <span className='wf-suggestion-icon codicon codicon-lightbulb' />
                        <span className='wf-suggestion-text'>{s.message}</span>
                    </div>
                ))}
            </div>
        );
    }

    protected renderIdle(): React.ReactNode {
        return (
            <div className='wf-idle'>
                <span className='wf-idle-icon codicon codicon-debug-start' />
                <span className='wf-idle-text'>等待任务...</span>
                <span className='wf-idle-hint'>选择实体并下发任务以开始编排</span>
            </div>
        );
    }

    protected renderNodeList(): React.ReactNode {
        const taskType = this.taskContext?.taskType;
        return (
            <div className='wf-node-list'>
                {this.workflowName && (
                    <div className='wf-exec-info'>
                        <span className='wf-exec-name'>{this.workflowName}</span>
                        {taskType && <span className='wf-exec-type'>[{taskType}]</span>}
                        {this.entityDisplayName && (
                            <span className='wf-exec-entity'>{this.entityDisplayName}</span>
                        )}
                    </div>
                )}
                {this.nodes.map((node) => (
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

    /**
     * 根据任务类型泛化渲染审批数据：
     *  - path_planning → 路径点预览
     *  - 其他 → 通用 key-value 展示
     */
    protected renderInterruptData(data: any): React.ReactNode {
        if (!data || typeof data !== 'object') {
            return <div className='wf-data-row'>无附加数据</div>;
        }

        const taskType = this.taskContext?.taskType;

        if ((taskType && isSpatialDirective(taskType)) || data.waypoints) {
            return this.renderPathPlanningData(data);
        }

        return this.renderGenericData(data);
    }

    protected renderPathPlanningData(data: any): React.ReactNode {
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

    protected renderGenericData(data: any): React.ReactNode {
        const entries = Object.entries(data);
        return (
            <div className='wf-data-grid'>
                {entries.map(([key, value]) => (
                    <div key={key} className='wf-data-row'>
                        <span className='wf-data-key'>{key}</span>
                        <span className='wf-data-value'>
                            {typeof value === 'object' ? JSON.stringify(value, null, 2) : String(value)}
                        </span>
                    </div>
                ))}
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
        const taskName = this.taskContext?.taskName || this.workflowName || '任务';
        return (
            <div className={`wf-completion ${isSuccess ? 'success' : 'error'}`}>
                <span className={`wf-completion-icon codicon ${isSuccess ? 'codicon-check' : 'codicon-error'}`} />
                <span className='wf-completion-text'>
                    {isSuccess ? `${taskName}已完成` : `${taskName}失败`}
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
