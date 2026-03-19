"""HMTA Service entry point — wires Zenoh, LangGraph generation, and py_trees execution."""

from __future__ import annotations

import asyncio
import logging
import sys
import threading
from concurrent.futures import Future
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any, AsyncIterator

import uvicorn
import yaml
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from pydantic import ValidationError

from app.api.health import router as health_router
from app.capability.registry import CapabilityRegistry
from app.config import settings
from app.execution.command.command_resolver import CommandResolver
from app.execution.command.device_adapter import DeviceAdapter
from app.execution.command.human_adapter import HumanAdapter
from app.execution.command.response_resolver import ResponseResolver
from app.execution.engine import ExecutionEngine
from app.execution.fsm.fsm_manager import FSMManager
from app.generation.graph.coordinator import get_graph
from app.generation.graph.progress import publish_step, set_context
from app.generation.service import build_initial_state, build_result_payload, build_task_record
from app.schemas.api import GenerationRequest, GenerationTaskRecord
from app.zenoh_bridge import ZenohBridge

# ── Logging setup ──────────────────────────────────────────────────────────────

logging.basicConfig(
    level=getattr(logging, settings.log_level.upper(), logging.INFO),
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
    stream=sys.stdout,
)
logger = logging.getLogger("hmta")

# ── FastAPI app ────────────────────────────────────────────────────────────────


# ── Application state (shared across routes) ──────────────────────────────────

class AppState:
    def __init__(self):
        self.zenoh_bridge: ZenohBridge = ZenohBridge()
        self.fsm_manager: FSMManager = FSMManager()
        self.schema_registry: dict = {}
        # HyperGraph-backed capability registry (replaces plain dict)
        self.capability_registry: CapabilityRegistry = CapabilityRegistry(
            on_capabilities_changed=_on_capabilities_changed,
        )
        self.command_resolver: CommandResolver | None = None
        self.response_resolver: ResponseResolver | None = None
        self.engine: ExecutionEngine | None = None
        self.task_registry: dict[str, dict] = {}
        self.main_loop: asyncio.AbstractEventLoop | None = None


def _on_capabilities_changed(entity_id: str, added: set[str], removed: set[str]) -> None:
    """Callback from CapabilityRegistry when a human's effective capabilities change."""
    if added:
        logger.info("[CapReg] %s gained capabilities: %s", entity_id, sorted(added))
    if removed:
        logger.warning("[CapReg] %s lost capabilities: %s — consider replan", entity_id, sorted(removed))


_state = AppState()

# ── Human profiles (static device / cognitive config) ─────────────────────────

_HUMAN_PROFILES_YAML = Path(__file__).resolve().parents[1] / "configs" / "human-profiles.yaml"


def _load_human_profiles() -> dict[str, Any]:
    """Load human-profiles.yaml and return the `profiles` mapping."""
    if not _HUMAN_PROFILES_YAML.exists():
        logger.warning("human-profiles.yaml not found at %s", _HUMAN_PROFILES_YAML)
        return {}
    with open(_HUMAN_PROFILES_YAML, encoding="utf-8") as f:
        data = yaml.safe_load(f) or {}
    profiles = data.get("profiles", {})
    logger.info("Loaded %d human profile(s) from %s", len(profiles), _HUMAN_PROFILES_YAML.name)
    return profiles


_human_profiles: dict[str, Any] = {}

_HUMAN_DIRECTIVE_CAPABILITIES = {
    "path_planning", "plan_path", "plan_patrol", "plan_route",
    "command.approve", "approve", "approval",
    "observe", "observation", "reconnaissance", "survey",
    "command.override", "override", "manual_control",
    "system.report", "report",
}

# ── Startup / Shutdown ─────────────────────────────────────────────────────────

