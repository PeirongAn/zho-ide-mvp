"""FSM & Blackboard Initializer node — template-based, no LLM."""

from __future__ import annotations

import logging

from app.generation.graph.progress import publish_step
from app.generation.graph.state import GenerationState

logger = logging.getLogger(__name__)

# ── FSM templates ─────────────────────────────────────────────────────────────

ROBOT_FSM_TEMPLATE = {
    "entity_type": "robot",
    "initial_state": "idle",
}

HUMAN_FSM_TEMPLATE = {
    "entity_type": "human",
    "initial_state": "idle",
}


def _tailor_fsm(template: dict, bt: dict, entity: dict) -> dict:
    """Produce a FSMDefinition dict for one entity."""
    return {
        "entity_id": entity["entity_id"],
        "entity_type": entity.get("entity_type") or entity.get("type", "robot"),
        "initial_state": template["initial_state"],
        "extra_transitions": [],
    }


def _collect_blackboard_keys(bt: dict, entities: list[dict], environment: dict) -> dict:
    """
    Derive initial blackboard entries from:
    - entity states (position, status, comm_status)
    - environment zones
    - condition node expected values
    """
    entries: dict = {}

    # Entity baseline
    for e in entities:
        eid = e.get("entity_id", "")
        entries[f"entities/{eid}/status"] = e.get("status", "idle")
        entries[f"entities/{eid}/comm_status"] = e.get("comm_status", "online")
        entries[f"entities/{eid}/position"] = e.get("position", {})
        entries[f"entities/{eid}/fsm_state"] = "idle"

    # Zone baseline
    for zone_id, zone_data in environment.get("zones", {}).items():
        entries[f"zones/{zone_id}/explored"] = False
        entries[f"zones/{zone_id}/cleared"] = False
        entries[f"zones/{zone_id}/data"] = zone_data

    # Scan condition nodes for expected values
    for node in (bt.get("nodes") or {}).values():
        if node.get("type") == "condition" and node.get("key") and node.get("expected") is not None:
            key = node["key"]
            # Guard against LLM returning a dict instead of a string for "key"
            if not isinstance(key, str):
                key = str(key)
            if key not in entries:
                entries[key] = None   # placeholder; real value set at runtime

    return entries


# ── LangGraph node ────────────────────────────────────────────────────────────

def fsm_bb_init_node(state: GenerationState) -> dict:
    """LangGraph node: FSM & Blackboard Initializer."""
    task_id = state.get("task_id", "unknown")
    bt = state.get("behavior_tree", {})
    entities = state.get("entities", [])
    environment = state.get("environment", {})

    logger.info("[%s] fsm_bb_init started", task_id)
    publish_step("fsm_bb_init", "started", message="初始化 FSM 与黑板…")

    fsm_defs = []
    for entity in entities:
        etype = entity.get("entity_type") or entity.get("type", "robot")
        template = ROBOT_FSM_TEMPLATE if etype == "robot" else HUMAN_FSM_TEMPLATE
        fsm_defs.append(_tailor_fsm(template, bt, entity))

    bb_entries = _collect_blackboard_keys(bt, entities, environment)

    trace_entry = {
        "step": "fsm_bb_init",
        "status": "completed",
        "fsm_count": len(fsm_defs),
        "bb_key_count": len(bb_entries),
    }

    logger.info("[%s] fsm_bb_init done — %d FSMs, %d BB keys", task_id, len(fsm_defs), len(bb_entries))
    publish_step("fsm_bb_init", "completed",
                 message=f"{len(fsm_defs)} 个 FSM, {len(bb_entries)} 个黑板键")

    return {
        "fsm_definitions": fsm_defs,
        "blackboard_init": {"entries": bb_entries},
        "generation_trace": [*state.get("generation_trace", []), trace_entry],
    }
