"""Profiler Publisher — accumulates BT node state transitions into Gantt data.

Publishes to ``zho/bt/profiler/gantt`` on every state change (not every tick)
so the frontend Gantt chart updates in real time.
"""

from __future__ import annotations

import logging
import time
from dataclasses import dataclass, field

import py_trees

logger = logging.getLogger(__name__)

# Map py_trees Status to Gantt status string
_STATUS_MAP: dict[str, str] = {
    "RUNNING": "running",
    "SUCCESS": "success",
    "FAILURE": "failure",
    "INVALID": "idle",
}


@dataclass
class _TaskRecord:
    node_id: str
    node_name: str
    entity_id: str
    intent: str
    started_at: float = 0.0
    ended_at: float | None = None
    status: str = "running"
    feedback: str = ""


@dataclass
class _LaneState:
    entity_id: str
    entity_type: str  # "machine" | "human"
    display_name: str
    tasks: list[_TaskRecord] = field(default_factory=list)


class ProfilerPublisher:
    """Tracks state transitions of leaf nodes (CommandAction / HumanGate) and
    publishes structured Gantt data through Zenoh.

    Attach as a post-tick handler alongside SnapshotPublisher.
    """

    def __init__(self, zenoh_bridge, task_id: str = ""):
        self._zenoh = zenoh_bridge
        self._task_id = task_id
        self._start_time: float = 0.0
        self._lanes: dict[str, _LaneState] = {}
        self._active: dict[str, _TaskRecord] = {}  # node.name → record
        self._prev_status: dict[str, str] = {}      # node.name → last status
        self._dirty = False

    def publish(self, tree: py_trees.trees.BehaviourTree) -> None:
        """Called after each tick.  Scans all nodes for state changes."""
        now = time.time() * 1000  # epoch ms

        if self._start_time == 0.0:
            self._start_time = now

        for node in tree.root.iterate():
            try:
                status_str = node.status.value
            except AttributeError:
                continue

            gantt_status = _STATUS_MAP.get(status_str, "idle")
            prev = self._prev_status.get(node.name)
            self._prev_status[node.name] = gantt_status

            if prev == gantt_status:
                continue  # no change

            # Transition detected
            if gantt_status == "running" and prev != "running":
                self._on_start(node, now)
            elif prev == "running" and gantt_status in ("success", "failure"):
                self._on_end(node, now, gantt_status)

        if self._dirty:
            self._publish_gantt(now)
            self._dirty = False

    # ── Internal ──────────────────────────────────────────────────────────────

    def _on_start(self, node: py_trees.behaviour.Behaviour, now: float) -> None:
        entity_id = getattr(node, "entity_id", "") or "system"
        intent = getattr(node, "intent", "") or node.name

        entity_type = "human"
        if hasattr(node, "_command_resolver"):
            entity_type = "machine"
        from app.execution.behaviours.command_action import CommandAction
        from app.execution.behaviours.human_gate import HumanGate
        if isinstance(node, CommandAction):
            entity_type = "machine"
        elif isinstance(node, HumanGate):
            entity_type = "human"

        if entity_id not in self._lanes:
            self._lanes[entity_id] = _LaneState(
                entity_id=entity_id,
                entity_type=entity_type,
                display_name=entity_id,
            )

        record = _TaskRecord(
            node_id=f"py-{node.id.hex[:8]}",
            node_name=node.name,
            entity_id=entity_id,
            intent=intent,
            started_at=now,
        )
        self._active[node.name] = record
        self._lanes[entity_id].tasks.append(record)
        self._dirty = True
        logger.debug("Profiler: %s started (%s)", node.name, entity_id)

    def _on_end(self, node: py_trees.behaviour.Behaviour, now: float, status: str) -> None:
        record = self._active.pop(node.name, None)
        if record:
            record.ended_at = now
            record.status = status
            record.feedback = node.feedback_message or ""
            self._dirty = True
            logger.debug("Profiler: %s ended → %s (%.1fs)",
                         node.name, status, (now - record.started_at) / 1000)

    def _publish_gantt(self, now: float) -> None:
        total_ms = max(now - self._start_time, 1)

        lanes = []
        for lane in self._lanes.values():
            tasks = []
            for t in lane.tasks:
                duration = (t.ended_at or now) - t.started_at
                tasks.append({
                    "node_id": t.node_id,
                    "node_name": t.node_name,
                    "entity_id": t.entity_id,
                    "intent": t.intent,
                    "started_at": t.started_at,
                    "ended_at": t.ended_at,
                    "duration_ms": duration,
                    "status": t.status,
                    "feedback": t.feedback,
                })
            lanes.append({
                "entity_id": lane.entity_id,
                "entity_type": lane.entity_type,
                "display_name": lane.display_name,
                "tasks": tasks,
            })

        payload = {
            "task_id": self._task_id,
            "start_time": self._start_time,
            "total_duration_ms": total_ms,
            "lanes": lanes,
        }

        try:
            self._zenoh.publish_profiler_gantt(payload)
        except Exception:
            logger.exception("Failed to publish profiler gantt data")
