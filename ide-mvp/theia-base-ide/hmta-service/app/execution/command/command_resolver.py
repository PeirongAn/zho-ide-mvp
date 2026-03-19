"""Command Resolver — routes AbstractCommand to Robot or Human translator."""

from __future__ import annotations

import logging
from typing import TYPE_CHECKING

from app.schemas.command import AbstractCommand, CommandStatus, ResolveResult

if TYPE_CHECKING:
    from app.execution.command.human_translator import HumanTranslator
    from app.execution.command.robot_translator import RobotTranslator
    from app.zenoh_bridge import ZenohBridge

logger = logging.getLogger(__name__)


class CommandResolver:
    """
    Central dispatcher for the three-layer command model.

    Flow:
        AbstractCommand → SchemaRegistry lookup → capability check
        → entity_type branch → Translator (L2) → Zenoh publish (L3)
        → track CommandStatus
    """

    def __init__(
        self,
        schema_registry: dict,        # entity_id → entity dict (simple in-memory)
        capability_registry: dict,    # entity_id → set[capability_name]
        zenoh_bridge: "ZenohBridge",
    ):
        self._schema: dict = schema_registry
        self._capabilities: dict = capability_registry
        self._zenoh = zenoh_bridge
        self._commands: dict[str, CommandStatus] = {}

        from app.execution.command.robot_translator import RobotTranslator
        from app.execution.command.human_translator import HumanTranslator

        self._robot_tx: RobotTranslator = RobotTranslator()
        self._human_tx: HumanTranslator = HumanTranslator()

    # ── Public API ────────────────────────────────────────────────────────────

    def resolve(self, command: AbstractCommand) -> ResolveResult:
        entity = self._schema.get(command.entity_id)
        if not entity:
            return ResolveResult(error="ENTITY_NOT_FOUND")

        if not self._has_capability(command.entity_id, command.intent):
            return ResolveResult(error="CAPABILITY_MISMATCH")

        if entity.get("status") == "offline":
            return ResolveResult(error="ENTITY_OFFLINE")

        if entity.get("comm_status") in ("offline", "comm_lost"):
            return ResolveResult(error="COMM_LOST")

        try:
            if entity.get("entity_type") == "robot":
                typed_cmd = self._robot_tx.translate(command, entity)
                from app.execution.command.ue_adapter import to_ue_payload
                ue_payload = to_ue_payload(typed_cmd.model_dump())
                logger.info("UE payload for %s → %s: %s", command.entity_id, ue_payload.get("actionType"), ue_payload)
                self._zenoh.publish_robot_command(command.entity_id, ue_payload)
            else:
                directive = self._human_tx.translate(command, entity)
                self._zenoh.publish_human_directive(command.entity_id, directive.model_dump())
        except Exception as exc:
            logger.exception("Translation/dispatch error for %s", command.command_id)
            return ResolveResult(error=f"DISPATCH_ERROR: {exc}")

        status = CommandStatus(
            command_id=command.command_id,
            entity_id=command.entity_id,
            node_id=command.node_id or "",
            state="dispatched",
        )
        self._commands[command.command_id] = status
        logger.info("Dispatched command_id=%s intent=%s entity=%s node_id=%s",
                     command.command_id, command.intent, command.entity_id, command.node_id)
        return ResolveResult(command_id=command.command_id)

    def get_status(self, command_id: str) -> CommandStatus:
        return self._commands.get(command_id, CommandStatus(state="unknown"))

    def update_status(self, command_id: str, state: str, error: str | None = None) -> None:
        if command_id in self._commands:
            self._commands[command_id].state = state  # type: ignore[assignment]
            self._commands[command_id].error = error
        else:
            self._commands[command_id] = CommandStatus(command_id=command_id, state=state, error=error)  # type: ignore[arg-type]

    def cancel(self, command_id: str) -> None:
        self.update_status(command_id, "cancelled")

    def complete_by_entity(self, entity_id: str, error: str | None = None) -> bool:
        """
        Mark the most-recently dispatched in-flight command for *entity_id* as
        completed (or failed).  Called by BlackboardSync when UE state indicates
        the entity has returned to idle — no explicit callback required.

        Returns True if a command was found and updated.
        """
        # Walk commands newest-first (dict preserves insertion order in Python 3.7+)
        for cmd_id, status in reversed(list(self._commands.items())):
            if status.entity_id != entity_id:
                continue
            if status.state in ("dispatched", "running"):
                new_state = "failed" if error else "completed"
                self.update_status(cmd_id, new_state, error=error)
                logger.info(
                    "State-inferred %s: command_id=%s entity=%s",
                    new_state, cmd_id, entity_id,
                )
                return True
        return False

    def complete_by_action_result(self, entity_id: str, data: dict) -> bool:
        """Handle explicit action result from UE.

        Matches the in-flight command by ``nodeId`` (preferred) then falls back
        to ``entity_id``.  ``data["result"]`` must be ``"SUCCESS"`` or ``"FAILURE"``.
        """
        node_id = data.get("nodeId", "")
        result = (data.get("result") or "").upper()
        error = data.get("message") if result == "FAILURE" else None

        if node_id:
            for cmd_id, status in reversed(list(self._commands.items())):
                if status.node_id == node_id and status.state in ("dispatched", "running"):
                    new_state = "failed" if result == "FAILURE" else "completed"
                    self.update_status(cmd_id, new_state, error=error)
                    logger.info(
                        "Explicit %s (nodeId match): command_id=%s entity=%s nodeId=%s",
                        new_state, cmd_id, entity_id, node_id,
                    )
                    return True

        return self.complete_by_entity(entity_id, error=error)

    # ── Registry helpers ──────────────────────────────────────────────────────

    def register_entity(self, entity: dict) -> None:
        """Upsert entity into the in-memory registry."""
        eid = entity.get("entity_id", "")
        self._schema[eid] = entity
        caps: set[str] = set()
        for c in entity.get("capabilities", []):
            caps.add(c.get("name", "") if isinstance(c, dict) else str(c))
        for sc in entity.get("structured_capabilities", []):
            if isinstance(sc, dict):
                name = sc.get("id") or sc.get("name") or ""
                if name:
                    caps.add(str(name))
        caps.discard("")
        self._capabilities[eid] = caps

    def _has_capability(self, entity_id: str, intent: str) -> bool:
        caps = self._capabilities.get(entity_id, set())
        if intent in caps:
            return True
        from app.capability.ontology import resolve_alias
        resolved = resolve_alias(intent)
        for cap in caps:
            if resolve_alias(cap) == resolved:
                return True
        return False
