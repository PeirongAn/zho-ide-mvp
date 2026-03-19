"""Blackboard Sync — keeps py_trees Blackboard up-to-date from Zenoh entity state."""

from __future__ import annotations

import logging

import py_trees

logger = logging.getLogger(__name__)


class BlackboardSync:
    """
    Subscribes to Zenoh entity state and writes normalized values into the
    py_trees Blackboard.

    Ownership model: this client ('zenoh_sync') is the sole WRITE owner of all
    entity runtime-state keys (position, status, comm_status, battery).
    Keys are registered lazily on first encounter so that entities not present
    in the generated BT (e.g. environment bystanders) are handled gracefully.

    Completion detection: UE does NOT send explicit command callbacks — it
    continuously publishes entity state.  When an entity's status returns to a
    terminal/idle state after having been in a busy state, BlackboardSync infers
    that the in-flight command has completed and notifies CommandResolver.
    """

    # States that mean "entity is executing a command" (lowercase — raw values are normalised)
    _BUSY_STATES: frozenset[str] = frozenset(
        {"moving", "navigating", "scanning", "executing", "busy", "working", "running"}
    )
    # States that mean "entity is done / available"
    _IDLE_STATES: frozenset[str] = frozenset(
        {"idle", "ready", "arrived", "completed", "standby", "waiting"}
    )
    # States that mean the command failed
    _FAIL_STATES: frozenset[str] = frozenset(
        {"stuck", "error", "fault", "failed", "comm_lost", "offline",
         "disconnected", "dead", "destroyed"}
    )

    def __init__(self, zenoh_bridge, command_resolver=None):
        self._zenoh = zenoh_bridge
        self._command_resolver = command_resolver
        self._bb = py_trees.blackboard.Client(name="zenoh_sync")
        self._writable: set[str] = set()
        self._attempted: set[str] = set()
        # Track last known status per entity for transition detection
        self._last_status: dict[str, str] = {}

    def start(self) -> None:
        self._zenoh.subscribe_entity_states(self._on_entity_state)
        self._zenoh.subscribe_action_results(self._on_action_result)
        logger.info("BlackboardSync started (entity states + action results)")

    def _ensure_writable(self, key: str) -> bool:
        """
        Register *key* for WRITE access on first encounter.
        Returns True if this client can write to the key.
        """
        if key in self._writable:
            return True
        if key in self._attempted:
            return False  # Already failed — don't retry

        self._attempted.add(key)
        try:
            self._bb.register_key(key=key, access=py_trees.common.Access.WRITE)
            self._writable.add(key)
            return True
        except AttributeError:
            # Another client already owns WRITE access for this key
            logger.warning(
                "BlackboardSync: cannot claim WRITE for '%s' — owned by another client", key
            )
            return False

    @staticmethod
    def _normalize_state(raw: str) -> str:
        """Normalize UE state enum values to plain lowercase tokens.

        UE sends prefixed enums like ``ELS_IDLE``, ``ELS_MOVING``.
        Strip common prefixes so they match the canonical state sets.
        """
        s = raw.strip().lower()
        for prefix in ("els_", "entity_state_", "es_"):
            if s.startswith(prefix):
                s = s[len(prefix):]
                break
        return s

    def _on_entity_state(self, entity_id: str, data: dict) -> None:
        # UE publishes "state" + "pose"; some adapters normalize to "status" + "position".
        # Support both field name conventions.
        raw_status: str = (
            data.get("status")          # normalized form
            or data.get("state")        # UE native form  (e.g. "ELS_IDLE", "ELS_MOVING")
            or "unknown"
        )
        new_status = self._normalize_state(raw_status)

        # Position: UE sends {"pose": {"x":…,"y":…,"z":…}} or {"position": {…}}
        position = data.get("position") or data.get("pose") or {}

        writes: dict[str, object] = {
            f"entities/{entity_id}/position":    position,
            f"entities/{entity_id}/status":      new_status,
            f"entities/{entity_id}/comm_status": data.get("comm_status", "online"),
        }
        battery = data.get("battery_level") or data.get("battery")
        if battery is not None:
            writes[f"entities/{entity_id}/battery"] = battery

        for key, value in writes.items():
            if not self._ensure_writable(key):
                continue
            try:
                self._bb.set(key, value)
            except Exception as exc:
                logger.warning("BlackboardSync: set('%s') failed: %s", key, exc)

        # ── Command completion inference from state transitions ────────────────
        # UE does not send explicit callbacks; instead it continuously updates
        # entity state.  Detect busy→idle (completed) and any→fail transitions.
        self._detect_completion(entity_id, new_status)

    def _on_action_result(self, entity_id: str, data: dict) -> None:
        """Handle explicit action completion from UE."""
        result = (data.get("result") or "").upper()
        action_type = data.get("actionType", "?")
        node_id = data.get("nodeId", "?")
        logger.info(
            "Action result received: entity=%s action=%s nodeId=%s result=%s",
            entity_id, action_type, node_id, result,
        )

        if not self._command_resolver:
            logger.warning("Action result received but no CommandResolver attached")
            return

        found = self._command_resolver.complete_by_action_result(entity_id, data)
        if not found:
            logger.warning(
                "Action result for %s (nodeId=%s) did not match any in-flight command",
                entity_id, node_id,
            )

    def _detect_completion(self, entity_id: str, new_status: str) -> None:
        """Infer command completion from entity status transitions."""
        if not self._command_resolver:
            return

        prev_status = self._last_status.get(entity_id)
        self._last_status[entity_id] = new_status

        if prev_status is None:
            return  # First update — no transition yet

        if prev_status != new_status:
            logger.info(
                "BlackboardSync: %s state transition: '%s' → '%s'",
                entity_id, prev_status, new_status,
            )

        prev_busy = prev_status in self._BUSY_STATES
        now_idle  = new_status  in self._IDLE_STATES
        now_fail  = new_status  in self._FAIL_STATES

        if prev_busy and now_idle:
            logger.info("BlackboardSync: %s completed (busy→idle)", entity_id)
            self._command_resolver.complete_by_entity(entity_id)
        elif now_fail and prev_status not in self._FAIL_STATES:
            logger.warning("BlackboardSync: %s failed → '%s'", entity_id, new_status)
            self._command_resolver.complete_by_entity(entity_id, error=new_status)
