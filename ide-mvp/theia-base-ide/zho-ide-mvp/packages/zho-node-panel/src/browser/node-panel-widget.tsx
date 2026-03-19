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

  @postConstruct()
  protected init(): void {
    this.id = NodePanelWidget.ID;
    this.title.label = NodePanelWidget.LABEL;
    this.title.caption = NodePanelWidget.LABEL;
    this.title.closable = true;
    this.title.iconClass = "codicon codicon-layout";

    // 测试代码，可删除
    // setTimeout(() => {
    //   const data = JSON.stringify({
    //     entity_id: "xr_01",
    //     display_name: "XR 眼镜-01",
    //     category: "ENTITY_OBJECT",
    //     action: "REG_REGISTER",
    //     capabilities: [],
    //     structured_capabilities: [],
    //     metadata: {
    //       owner: "operator-01",
    //       device_type: "xr_glasses",
    //     },
    //   });
    //   const entry: SwimLaneEntry = {
    //     id: "123445",
    //     entityId: "xr_01",
    //     category: "object",
    //     timestamp: Date.now(),
    //     description: data,
    //     source: "event",
    //     eventType: "stuck",
    //   };
    //   this.entries = [...this.entries, entry];
    //   this.nodePanelService.historyStore.recordSnapshot(this.nodes);
    //   this.update();
    //   setTimeout(() => {
    //     const data2 = JSON.stringify({
    //       entity_id: "xr_01",
    //       display_name: "XR 眼镜-01",
    //       category: "ENTITY_OBJECT",
    //       entity_type: "object",
    //       pose: { x: 66.0, y: -2175.0, z: 148.0 },
    //       yaw: 0.0,
    //       state: "ELS_IDLE",
    //       battery: 0.75,
    //       timestamp: 1741824512345,
    //     });
    //     const entry2: SwimLaneEntry = {
    //       id: "12344567",
    //       entityId: "xr_01",
    //       category: "object",
    //       timestamp: Date.now(),
    //       description: data2,
    //       source: "event",
    //       eventType: "stuck",
    //     };
    //     this.entries = [...this.entries, entry2];
    //     this.nodePanelService.historyStore.recordSnapshot(this.nodes);
    //     this.update();
    //   }, 3000);
    // }, 3000);

    this.nodePanelService.onNodesChanged((nodes) => {
      this.nodes = nodes;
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

    this.nodePanelService.onHumanAction((action) => {
      this.handleHumanAction(action);
    });

    this.nodePanelService.onPendingPathPlanChanged(() => {
      this.update();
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

    // 测试代码，可删除
    // const mockEntities: EntityMeta[] = [
    //   {
    //     id: "operator-01",
    //     display_name: "操作员张三",
    //     category: "human",
    //     pose: { x: 50.0, y: 80.0, z: 0.0 },
    //     state: "ELS_IDLE",
    //     lastUpdated: 1741824512345,
    //     fsmState: "reviewing",
    //     structured_capabilities: [
    //       {
    //         id: "approve_plan",
    //         name: "approve_plan",
    //         enabled: true,
    //         params: { mode: "supervised", proficiency: 0.9 },
    //       },
    //       {
    //         id: "path_planning",
    //         name: "path_planning",
    //         enabled: true,
    //         params: { mode: "remote_control" },
    //       },
    //     ],
    //     constraints: {
    //       maxConcurrentTasks: 3,
    //     },
    //     device_status: [
    //       {
    //         device_id: "xr_01",
    //         display_name: "XR 眼镜-01",
    //         category: "object",
    //         status: "online",
    //         owner: "operator-01",
    //         device_type: "xr_glasses",
    //       },
    //       {
    //         device_id: "ring_01",
    //         display_name: "指环-01",
    //         category: "object",
    //         status: "online",
    //         owner: "operator-01",
    //         device_type: "ring",
    //       },
    //     ],
    //   },
    //   {
    //     id: "dog1",
    //     display_name: "机器狗1",
    //     category: "machine",
    //     pose: { x: 1200.0, y: 800.0, z: 0.0 },
    //     state: "ELS_MOVING",
    //     lastUpdated: 1741824515000,
    //     fsmState: "moving",
    //     structured_capabilities: [
    //       {
    //         id: "follow_by_path",
    //         name: "follow_by_path",
    //         enabled: true,
    //         params: { mode: "autonomous", proficiency: 1.0 },
    //       },
    //       {
    //         id: "navigation",
    //         name: "navigation",
    //         enabled: true,
    //         params: { mode: "supervised" },
    //       },
    //     ],
    //     constraints: {
    //       maxSpeed: 200,
    //       maxPayload: 10,
    //       maxClimb: 30,
    //     },
    //   },
    //   {
    //     id: "dog2",
    //     display_name: "机器狗2",
    //     category: "machine",
    //     pose: { x: 500.0, y: 300.0, z: 0.0 },
    //     state: "ELS_IDLE",
    //     lastUpdated: 1741824514000,
    //     structured_capabilities: [
    //       {
    //         id: "patrol",
    //         name: "patrol",
    //         enabled: true,
    //         params: { mode: "autonomous" },
    //       },
    //     ],
    //   },
    //   {
    //     id: "BakedStaticMesh_001",
    //     display_name: "建筑物A",
    //     category: "object",
    //     pose: { x: 2000.0, y: 1500.0, z: 0.0 },
    //     state: "ELS_IDLE",
    //     objectMeta: {
    //       objectType: "building",
    //       extent: { x: 500, y: 400, z: 300 },
    //       isStatic: true,
    //       traversable: false,
    //       material: "concrete",
    //       ueClass: "BakedStaticMeshActor_C",
    //     },
    //   },
    // ];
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
