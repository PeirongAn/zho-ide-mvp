"""Execution Engine — py_trees BehaviourTree wrapper with full lifecycle management."""

from __future__ import annotations

import logging
from typing import TYPE_CHECKING

import py_trees

from app.execution.blackboard_sync import BlackboardSync
from app.execution.trace.profiler_publisher import ProfilerPublisher
from app.execution.trace.snapshot_publisher import SnapshotPublisher
from app.execution.tree_loader import load_tree

if TYPE_CHECKING:
    from app.execution.command.command_resolver import CommandResolver
    from app.execution.fsm.fsm_manager import FSMManager
    from app.zenoh_bridge import ZenohBridge

logger = logging.getLogger(__name__)


class ExecutionEngine:
    """
    Wraps a py_trees BehaviourTree with:
    - load()    : BT JSON + Blackboard init + FSM definitions
    - start()   : begin tick_tock loop (10 Hz default, explicit call required)
    - stop()    : interrupt the loop
    - hot_swap(): replace the running tree without stopping
    """

    def __init__(
        self,
        zenoh_bridge: "ZenohBridge",
        command_resolver: "CommandResolver",
        fsm_manager: "FSMManager",
    ):
        self._zenoh = zenoh_bridge
        self._command_resolver = command_resolver
        self._fsm_manager = fsm_manager

        self.tree: py_trees.trees.BehaviourTree | None = None
        self._bb_sync: BlackboardSync | None = None
        self._snapshot_pub: SnapshotPublisher | None = None
        self._profiler_pub: ProfilerPublisher | None = None
        self._running = False

    # ── Load ──────────────────────────────────────────────────────────────────

    def load(self, bt_json: dict, bb_init: dict, fsm_defs: list[dict]) -> None:
        """
        Load a BT JSON and initialise Blackboard + FSM.
        Safe to call while stopped; performs full reload (stop + rebuild)
        if already running.
        """
        if self._running and self.tree:
            logger.info("Engine was running — stopping for full tree reload")
            self.stop()
            # _running is now False; fall through to full load

        # ── Initialise Blackboard BEFORE loading the tree ─────────────────────
        # py_trees enforces per-key write ownership: the client that registers
        # a key first owns it. Initialise before load_tree() so that behaviour
        # nodes (which may register the same keys for READ) don't take ownership.
        #
        # Ownership split:
        #   engine_init  → structural keys: zones/, condition node keys, etc.
        #   zenoh_sync   → entity runtime state: entities/*/position/status/comm_status/battery
        #   fsm_manager  → entity FSM state: entities/*/fsm_state
        py_trees.blackboard.Blackboard.enable_activity_stream(100)
        bb = py_trees.blackboard.Client(name="engine_init")
        for raw_key, value in (bb_init.get("entries") or {}).items():
            key = raw_key.lstrip("/")
            # Skip runtime entity state keys — zenoh_sync / fsm_manager own these
            if key.startswith("entities/"):
                continue
            try:
                bb.register_key(key=key, access=py_trees.common.Access.WRITE)
            except AttributeError:
                pass  # key already registered with WRITE by another client
            try:
                if value is not None:
                    bb.set(key, value)
            except Exception as exc:
                logger.warning("Blackboard init skipped key '%s': %s", key, exc)

        # ── Build py_trees tree AFTER blackboard is initialised ────────────────
        self.tree = load_tree(bt_json)

        # Load FSM instances
        self._fsm_manager.load_definitions(fsm_defs)

        # Blackboard ← Zenoh entity state
        # Pass command_resolver so BlackboardSync can infer command completion
        # from entity status transitions (UE does not send explicit callbacks).
        self._bb_sync = BlackboardSync(self._zenoh, command_resolver=self._command_resolver)
        self._bb_sync.start()

        # Snapshot publisher
        self._snapshot_pub = SnapshotPublisher(self._zenoh)
        self.tree.visitors.append(self._snapshot_pub.visitor)

        # Profiler publisher (Gantt data)
        task_id = bt_json.get("tree_id", "")
        self._profiler_pub = ProfilerPublisher(self._zenoh, task_id=task_id)

        # Inject dependencies into custom nodes
        self._inject_dependencies(self.tree.root)

        self._zenoh.publish_execution_status("loaded")
        logger.info("ExecutionEngine loaded BT with %d root children", len(self.tree.root.children))

    # ── Start / Stop / Pause / Resume ─────────────────────────────────────────

    def start(self, tick_period_ms: int = 100) -> None:
        """Start the tick loop (default 10 Hz)."""
        if not self.tree:
            raise RuntimeError("No BT loaded — call load() first")
        self._running = True
        logger.info("ExecutionEngine starting @ %dHz", 1000 // tick_period_ms)

        try:
            self.tree.tick_tock(
                period_ms=tick_period_ms,
                pre_tick_handler=self._pre_tick,
                post_tick_handler=self._post_tick,
            )
        finally:
            self._running = False

    def stop(self) -> None:
        self._running = False
        if self.tree:
            self.tree.interrupt()
        self._zenoh.publish_execution_status("stopped")
        logger.info("ExecutionEngine stopped")

    def pause(self) -> None:
        self._running = False
        if self.tree:
            self.tree.interrupt()
        self._zenoh.publish_execution_status("paused")
        logger.info("ExecutionEngine paused")

    def resume(self, tick_period_ms: int = 100) -> None:
        if self.tree:
            self.start(tick_period_ms)

    # ── Hot swap ──────────────────────────────────────────────────────────────

    def hot_swap(self, new_bt_json: dict) -> None:
        """Replace the tree root in-place without stopping the tick loop."""
        if not self.tree:
            raise RuntimeError("No tree loaded")
        new_root = load_tree(new_bt_json).root
        self._inject_dependencies(new_root)
        # py_trees forbids replace_subtree on the root node.
        # Directly swap the root attribute — safe between ticks because
        # tick_tock reads self.root on every cycle (no cached local).
        self.tree.root = new_root
        logger.info("Hot-swap completed → new root: '%s'", new_root.name)

    # ── Tick handlers ──────────────────────────────────────────────────────────

    def _pre_tick(self, tree: py_trees.trees.BehaviourTree) -> None:
        """Sync FSM states to Blackboard before each tick."""
        self._fsm_manager.sync_to_blackboard()

    def _post_tick(self, tree: py_trees.trees.BehaviourTree) -> None:
        """Publish snapshot + profiler data after each tick."""
        if self._snapshot_pub:
            self._snapshot_pub.publish(tree)
        if self._profiler_pub:
            self._profiler_pub.publish(tree)

        root_status = tree.root.status
        if root_status in (py_trees.common.Status.SUCCESS, py_trees.common.Status.FAILURE):
            status_str = "completed" if root_status == py_trees.common.Status.SUCCESS else "failed"
            self._zenoh.publish_execution_status(status_str)
            logger.info("BT execution finished with status: %s", status_str)
            self.stop()

    # ── Dependency injection ───────────────────────────────────────────────────

    def _inject_dependencies(self, node: py_trees.behaviour.Behaviour) -> None:
        """Recursively inject command_resolver into custom behaviour nodes."""
        if hasattr(node, "set_command_resolver"):
            node.set_command_resolver(self._command_resolver)
        if hasattr(node, "set_zenoh"):
            node.set_zenoh(self._zenoh)
        children = getattr(node, "children", [])
        for child in children:
            self._inject_dependencies(child)
