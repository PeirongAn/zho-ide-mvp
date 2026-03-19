"""EffectiveCapabilityResolver — device → channel → capability inference chain.

For human entities, capabilities are NOT intrinsic (unlike robots).
They are derived from the interaction channels available via online devices:

    entity --[equips]--> device --[provides]--> channel
    {channels} --[enables]--> capability
    → write has_capability edge into the graph

This module walks that chain and (re-)writes ``has_capability`` edges
in the HyperGraph whenever a human's device set changes.

Typical call sites:
- CapabilityRegistry.register_human_with_devices()   (initial registration)
- CapabilityRegistry.update_device_status()          (device goes online/offline)
"""

from __future__ import annotations

import logging
from typing import Callable

from app.capability.hypergraph import HEdge, HNode, HyperGraph
from app.capability.ontology import capabilities_from_channels, resolve_alias

logger = logging.getLogger(__name__)


class EffectiveCapabilityResolver:
    """Infer and maintain ``has_capability`` edges for human entities."""

    # Proficiency weight for human capabilities derived from devices.
    # The actual value is modulated by the number of required channels
    # satisfied vs. the total available (all-or-nothing per rule, but
    # richer device sets are implicitly higher quality).
    _BASE_PROFICIENCY: float = 0.9

    def __init__(self, on_capabilities_changed: Callable[[str, set[str], set[str]], None] | None = None) -> None:
        """
        Args:
            on_capabilities_changed: optional callback fired when a human's
                effective capability set changes.  Signature:
                ``(entity_id, added_caps, removed_caps) -> None``
        """
        self._on_changed = on_capabilities_changed

    # ------------------------------------------------------------------
    # Public API
    # ------------------------------------------------------------------

    def resolve_and_apply(self, graph: HyperGraph, entity_id: str) -> set[str]:
        """Re-compute effective capabilities for *entity_id* and update the graph.

        Returns the new set of canonical capability IDs now held by the entity.
        """
        entity_node = graph.nodes.get(entity_id)
        if not entity_node or entity_node.kind != "entity":
            logger.warning("[EffectiveResolver] entity not found: %s", entity_id)
            return set()

        # 1. Collect available channels from online devices
        available_channels = graph.available_channels(entity_id)
        logger.debug(
            "[EffectiveResolver] %s — available channels: %s",
            entity_id, sorted(available_channels),
        )

        # 2. Determine new effective capabilities from ontology enables_rules
        new_caps = capabilities_from_channels(available_channels)
        logger.debug(
            "[EffectiveResolver] %s — effective capabilities: %s",
            entity_id, sorted(new_caps),
        )

        # 3. Determine previously held capabilities (via has_capability edges)
        old_caps: set[str] = {
            nid
            for e in graph.edges_of(entity_id, "has_capability")
            for nid in e.nodes
            if nid != entity_id
        }

        # 4. Remove stale has_capability edges
        removed = old_caps - new_caps
        for cap_id in removed:
            edge_id = f"hc_{entity_id}_{cap_id}"
            if edge_id in graph.edges:
                graph.remove_edge(edge_id)
                logger.info("[EffectiveResolver] %s lost capability: %s", entity_id, cap_id)

        # 5. Add new has_capability edges
        added = new_caps - old_caps
        for cap_id in added:
            canonical = resolve_alias(cap_id)
            # Ensure capability node exists
            if canonical not in graph.nodes:
                graph.add_node(HNode(id=canonical, kind="capability", attrs={"source": "device_derived"}))
            edge_id = f"hc_{entity_id}_{canonical}"
            graph.add_edge(HEdge(
                id=edge_id,
                kind="has_capability",
                nodes=frozenset([entity_id, canonical]),
                weight=self._BASE_PROFICIENCY,
                attrs={
                    "mode": "supervised",        # human capability default mode
                    "source": "device_derived",  # distinguishes from robot direct capability
                },
            ))
            logger.info("[EffectiveResolver] %s gained capability: %s", entity_id, cap_id)

        # 6. Fire change callback
        if self._on_changed and (added or removed):
            self._on_changed(entity_id, added, removed)

        return new_caps

    def resolve_all_humans(self, graph: HyperGraph) -> dict[str, set[str]]:
        """Re-compute effective capabilities for ALL human entities in the graph."""
        result: dict[str, set[str]] = {}
        for nid, node in list(graph.nodes.items()):
            if node.kind == "entity" and node.attrs.get("entity_type") == "human":
                result[nid] = self.resolve_and_apply(graph, nid)
        return result

    # ------------------------------------------------------------------
    # Helpers
    # ------------------------------------------------------------------

    @staticmethod
    def available_channels_for(graph: HyperGraph, entity_id: str) -> set[str]:
        """Convenience: return available channel IDs without modifying the graph."""
        return graph.available_channels(entity_id)

    @staticmethod
    def collaboration_mode_for(graph: HyperGraph, entity_id: str) -> str:
        """Derive the highest collaboration mode available to *entity_id*.

        Returns one of: ``"proxy"`` | ``"partner"`` | ``"task_based"``.
        """
        from app.capability.ontology import get_collaboration_modes
        channels = graph.available_channels(entity_id)
        modes = get_collaboration_modes()

        # Check from most demanding to least
        for mode_key in ("proxy", "partner", "task_based"):
            mode_meta = modes.get(mode_key, {})
            required = set(mode_meta.get("min_channels", []))
            if required <= channels:
                return mode_key
        return "task_based"
