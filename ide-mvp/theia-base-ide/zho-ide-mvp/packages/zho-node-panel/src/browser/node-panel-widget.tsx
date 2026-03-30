import * as React from "react";
import {
  injectable,
  inject,
  postConstruct,
} from "@theia/core/shared/inversify";
import { ReactWidget } from "@theia/core/lib/browser/widgets/react-widget";
import { Message } from "@theia/core/lib/browser/widgets/widget";
import { ExtractableWidget } from "@theia/core/lib/browser/widgets";
import {
  NODE_PANEL_ID,
  NODE_PANEL_LABEL,
  NodeInfo,
  EntityMeta,
  EntityCategory,
  SwimLaneEntry,
  ApprovalStatus,
  nodeToEntityMeta,
  HistorySnapshot,
} from "../common/protocol";
import { SwimLaneView } from "./swimlane-view";
import { TaskInputBar } from "./task-input-bar";
import { NodePanelService } from "./node-panel-service";

import "./style.css";

@injectable()
export class NodePanelWidget extends ReactWidget implements ExtractableWidget {
  static readonly ID = NODE_PANEL_ID;
  static readonly LABEL = NODE_PANEL_LABEL;

  isExtractable: boolean = true;
  secondaryWindow: Window | undefined = undefined;

  @inject(NodePanelService)
  protected readonly nodePanelService: NodePanelService;

  protected nodes: NodeInfo[] = [];
  protected entries: SwimLaneEntry[] = [];
  protected pendingInputText = "";

  protected previousStates = new Map<string, string>();
  private entrySeq = 0;

  protected rewindTimestamp?: number;
  protected rewindSnapshot?: HistorySnapshot;
  protected selectedEntryId?: string;

  protected focusedEntityCategory?: EntityCategory;

  /** 能力筛选器：选中的能力 ID */
  protected capabilityFilter: string | null = null;
  /** 所有在线实体的能力 ID 列表（用于下拉框选项） */
  protected allCapabilityIds: string[] = [];

  /** 超图快照数据（entity-capability-task 关系） */
  protected capabilityGraphData: any = null;
  protected hypergraphExpanded: boolean = false;

  /** FSM states from HMTA py_trees tick snapshots: entityId → fsmState */
  protected fsmStates = new Map<string, string>();
  /** Latest BT tick count for display */
  protected lastBTTick: number = 0;