async def _startup() -> None:
    logger.info("HMTA Service starting…")
    _state.main_loop = asyncio.get_running_loop()
    app_fastapi.state.main_loop = _state.main_loop

    # 1. Open Zenoh session
    _state.zenoh_bridge.open()

    # 2. Wire command layer
    # CommandResolver uses a plain dict for legacy capability lookup;
    # the HyperGraph-backed CapabilityRegistry lives in _state.capability_registry.
    _state.command_resolver = CommandResolver(
        schema_registry=_state.schema_registry,
        capability_registry={},
        zenoh_bridge=_state.zenoh_bridge,
    )
    _state.response_resolver = ResponseResolver(_state.command_resolver)

    # 3. Wire execution engine
    _state.engine = ExecutionEngine(
        zenoh_bridge=_state.zenoh_bridge,
        command_resolver=_state.command_resolver,
        fsm_manager=_state.fsm_manager,
    )
    app_fastapi.state.engine = _state.engine

    # 4. Start device + human adapters
    DeviceAdapter(
        zenoh_bridge=_state.zenoh_bridge,
        fsm_manager=_state.fsm_manager,
        command_resolver=_state.command_resolver,
    ).start()
    HumanAdapter(
        zenoh_bridge=_state.zenoh_bridge,
        response_resolver=_state.response_resolver,
    ).start()

    # 5. Warm up the LangGraph compilation (avoids "unhashable type: dict" on first call)
    try:
        get_graph()
        logger.info("LangGraph pipeline compiled and ready")
    except Exception:
        logger.exception("LangGraph warm-up failed — generation will compile on first request")

    # 6. Load human profiles (static device/cognitive config)
    global _human_profiles
    _human_profiles = _load_human_profiles()

    # 7. Subscribe to generation requests (driven by Theia backend)
    _state.zenoh_bridge.subscribe_generation_requests(_handle_generation_request)

    # 8. Subscribe to execution start/stop commands
    _state.zenoh_bridge.subscribe_execution_commands(_handle_execution_start)
    _state.zenoh_bridge.subscribe_execution_stop(_handle_execution_stop)

    # 9. Subscribe to entity registry (human + robot registration from UE / mock)
    _state.zenoh_bridge.subscribe_entity_registry(_on_entity_registry)

    # 10. Subscribe to entity state (runtime telemetry — pose, cognitive, device status)
    _state.zenoh_bridge.subscribe_entity_states(_on_entity_state)

    logger.info("HMTA Service ready — Zenoh router: %s", settings.zenoh_router)


async def _shutdown() -> None:
    if _state.engine:
        _state.engine.stop()
    _state.main_loop = None
    _state.zenoh_bridge.close()
    logger.info("HMTA Service stopped")


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    app.state.zenoh_bridge = _state.zenoh_bridge
    app.state.fsm_manager = _state.fsm_manager
    app.state.task_registry = _state.task_registry
    await _startup()
    try:
        yield
    finally:
        await _shutdown()


app_fastapi = FastAPI(
    title="HMTA Service",
    description="Human-Machine Task Allocation — LangGraph generation + py_trees BT execution",
    version="0.1.0",
    lifespan=lifespan,
)

app_fastapi.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

app_fastapi.include_router(health_router)


# ── Generation request handler ────────────────────────────────────────────────

_execution_thread: threading.Thread | None = None


def _handle_execution_start(data: dict) -> None:
    """Called by Zenoh subscriber — start the py_trees tick loop in a background thread."""
    global _execution_thread

    engine = _state.engine
    if engine is None:
        logger.error("Execution start received but engine is not initialized")
        return

    if not engine.tree:
        logger.warning("Execution start received but no BT loaded")
        _state.zenoh_bridge.publish_execution_status("error", "No BT loaded — generate a BT first")
        return

    if engine._running:
        logger.info("Execution start received but engine is already running")
        return

    tick_period = data.get("tick_period_ms", 200)
    logger.info("Execution start command received — launching tick loop (period=%dms)", tick_period)
    _state.zenoh_bridge.publish_execution_status("starting")

    def _run() -> None:
        try:
            engine.start(tick_period_ms=tick_period)
        except Exception:
            logger.exception("ExecutionEngine tick loop crashed")
            _state.zenoh_bridge.publish_execution_status("error", "Tick loop crashed")

    _execution_thread = threading.Thread(target=_run, name="bt-ticker", daemon=True)
    _execution_thread.start()


