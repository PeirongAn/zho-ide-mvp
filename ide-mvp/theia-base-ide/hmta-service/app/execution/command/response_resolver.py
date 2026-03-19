"""Response Resolver — maps Human responses to CommandStatus + Blackboard updates."""

from __future__ import annotations

import logging

import py_trees

from app.schemas.command import HumanResponse

logger = logging.getLogger(__name__)

_BB_KEYS = (
    "approval_result",
    "rejection_reason",
    "approval_conditions",
    "planned_waypoints",
    "recheck_requested",
)


def _bb_set(key: str, value: object) -> None:
    """Write directly to the Blackboard storage, bypassing client access checks.

    ResponseResolver runs outside the tick-loop thread (from a Zenoh callback),
    so it cannot own keys that may already be registered by engine_init or
    behaviour nodes.  Direct storage access is the sanctioned escape hatch in
    py_trees for cross-cutting writers.
    """
    py_trees.blackboard.Blackboard.storage[key] = value


class ResponseResolver:
    def __init__(self, command_resolver):
        self._cr = command_resolver

    def handle_response(self, response: HumanResponse) -> None:
        option = response.selected_option

        if option in ("approve", "proceed"):
            _bb_set("approval_result", "approved")
            self._cr.update_status(response.response_id, "completed")
        elif option in ("reject", "abort"):
            _bb_set("approval_result", "rejected")
            _bb_set("rejection_reason", response.reason or "")
            self._cr.update_status(response.response_id, "failed")
        elif option == "approve_with_conditions":
            _bb_set("approval_result", "approved")
            _bb_set("approval_conditions", response.conditions or "")
            self._cr.update_status(response.response_id, "completed")
        elif option == "submit_waypoints":
            _bb_set("approval_result", "approved")
            if response.waypoints:
                _bb_set("planned_waypoints", response.waypoints)
                logger.info(
                    "Waypoints received for directive %s: %d point(s)",
                    response.response_id, len(response.waypoints),
                )
            self._cr.update_status(response.response_id, "completed")
        elif option == "request_recheck":
            _bb_set("recheck_requested", True)
            self._cr.update_status(response.response_id, "failed")
        else:
            logger.warning("Unknown response option '%s' for directive %s", option, response.response_id)
            self._cr.update_status(response.response_id, "failed")

        logger.info("Human response processed: directive=%s option=%s", response.response_id, option)