  @postConstruct()
  protected init(): void {
    this.id = NodePanelWidget.ID;
    this.title.label = NodePanelWidget.LABEL;
    this.title.caption = NodePanelWidget.LABEL;
    this.title.closable = true;
    this.title.iconClass = "codicon codicon-layout";

    // 测试代码，可删除
    // setTimeout(() => { ... }, 3000);

    this.nodePanelService.onNodesChanged((nodes) => {
      this.nodes = nodes;
      this.allCapabilityIds = this.nodePanelService.getAllCapabilityIds();
      this.detectStateChanges(nodes);
      this.update();
    });

    this.nodePanelService.onPathPlanResult((result) => {
      this.handlePathPlanResult(result);
    });

    this.nodePanelService.onEntityEvent((event) => {
      this.handleEntityEvent(event);
    });

    this.nodePanelService.onWorkflowStatus((status) => {
      this.handleWorkflowStatus(status);
    });

    this.nodePanelService.onWorkflowAutomationEvent((event) => {
      this.handleAutomationEvent(event);
    });

    // ── 超图快照订阅 ────
    this.nodePanelService.onCapabilityGraphSnapshot((data: any) => {
      this.capabilityGraphData = data;
      this.update();
    });

    this.nodePanelService.onBTCompleted((data: any) => {
      if (!data) return;
      const status = data.status;
      if (status === 'failed') {
        const detail: string = data.detail || '未知原因';
        const failedNode: string = data.failed_node || '';
        const desc = `执行失败${failedNode ? ` [${failedNode}]` : ''}: ${detail}`;
        const entry: SwimLaneEntry = {
          id: `bt-fail-${Date.now()}-${this.entrySeq++}`,
          entityId: 'system',
          category: 'machine',
          timestamp: Date.now(),
          description: desc,
          source: 'system',
          eventType: 'bt_failure',
        };
        this.entries = [...this.entries, entry];
        this.nodePanelService.historyStore.recordSnapshot(this.nodes);
        this.update();
      }
    });

    this.nodePanelService.onAllocationTrace((trace: any) => {
      if (!Array.isArray(trace) || trace.length === 0) return;
      for (const row of trace) {
        const sid = row.subtask_id || row.subtaskId || '?';
        const robots = (row.assigned || []).join(', ') || '—';
        const sup = row.human_supervisor || '—';
        const collab = row.collaboration || row.collab || '';
        const entry: SwimLaneEntry = {
          id: `alloc-${sid}-${Date.now()}-${this.entrySeq++}`,
          entityId: (row.assigned && row.assigned[0]) || 'system',
          category: (row.assigned && row.assigned[0]) ? 'machine' : 'human',
          timestamp: Date.now(),
          description: `人机分配 · ${sid} → 机[${robots}] 人监督[${sup}]${collab ? ` · ${collab}` : ''}`,
          source: 'system',
          eventType: 'allocation',
        };
        this.entries = [...this.entries, entry];
      }
      this.nodePanelService.historyStore.recordSnapshot(this.nodes);
      this.update();
    });

    // ── HMTA: track per-entity FSM state from py_trees tick snapshots ────
    (this.nodePanelService as any).onBTTickSnapshot((snap: any) => {
      if (!snap?.fsm_states) return;
      let changed = false;
      for (const [entityId, state] of Object.entries(snap.fsm_states as Record<string, string>)) {
        if (this.fsmStates.get(entityId) !== state) {
          this.fsmStates.set(entityId, state);
          changed = true;
        }
      }
      if (snap.tick !== undefined) this.lastBTTick = snap.tick;
      if (changed) this.update();
    });

    this.nodePanelService.onHumanAction((action) => {
      this.handleHumanAction(action);
    });

    this.nodePanelService.onPendingPathPlanChanged(() => {
      this.update();
    });

    this.refreshNodes();
  }

  private static readonly STATE_LABELS: Record<string, string> = {
    'ELS_IDLE': '待命',
    'IDLE': '待命',
    'ELS_MOVING': '移动中',
    'ELS_PATROLLING': '巡逻中',
    'ELS_EXECUTING': '执行中',
    'ELS_ALERT': '警戒',
    'ELS_ERROR': '异常',
    'ELS_CHARGING': '充电中',
    'ELS_OFFLINE': '离线',
    'ONLINE': '在线',
  };

  private static normalizeState(raw: string): string {
    return raw.toUpperCase().replace(/\s+/g, '_');
  }

