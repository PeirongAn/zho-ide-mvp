"""UE Format Adapter — converts internal RobotCommand to Unreal Engine's expected payload.

UE subscribes to ``zho/command/{entity_id}`` and expects a flat structure with
``actionType``, ``nodeId``, and type-specific top-level fields.  This module
bridges the gap between HMTA's internal ``RobotCommand`` schema and UE's
protocol.
"""

from __future__ import annotations

import logging
from typing import Any

logger = logging.getLogger(__name__)

# HMTA command_type → UE actionType mapping
_ACTION_TYPE_MAP: dict[str, str] = {
    "FOLLOW_BY_PATH": "FOLLOW_PATH",
    "FOLLOW_PATH": "FOLLOW_PATH",
    "NAVIGATE": "NAVIGATE",
    "NAVIGATION": "NAVIGATE",
    "SCAN": "SCAN",
    "HALT": "HALT",
    "DISARM": "DISARM",
    "MARK_TARGET": "MARK_TARGET",
}


def to_ue_payload(robot_cmd: dict) -> dict[str, Any]:
    """Convert a ``RobotCommand.model_dump()`` dict to UE's expected format.

    The output is a flat JSON object with ``entity_id``, ``actionType``,
    ``nodeId``, plus action-specific fields at root level.
    """
    cmd_type: str = robot_cmd.get("command_type", "")
    action_type = _ACTION_TYPE_MAP.get(cmd_type, cmd_type)
    params = robot_cmd.get("execution_params", {})

    payload: dict[str, Any] = {
        "entity_id": robot_cmd.get("entity_id", ""),
        "actionType": action_type,
        "nodeId": robot_cmd.get("node_id", ""),
    }

    handler = _FORMATTERS.get(action_type, _format_generic)
    handler(payload, params)

    return payload


# ── Per-action formatters ──────────────────────────────────────────────────────

def _format_follow_path(payload: dict, params: dict) -> None:
    payload["waypoints"] = params.get("waypoints", [])
    payload["params"] = {
        "speed": str(params.get("speed", "200.0")),
        "tolerance": str(params.get("tolerance", "50.0")),
    }
    if params.get("loop"):
        payload["params"]["loop"] = "true"


def _format_navigate(payload: dict, params: dict) -> None:
    target = params.get("target")
    if isinstance(target, dict) and ("x" in target or "X" in target):
        payload["end"] = target
    elif isinstance(target, str):
        payload["end"] = {"zone": target}
    elif isinstance(target, list) and len(target) >= 2:
        payload["end"] = {"x": float(target[0]), "y": float(target[1]), "z": float(target[2]) if len(target) > 2 else 0.0}
    else:
        payload["end"] = params.get("end", params.get("target_position", {}))

    start = params.get("start")
    if isinstance(start, dict) and ("x" in start or "X" in start):
        payload["start"] = start
    elif isinstance(start, list) and len(start) >= 2:
        payload["start"] = {"x": float(start[0]), "y": float(start[1]), "z": float(start[2]) if len(start) > 2 else 0.0}
    else:
        payload["start"] = start or {}

    payload["params"] = {
        "speed": str(params.get("speed", 200.0)),
    }


def _format_scan(payload: dict, params: dict) -> None:
    payload["params"] = {
        "zone_id": str(params.get("zone_id", "")),
        "mode": str(params.get("mode", "full")),
        "sensor_type": str(params.get("sensor_type", "lidar")),
    }


def _format_halt(payload: dict, params: dict) -> None:
    payload["params"] = {
        "reason": str(params.get("reason", "bt_command")),
    }


def _format_generic(payload: dict, params: dict) -> None:
    payload["params"] = {k: str(v) for k, v in params.items() if v is not None}


_FORMATTERS: dict[str, Any] = {
    "FOLLOW_PATH": _format_follow_path,
    "NAVIGATE": _format_navigate,
    "SCAN": _format_scan,
    "HALT": _format_halt,
}