def _handle_execution_stop(data: dict) -> None:
    """Called by Zenoh subscriber — stop the py_trees tick loop."""
    engine = _state.engine
    if engine is None:
        logger.error("Execution stop received but engine is not initialized")
        return

    if not engine._running:
        logger.info("Execution stop received but engine is not running — ignoring")
        return

    tree_id = data.get("tree_id", "unknown")
    logger.info("Execution stop command received — halting tick loop for tree: %s", tree_id)
    engine.stop()
    _state.zenoh_bridge.publish_execution_status("stopped", f"Manually stopped by operator (tree={tree_id})")
    logger.info("ExecutionEngine stopped successfully")


def _handle_generation_request(data: dict) -> None:
    """Called by Zenoh subscriber thread — forwards work to the FastAPI loop safely."""
    loop = _state.main_loop
    task_id = data.get("task_id", "unknown")

    if loop is None:
        logger.error("Generation request received before startup completed: task_id=%s", task_id)
        _state.zenoh_bridge.publish_generation_error(task_id, "HMTA Service is not ready yet")
        return

    future = asyncio.run_coroutine_threadsafe(_run_generation(data), loop)
    future.add_done_callback(lambda done: _log_generation_future(task_id, done))


def _store_task_record(record: GenerationTaskRecord) -> None:
    _state.task_registry[record.task_id] = record.model_dump()


async def _run_generation(request: dict) -> GenerationTaskRecord:
    bridge = _state.zenoh_bridge
    task_id = request.get("task_id", "unknown")
    logger.info("Generation request received: task_id=%s", task_id)

    try:
        payload = GenerationRequest.model_validate(request)
    except ValidationError as exc:
        message = f"Invalid generation request: {exc}"
        logger.warning("Rejected invalid generation request: task_id=%s", task_id)
        failure = GenerationTaskRecord(task_id=task_id, status="failed", error=message)
        _store_task_record(failure)
        bridge.publish_generation_error(task_id, message)
        return failure

    task_id = payload.task_id or task_id
    graph = get_graph()
    initial_state = build_initial_state(payload, task_id)

    try:
        # Set up progress context so pipeline nodes can publish via Zenoh
        set_context(bridge, task_id)
        bridge.publish_progress(task_id, "pipeline", "started",
                                message="已发送请求到 HMTA Service，开始生成管线…")

        final_state = await graph.ainvoke(
            initial_state,
            config={"callbacks": [_make_progress_callback(task_id, bridge)]},
        )

        result = build_task_record(task_id, final_state)
        _store_task_record(result)

        if result.status != "loaded":
            logger.warning("Generation produced invalid BT: task_id=%s", task_id)
            bridge.publish_generation_error(task_id, result.error or "Behavior tree validation failed")
            return result

        if _state.engine is None:
            raise RuntimeError("Execution engine is not available")

        _state.engine.load(
            bt_json=result.behavior_tree or {},
            bb_init=result.blackboard_init,
            fsm_defs=result.fsm_definitions,
        )

        n_nodes = len((result.behavior_tree or {}).get("nodes", {}))
        publish_step("bt_loaded", "completed",
                     message=f"行为树已加载, {n_nodes} 个节点, 等待审批执行")

        bridge.publish_generation_result(task_id, build_result_payload(result))
        logger.info(
            "Generation completed and BT loaded (execution not auto-started): task_id=%s",
            task_id,
        )
        return result

    except Exception as exc:
        logger.exception("Generation failed: task_id=%s", task_id)
        failure = build_task_record(task_id, locals().get("final_state", {}), error=str(exc))
        _store_task_record(failure)
        bridge.publish_generation_error(task_id, str(exc))
        return failure


