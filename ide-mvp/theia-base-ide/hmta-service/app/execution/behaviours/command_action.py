"""CommandAction — py_trees Behaviour that sends an AbstractCommand and polls status."""

from __future__ import annotations

import logging

import py_trees

logger = logging.getLogger(__name__)


class CommandAction(py_trees.behaviour.Behaviour):
    """
    ActionNode: translates a BT action node into an AbstractCommand,
    dispatches it via CommandResolver, and polls the execution status each tick.

    Lifecycle:
    - initialise(): build and dispatch the command (once per activation)
    - update():     poll CommandResolver.get_status() → SUCCESS / FAILURE / RUNNING
    - terminate():  cancel in-flight command if interrupted

    Before dispatching, reads human-supplied parameters (e.g. waypoints)
    from the py_trees Blackboard if available.
    """

    _BLACKBOARD_PARAM_KEYS = {
        "planned_waypoints": "waypoints",
    }

    def __init__(self, name: str, intent: str, entity_id: str, params: dict | None = None):
        super().__init__(name=name)
        self.intent = intent
        self.entity_id = entity_id
        self.params = params or {}
        self._command_resolver = None   # injected by ExecutionEngine
        self._command_id: str | None = None
        self._bb = py_trees.blackboard.Client(name=f"cmd_action_{name}")

    # ── Dependency injection ──────────────────────────────────────────────────

    def set_command_resolver(self, resolver) -> None:
        self._command_resolver = resolver

    # ── py_trees lifecycle ────────────────────────────────────────────────────

    def initialise(self) -> None:
        """Called once when this node first enters RUNNING."""
        if not self._command_resolver:
            logger.error("[%s] CommandResolver not injected", self.name)
            self._command_id = None
            return

        for bb_key, param_key in self._BLACKBOARD_PARAM_KEYS.items():
            try:
                val = py_trees.blackboard.Blackboard.storage.get(bb_key)
                if val is not None:
                    self.params[param_key] = val
                    logger.info("[%s] injected '%s' from Blackboard (%d items)", self.name, param_key, len(val) if isinstance(val, list) else 1)
            except Exception:
                pass

        from app.schemas.command import AbstractCommand

        cmd = AbstractCommand(
            intent=self.intent,
            entity_id=self.entity_id,
            params=self.params,
            node_id=f"py-{self.id.hex[:8]}",
        )
        result = self._command_resolver.resolve(cmd)
        if result.error:
            self.feedback_message = result.error
            self._command_id = None
            logger.warning("[%s] resolve error: %s", self.name, result.error)
        else:
            self._command_id = result.command_id
            logger.debug("[%s] dispatched command_id=%s", self.name, self._command_id)

    def update(self) -> py_trees.common.Status:
        """Called every tick while RUNNING."""
        if not self._command_id:
            return py_trees.common.Status.FAILURE

        status = self._command_resolver.get_status(self._command_id)
        if status.state == "completed":
            logger.info("[%s] command completed (id=%s)", self.name, self._command_id)
            return py_trees.common.Status.SUCCESS
        elif status.state == "failed":
            self.feedback_message = status.error or "command failed"
            logger.warning("[%s] command failed: %s (id=%s)", self.name, self.feedback_message, self._command_id)
            return py_trees.common.Status.FAILURE
        else:
            return py_trees.common.Status.RUNNING

    def terminate(self, new_status: py_trees.common.Status) -> None:
        """Cancel in-flight command when interrupted."""
        if (
            new_status == py_trees.common.Status.INVALID
            and self._command_id
            and self._command_resolver
        ):
            self._command_resolver.cancel(self._command_id)
            logger.debug("[%s] command cancelled (id=%s)", self.name, self._command_id)
        self._command_id = None