  private static stateLabel(raw: string): string {
    return NodePanelWidget.STATE_LABELS[raw] || raw;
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
      const currentState = node.entityState || "IDLE";
      const prevState = this.previousStates.get(node.nodeId);

      if (prevState !== undefined && prevState !== currentState) {
        const category: EntityCategory = node.category || "object";
        const displayName = node.displayName || node.nodeId;
        const entry: SwimLaneEntry = {
          id: `state-${node.nodeId}-${Date.now()}-${this.entrySeq++}`,
          entityId: node.nodeId,
          category,
          timestamp: Date.now(),
          description: `${displayName}: ${prevState} → ${currentState}`,
          source: "system",
          eventType: "state_change",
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

    const node = this.nodes.find((n) => n.nodeId === event.entityId);
    const category: EntityCategory = node?.category || "machine";
    const displayName = node?.displayName || event.entityId;

    let description: string;
    switch (event.eventType) {
      case "waypoint_reached": {
        const idx = event.waypointIndex ?? event.data?.index ?? "?";
        const total = event.waypointTotal ?? event.data?.total ?? "?";
        const coord = event.coordinate;
        const coordStr = coord
          ? ` (${Number(coord.x).toFixed(0)}, ${Number(coord.y).toFixed(0)}, ${Number(coord.z).toFixed(0)})`
          : "";
        description = `${displayName} 到达路径点 ${idx}/${total}${coordStr}`;
        break;
      }
      case "path_complete":
        description = `${displayName} 路径执行完成`;
        break;
      case "stuck":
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
      source: "event",
      eventType: event.eventType,
    };
    this.entries = [...this.entries, entry];
    this.nodePanelService.historyStore.recordSnapshot(this.nodes);
    this.update();
  };

  protected handlePathPlanResult = (result: any): void => {
    const entityId = result.entityId || "unknown";
    const node = this.nodes.find((n) => n.nodeId === entityId);
    const category: EntityCategory = node?.category || "machine";
    const displayName = node?.displayName || entityId;

    if (result.status === "success" && result.waypoints?.length >= 2) {
      const start = result.waypoints[0];
      const end = result.waypoints[result.waypoints.length - 1];
      const desc = `${displayName} 路径规划完成: (${start.x?.toFixed(0)}, ${start.y?.toFixed(0)}) → (${end.x?.toFixed(0)}, ${end.y?.toFixed(0)})，${result.waypoints.length} 个路径点`;
      this.addSwimLaneEntry(entityId, category, desc, "path_planning");

      this.nodePanelService.setPendingPathPlan({
        entityId,
        displayName,
        waypoints: result.waypoints,
        taskContextId: result.taskContextId,
      });
    } else {
      this.addSwimLaneEntry(
        entityId,
        category,
        `路径规划${result.status === "failed" ? "失败" : "结果"}: ${result.status}`,
        "path_planning",
      );
    }
    this.update();
  };

  protected handleWorkflowStatus = (status: any): void => {
    if (!status?.executionId) return;

    // Map workflow status to approval status for timeline
    let approvalStatus: ApprovalStatus | undefined;
    switch (status.status) {
      case "pending_approval":
        approvalStatus = "pending";
        break;
      case "approved":
      case "executing":
        approvalStatus =
          status.approvedBy === "auto" ? "auto_approved" : "approved";
        break;
      case "rejected":
        approvalStatus = "rejected";
        break;
      case "completed":
        approvalStatus =
          status.approvedBy === "auto" ? "auto_approved" : "approved";
        break;
    }

    // Create or update timeline entry for this execution
    const existingIdx = this.entries.findIndex(
      (e) => e.workflowExecutionId === status.executionId,
    );

    const node = this.nodes.find((n) => n.nodeId === status.entityId);
    const displayName = node?.displayName || status.entityId;
    const category: EntityCategory =
      status.entityCategory || node?.category || "machine";

    const statusLabels: Record<string, string> = {
      pending_approval: "待审批",
      approved: "已批准",
      executing: "执行中",
      completed: "已完成",
      failed: "失败",
      rejected: "已拒绝",
    };

    const desc = `[${status.workflowName}] ${displayName} - ${statusLabels[status.status] || status.status}`;

    if (existingIdx >= 0) {
      const updated = {
        ...this.entries[existingIdx],
        description: desc,
        approvalStatus,
      };
      this.entries = [
        ...this.entries.slice(0, existingIdx),
        updated,
        ...this.entries.slice(existingIdx + 1),
      ];
    } else {
      const entry: SwimLaneEntry = {
        id: `wf-${status.executionId}-${this.entrySeq++}`,
        entityId: status.entityId || "unknown",
        category,
        timestamp: Date.now(),
        description: desc,
        source: "workflow",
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
    const category: EntityCategory = "machine";
    if (event.type === "graduated") {
      desc = `${event.workflowName} 已毕业为自动执行模式 (连续成功达标)`;
    } else if (event.type === "demoted") {
      desc = `${event.workflowName} 已降级为人工审批模式 (执行失败)`;
    } else {
      return;
    }

    const entry: SwimLaneEntry = {
      id: `auto-${Date.now()}-${this.entrySeq++}`,
      entityId: event.execution?.entityId || "system",
      category,
      timestamp: Date.now(),
      description: desc,
      source: "system",
      eventType: event.type,
    };
    this.entries = [...this.entries, entry];
    this.nodePanelService.requestWorkflows();
    this.update();
  };

  protected handleHumanAction = (action: {
    action: string;
    entityId?: string;
    detail?: string;
  }): void => {
    const entry: SwimLaneEntry = {
      id: `human-${Date.now()}-${this.entrySeq++}`,
      entityId: action.entityId || "operator",
      category: "human",
      timestamp: Date.now(),
      description: action.detail || action.action,
      source: "manual",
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

  protected handleSend = (): void => {
    const text = this.pendingInputText.trim();
    if (!text) return;

    const entityId = this.getFocusedEntityId();
    const node = entityId
      ? this.nodes.find((n) => n.nodeId === entityId)
      : undefined;
    const category: EntityCategory = node?.category || "human";

    const parsed = this.tryParseWaypoint(text);
    if (parsed) {
      this.addSwimLaneEntry(
        entityId || "operator",
        category,
        `路径点: (${parsed.x}, ${parsed.y}, ${parsed.z})`,
        "manual_waypoint",
      );
      this.publishToZenoh(entityId, "waypoint", { position: parsed });
    } else {
      this.addSwimLaneEntry(entityId || "operator", category, text, "manual");
      this.publishToZenoh(entityId, "metadata", { text });
    }

    this.nodePanelService.historyStore.recordSnapshot(this.nodes);
    this.pendingInputText = "";
    this.update();
  };

  private getFocusedEntityId(): string | undefined {
    return this.nodes.find((n) => n.category === this.focusedEntityCategory)
      ?.nodeId;
  }

  /**
   * 将元数据/路径点通过 WebSocket→后端→Zenoh 发布
   */
  private publishToZenoh(
    entityId: string | undefined,
    dataType: string,
    payload: Record<string, unknown>,
  ): void {
    this.nodePanelService.sendMessage({
      type: "publish_metadata",
      data: {
        entityId: entityId || "operator",
        dataType,
        payload,
        timestamp: Date.now(),
      },
    });
  }

  private tryParseWaypoint(
    text: string,
  ): { x: number; y: number; z: number } | null {
    const parts = text
      .split(/[,，\s]+/)
      .map((s) => parseFloat(s.trim()))
      .filter((n) => !isNaN(n));
    if (parts.length >= 3) {
      return { x: parts[0], y: parts[1], z: parts[2] };
    }
    return null;
  }

  private addSwimLaneEntry(
    entityId: string,
    category: EntityCategory,
    description: string,
    source: SwimLaneEntry["source"],
  ): void {
    const entry: SwimLaneEntry = {
      id: `entry-${Date.now()}-${this.entrySeq++}`,
      entityId,
      category,
      timestamp: Date.now(),
      description,
      source,
    };
    this.entries = [...this.entries, entry];
  }

  protected handleFocusEntity = (entityId: string): void => {
    this.nodePanelService.focusEntity(entityId);
    const node = this.nodes.find((n) => n.nodeId === entityId);
    this.focusedEntityCategory = node?.category;
    if (node?.category) {
      this.nodePanelService.requestWorkflows(node.category);
    }
    this.update();
  };

  protected handleEntryClick = (entry: SwimLaneEntry): void => {
    this.selectedEntryId = entry.id;
    this.rewindTimestamp = entry.timestamp;
    this.rewindSnapshot =
      this.nodePanelService.historyStore.getSnapshotAt(entry.timestamp) ||
      undefined;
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
      this.rewindSnapshot.entities.forEach((ent) => {
        entities.push({
          id: ent.entityId,
          display_name: ent.displayName,
          category: ent.category,
          pose: ent.pose
            ? { x: ent.pose.x, y: ent.pose.y, z: ent.pose.z }
            : undefined,
          state: ent.state,
        });
      });
    } else {
      entities = this.nodes
        .filter((n) => n.online)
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
          onSend={this.handleSend}
          entityCategory={this.focusedEntityCategory}
          pendingPathPlan={this.nodePanelService.pendingPathPlan}
        />
      </div>
    );
  }
}