def _log_generation_future(task_id: str, future: Future) -> None:
    """Log any unexpected scheduling failure after handing off to the main loop."""
    try:
        future.result()
    except Exception:
        logger.exception("Background generation task crashed: task_id=%s", task_id)


def _make_progress_callback(task_id: str, bridge: ZenohBridge):
    """Create a LangChain callback that publishes step progress to Zenoh."""
    from langchain_core.callbacks import BaseCallbackHandler

    class ProgressCallback(BaseCallbackHandler):
        def on_chain_start(self, serialized, inputs, **kwargs):
            name = (serialized or {}).get("name", "unknown")
            bridge.publish_progress(task_id, name, "started")

        def on_chain_end(self, outputs, **kwargs):
            pass   # step-level "completed" is published inside each node

    return ProgressCallback()


# ── Entity registry handlers ───────────────────────────────────────────────────

def _resolve_human_profile(entity_id: str, data: dict) -> dict:
    """Look up the human profile in human-profiles.yaml using a three-step strategy.

    1. ``metadata.profile`` — explicit hint UE can set without changing its schema
       e.g.  metadata: { "profile": "operator-01" }
    2. ``entity_id`` — direct key match (works when IDs are clean like "operator-01")
    3. ``display_name`` — fallback for UE class-name entity IDs
    """
    metadata = data.get("metadata") or {}

    # 1. Explicit profile hint in metadata
    hint = metadata.get("profile") or metadata.get("profile_id")
    if hint and hint in _human_profiles:
        logger.info("[Registry] %s: profile resolved via metadata.profile = '%s'", entity_id, hint)
        return _human_profiles[hint]

    # 2. Direct entity_id match
    if entity_id in _human_profiles:
        return _human_profiles[entity_id]

    # 3. display_name match (UE class names often embed a meaningful name)
    display_name = data.get("display_name", "")
    for key, prof in _human_profiles.items():
        if prof.get("display_name") == display_name or key == display_name:
            logger.info("[Registry] %s: profile resolved via display_name = '%s'", entity_id, display_name)
            return prof

    return {}


