"""BT Builder node — generates or repairs the Behavior Tree JSON."""

from __future__ import annotations

import json
import logging
import time
from pathlib import Path

from langchain_core.output_parsers import StrOutputParser
from langchain_core.prompts import ChatPromptTemplate
from langchain_openai import ChatOpenAI

from app.config import settings
from app.generation.graph.json_utils import extract_behavior_tree
from app.generation.graph.progress import publish_step
from app.generation.graph.state import GenerationState

logger = logging.getLogger(__name__)

PROMPT_BUILD_PATH = Path(__file__).parent.parent / "prompts" / "bt_builder.md"
PROMPT_FIX_PATH = Path(__file__).parent.parent / "prompts" / "bt_fix.md"

_INLINE_BUILD_PROMPT = """You are a behavior tree architect for robot/human task allocation.

Given a task plan and entity capabilities, generate a behavior tree as a JSON object.
The tree must use node types: sequence, selector, parallel, condition, action, humanGate, timeout, retry.
CRITICAL: The "intent" field of action nodes must be copied verbatim from the capability id listed below. If listed as "some_id (中文名)", use "some_id".

Entity Capabilities:
{capabilities}

Task Plan:
{task_plan}

Return ONLY a JSON object matching the BehaviorTree schema:
{{
  "tree_id": "bt_<task_id>",
  "root_id": "<node_id>",
  "nodes": {{
    "<node_id>": {{
      "node_id": "<id>",
      "type": "<type>",
      "name": "<name>",
      "children": [],
      "intent": "<capability_id from above>",
      "entity": "<entity_id>",
      "params": {{}}
    }}
  }},
  "metadata": {{}}
}}"""

_INLINE_FIX_PROMPT = """You are a behavior tree repair specialist.

The following behavior tree failed validation. Fix ONLY the violated nodes.
Do NOT restructure unrelated parts of the tree.

Current behavior tree:
{behavior_tree}

Violations to fix:
{violations}

Return ONLY the corrected JSON object (same schema as input)."""


def _extract_capabilities(entities: list[dict]) -> list[dict]:
    result = []
    for e in entities:
        caps = []
        for c in e.get("capabilities", []):
            if isinstance(c, str):
                caps.append(c)
            elif isinstance(c, dict):
                caps.append(c.get("id") or c.get("name") or str(c))
            else:
                caps.append(str(c))
        result.append({
            "entity_id": e.get("entity_id"),
            "entity_type": e.get("entity_type") or e.get("type"),
            "capabilities": caps,
        })
    return result


def _load_prompt(path: Path, fallback: str) -> str:
    return path.read_text(encoding="utf-8") if path.exists() else fallback


def _build_chain(model: str, template: str):
    llm = ChatOpenAI(
        model=model,
        api_key=settings.openai_api_key or None,
        base_url=settings.openai_base_url or None,
        temperature=0,
    )
    prompt = ChatPromptTemplate.from_template(template)
    return prompt | llm | StrOutputParser()


async def bt_builder_node(state: GenerationState) -> dict:
    """LangGraph node: BT Builder (initial build or repair)."""
    t0 = time.monotonic()
    task_id = state.get("task_id", "unknown")
    violations = state.get("violations")
    is_repair = bool(violations)
    model = state.get("fixer_model", settings.fixer_model) if is_repair else state.get(
        "builder_model", settings.builder_model
    )

    logger.info("[%s] bt_builder started (repair=%s, model=%s)", task_id, is_repair, model)
    iteration = state.get("iteration_count", 0)
    max_iters = state.get("max_iterations", 3)
    if is_repair:
        publish_step(
            "bt_builder", "started",
            message=f"LLM 修复行为树 (repair, model={model})…",
            iteration=iteration + 1, max_iterations=max_iters,
        )
    else:
        publish_step(
            "bt_builder", "started",
            message=f"LLM 构建行为树 (model={model})…",
            iteration=iteration + 1, max_iterations=max_iters,
        )

    if is_repair:
        template = _load_prompt(PROMPT_FIX_PATH, _INLINE_FIX_PROMPT)
        context = {
            "behavior_tree": json.dumps(state.get("behavior_tree", {}), ensure_ascii=False, indent=2),
            "violations": json.dumps(violations, ensure_ascii=False, indent=2),
        }
    else:
        template = _load_prompt(PROMPT_BUILD_PATH, _INLINE_BUILD_PROMPT)
        context = {
            "capabilities": json.dumps(
                _extract_capabilities(state.get("entities", [])), ensure_ascii=False, indent=2
            ),
            "task_plan": json.dumps(state.get("task_plan", {}), ensure_ascii=False, indent=2),
        }

    chain = _build_chain(model, template)
    raw_output = await chain.ainvoke(context)

    elapsed_ms = int((time.monotonic() - t0) * 1000)
    logger.info("[%s] bt_builder completed in %dms (repair=%s)", task_id, elapsed_ms, is_repair)

    behavior_tree_dict = extract_behavior_tree(raw_output)
    n_nodes = len((behavior_tree_dict or {}).get("nodes", {}))
    publish_step(
        "bt_builder", "completed",
        duration_ms=elapsed_ms,
        message=f"行为树已{'修复' if is_repair else '构建'}, {n_nodes} 个节点",
        iteration=iteration + 1, max_iterations=max_iters,
    )

    trace_entry = {
        "step": "bt_builder",
        "status": "completed",
        "repair": is_repair,
        "elapsed_ms": elapsed_ms,
        "node_count": len((behavior_tree_dict or {}).get("nodes", {})),
    }

    return {
        "behavior_tree": behavior_tree_dict,
        "violations": None,                            # clear previous violations
        "iteration_count": state.get("iteration_count", 0) + 1,
        "generation_trace": [*state.get("generation_trace", []), trace_entry],
    }