def _on_entity_registry(entity_id: str, data: dict) -> None:
    """Handle entity registration messages from UE5 / mock tools.

    - Human: merges static device config from human-profiles.yaml when
      the registration lacks ``devices``, then calls
      ``register_human_with_devices()`` to build hypergraph nodes.
    - Robot: delegates to ``register_entity()`` for capability indexing.
    - Both paths also sync the legacy CommandResolver.

    UE sends human entities using a machine-registration template, so
    ``machine_type`` may be ``MT_ROBOT`` even for humans — ``category``
    (``ENTITY_HUMAN``) takes precedence for human detection.
    """
    category = data.get("category", "")
    entity_type = data.get("entity_type", "")
    action = data.get("action", "REG_REGISTER")

    if action not in ("REG_REGISTER", "register"):
        return  # ignore unregister / unknown actions here

    # category is the authoritative discriminator; machine_type may be wrong for humans
    is_human = category in ("ENTITY_HUMAN", "human") or entity_type == "human"
    is_object = category in ("ENTITY_OBJECT", "object") and not is_human

    # ── Device registration (ENTITY_OBJECT + metadata.owner + metadata.device_type) ──
    # UE registers wearable devices as objects with an owner link.
    # Route them into the capability registry as device nodes under the owner human.
    if is_object:
        metadata = data.get("metadata") or {}
        owner_id: str = metadata.get("owner", "")
        device_type: str = metadata.get("device_type") or metadata.get("deviceType", "")
        if owner_id and device_type:
            # Look up channel config for this device from human-profiles.yaml
            profile = _resolve_human_profile(owner_id, {"entity_id": owner_id})
            profile_devices: list[dict] = profile.get("devices", [])
            channels: list[str] = []
            for pd in profile_devices:
                if pd.get("type") == device_type or pd.get("device_id") == entity_id:
                    channels = pd.get("channels", [])
                    break

            _state.capability_registry.update_device_status(
                owner_id,
                [{"device_id": entity_id, "status": "online", "battery": 1.0}],
            )
            logger.info(
                "[Registry] %s: wearable device (%s) of %s — channels: %s",
                entity_id, device_type, owner_id, channels or "unknown",
            )
            return  # Do not register as a standalone object entity

    if is_human:
        payload = {"entity_id": entity_id, **data}

        # Supplement missing device/cognitive data from human-profiles.yaml
        if not data.get("devices"):
            profile = _resolve_human_profile(entity_id, data)
            if profile:
                payload.setdefault("authority_level", profile.get("authority_level", "operator"))
                payload.setdefault("role", profile.get("role", data.get("role", "")))
                payload["devices"] = profile.get("devices", [])
                if not payload.get("cognitive_profile"):
                    payload["cognitive_profile"] = profile.get("cognitive_profile", {})
                # Preserve UE metadata but merge profile metadata for missing keys
                merged_meta = {**profile.get("metadata", {}), **(payload.get("metadata") or {})}
                payload["metadata"] = merged_meta
                logger.info(
                    "[Registry] %s → profile '%s': supplemented %d device(s)",
                    entity_id, profile.get("display_name", "?"), len(payload["devices"]),
                )
            else:
                logger.warning(
                    "[Registry] %s: no profile match (tried metadata.profile / entity_id / display_name) — "
                    "add metadata.profile='<profile_key>' in UE to link a profile",
                    entity_id,
                )

        if payload.get("devices"):
            _state.capability_registry.register_human_with_devices(payload)
        else:
            # Register entity node only (no capability edges yet)
            _state.capability_registry.register_entity(payload)

    else:
        # Robot registration
        payload = {"entity_id": entity_id, **data}
        if data.get("structured_capabilities") or data.get("capabilities"):
            _state.capability_registry.register_entity(payload)

    # Legacy sync for command_resolver
    if _state.command_resolver:
        cr_payload = {"entity_id": entity_id, **data}
        if is_human:
            cr_payload["capabilities"] = list(_HUMAN_DIRECTIVE_CAPABILITIES)
            cr_payload["entity_type"] = "human"
        elif not is_object:
            cr_payload["entity_type"] = "robot"
        _state.command_resolver.register_entity(cr_payload)

    logger.debug("[Registry] processed: %s (human=%s)", entity_id, is_human)


def _on_entity_state(entity_id: str, data: dict) -> None:
    """Keep schema/capability registries current from Zenoh entity state."""
    payload = {"entity_id": entity_id, **data}

    # --- CapabilityRegistry (hypergraph) sync ---
    category = data.get("category", "")
    entity_type = data.get("entity_type", "")
    is_human = category == "ENTITY_HUMAN" or entity_type == "human"

    if is_human:
        # Update device status if included in state message
        device_status_list = data.get("device_status", [])
        if device_status_list:
            _state.capability_registry.update_device_status(entity_id, device_status_list)
        # Register/refresh human if full devices info present
        if data.get("devices"):
            _state.capability_registry.register_human_with_devices(payload)
    else:
        # Robot: update capabilities from structured_capabilities / capabilities fields
        if data.get("structured_capabilities") or data.get("capabilities"):
            _state.capability_registry.register_entity(payload)

    # --- Legacy CommandResolver sync (keeps command dispatch working) ---
    if _state.command_resolver:
        if is_human:
            payload["capabilities"] = list(_HUMAN_DIRECTIVE_CAPABILITIES)
            payload["entity_type"] = "human"
        else:
            payload["entity_type"] = "robot"
        _state.command_resolver.register_entity(payload)


# ── CLI entrypoint ─────────────────────────────────────────────────────────────

def main() -> None:
    uvicorn.run(
        "app.main:app_fastapi",
        host=settings.service_host,
        port=settings.service_port,
        reload=False,
        log_level=settings.log_level.lower(),
    )


if __name__ == "__main__":
    main()
