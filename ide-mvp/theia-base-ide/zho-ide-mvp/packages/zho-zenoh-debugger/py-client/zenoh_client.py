#!/usr/bin/env python3
"""
Zho IDE — Zenoh Python Client

向 Zenoh router 发布/订阅 protobuf 或 JSON 消息的命令行工具。

用法:
  # 发布 JSON 消息
  python zenoh_client.py pub zho/entity/registry '{"entityId":"robot-001","displayName":"测试机器人"}'

  # 发布 protobuf 消息 (需先 python compile_proto.py)
  python zenoh_client.py pub zho/entity/registry -p zho.MachineRegistration '{"entityId":"robot-001"}'

  # 重复发布 (每秒一次, 共 10 次)
  python zenoh_client.py pub zho/entity/robot-001/state '{"entityId":"robot-001"}' --repeat 10 --interval 1

  # 订阅所有 zho 消息
  python zenoh_client.py sub "zho/**"

  # 列出 manifest 中所有消息类型
  python zenoh_client.py list

  # 发送预置的示例消息 (含人类 + 机器人注册/状态)
  python zenoh_client.py demo

  # 与 UE 共存：只模拟设备层电量/掉线 (UE 负责 pose/cognitive)
  python zenoh_client.py mock-devices
  python zenoh_client.py mock-devices --entity operator-01 --interval 3
  python zenoh_client.py mock-devices --glove-offline-at 30   # 30秒后手套掉线测试降级

  # 无 UE 独立测试：完整模拟操作员所有状态 (pose + cognitive + devices)
  python zenoh_client.py mock-human
  python zenoh_client.py mock-human --entity operator-01 --interval 2 --duration 300
  python zenoh_client.py mock-human --glove-offline-at 30
"""

import argparse
import json
import math
import os
import random
import sys
import time

import zenoh

# ---------------------------------------------------------------------------
# Paths
# ---------------------------------------------------------------------------
SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
MANIFEST_PATH = os.path.normpath(
    os.path.join(SCRIPT_DIR, "..", "src", "generated", "zenoh-debug-manifest.json")
)
GENERATED_DIR = os.path.join(SCRIPT_DIR, "generated")

# ---------------------------------------------------------------------------
# Protobuf support (optional — gracefully degrades to JSON)
# ---------------------------------------------------------------------------
_proto_modules = {}
_proto_available = False

def _load_proto_modules():
    global _proto_available, _proto_modules
    try:
        sys.path.insert(0, GENERATED_DIR)
        from generated.sub import common_pb2, human_pb2, machine_pb2, object_pb2, task_pb2  # noqa
        _proto_modules = {
            "common": common_pb2,
            "human": human_pb2,
            "machine": machine_pb2,
            "object": object_pb2,
            "task": task_pb2,
        }
        _proto_available = True
    except ImportError:
        _proto_available = False

_load_proto_modules()


def _get_proto_class(proto_type: str):
    """根据 'zho.MachineRegistration' 找到对应的 protobuf Message class。"""
    if not _proto_available:
        return None
    name = proto_type.rsplit(".", 1)[-1]
    for mod in _proto_modules.values():
        if hasattr(mod, name):
            return getattr(mod, name)
    return None


def encode_message(proto_type: str, data: dict) -> tuple[bytes, str]:
    """编码消息。返回 (payload_bytes, encoding_label)。"""
    if _proto_available and proto_type:
        cls = _get_proto_class(proto_type)
        if cls:
            from google.protobuf import json_format
            msg = json_format.ParseDict(data, cls())
            return msg.SerializeToString(), "protobuf"
    return json.dumps(data, ensure_ascii=False).encode("utf-8"), "JSON"


def decode_message(proto_type: str, raw: bytes) -> dict:
    """解码消息。先尝试 protobuf，再尝试 JSON。"""
    if _proto_available and proto_type:
        cls = _get_proto_class(proto_type)
        if cls:
            try:
                from google.protobuf import json_format
                msg = cls()
                msg.ParseFromString(raw)
                return json_format.MessageToDict(msg, preserving_proto_field_name=True)
            except Exception:
                pass
    try:
        return json.loads(raw.decode("utf-8"))
    except Exception:
        return {"_raw_hex": raw[:128].hex(), "_raw_size": len(raw)}


# ---------------------------------------------------------------------------
# Manifest
# ---------------------------------------------------------------------------
def load_manifest() -> dict | None:
    if os.path.exists(MANIFEST_PATH):
        with open(MANIFEST_PATH, "r", encoding="utf-8") as f:
            return json.load(f)
    return None


def find_node_by_topic(topic: str) -> dict | None:
    """在 manifest 中按 topic 模糊匹配节点，用于自动推断 proto type。"""
    manifest = load_manifest()
    if not manifest:
        return None
    for node in manifest.get("nodes", []):
        pattern = node["zenohTopic"]
        # 简单匹配：把 {param} 替换为通配
        parts_pattern = pattern.split("/")
        parts_topic = topic.split("/")
        if len(parts_pattern) != len(parts_topic):
            continue
        match = all(
            pp.startswith("{") or pp == pt
            for pp, pt in zip(parts_pattern, parts_topic)
        )
        if match:
            return node
    return None


# ---------------------------------------------------------------------------
# Commands
# ---------------------------------------------------------------------------
def _open_session(endpoint: str) -> zenoh.Session:
    cfg = zenoh.Config.from_json5(json.dumps({
        "connect": {"endpoints": [endpoint]}
    }))
    return zenoh.open(cfg)


def _load_json_data(args) -> dict:
    """从 --file 或位置参数加载 JSON 数据。"""
    if hasattr(args, "file") and args.file:
        if args.file == "-":
            raw = sys.stdin.read()
        else:
            with open(args.file, "r", encoding="utf-8") as f:
                raw = f.read()
    elif hasattr(args, "data") and args.data:
        raw = args.data
    else:
        print("[ERROR] 需要提供 JSON 数据 (位置参数或 --file)")
        sys.exit(1)

    try:
        return json.loads(raw)
    except json.JSONDecodeError as e:
        print(f"[ERROR] JSON 解析失败: {e}")
        print(f"        收到的原始字符串: {raw!r}")
        print()
        print("  提示: PowerShell 会吞掉双引号，请用以下方式之一:")
        print('    1) 转义引号:  \'{\\\"key\\\":\\\"value\\\"}\'')
        print("    2) 从文件读:  --file data.json")
        print("    3) 从 stdin:  echo '{\"key\":\"value\"}' | python zenoh_client.py pub topic --file -")
        sys.exit(1)


def cmd_publish(args):
    data = _load_json_data(args)

    proto_type = args.proto
    if not proto_type:
        node = find_node_by_topic(args.topic)
        if node:
            proto_type = node["protoType"]
            print(f"[AUTO] Matched proto type: {proto_type}")

    payload, enc = encode_message(proto_type, data)

    with _open_session(args.connect) as session:
        for i in range(args.repeat):
            session.put(args.topic, payload)
            seq = f" [{i+1}/{args.repeat}]" if args.repeat > 1 else ""
            print(f"[OK] Published to '{args.topic}'{seq} ({len(payload)} bytes, {enc})")
            if i < args.repeat - 1:
                time.sleep(args.interval)

    if args.repeat == 1:
        print(f"     Data: {json.dumps(data, ensure_ascii=False)}")


def cmd_subscribe(args):
    count = [0]

    def listener(sample):
        count[0] += 1
        key = str(sample.key_expr)
        raw = bytes(sample.payload)

        proto_type = args.proto
        if not proto_type:
            node = find_node_by_topic(key)
            if node:
                proto_type = node["protoType"]

        decoded = decode_message(proto_type, raw)

        ts = time.strftime("%H:%M:%S")
        label = f" ({proto_type})" if proto_type else ""
        print(f"\n[{ts}] #{count[0]} | {key} | {len(raw)} bytes{label}")
        print(f"  {json.dumps(decoded, ensure_ascii=False, indent=2)}")

    with _open_session(args.connect) as session:
        session.declare_subscriber(args.topic, listener)
        print(f"Subscribing to '{args.topic}' ...")
        print(f"Proto decode: {args.proto or 'auto (by topic matching)'}")
        print("Press Ctrl+C to stop.\n")
        try:
            while True:
                time.sleep(0.5)
        except KeyboardInterrupt:
            print(f"\nStopped. Total received: {count[0]}")


def cmd_list(_args):
    manifest = load_manifest()
    if not manifest:
        print(f"[ERROR] Manifest not found at {MANIFEST_PATH}")
        return

    print(f"Proto version : {manifest.get('protoVersion')}")
    print(f"Node count    : {manifest.get('nodeCount')}")
    print(f"Generated at  : {manifest.get('generatedAt')}")
    print()

    for node in manifest.get("nodes", []):
        topic = node["zenohTopic"]
        params = node.get("topicParams", [])
        if params:
            topic += f"  (params: {', '.join(params)})"
        fields = [f["name"] for f in node.get("fields", [])]

        print(f"  {node['protoType']}")
        print(f"    Topic  : {topic}")
        print(f"    Source : {node['source']}")
        if node.get("description"):
            print(f"    Desc   : {node['description']}")
        print(f"    Fields : {', '.join(fields)}")
        print()


def cmd_demo(args):
    """发送一组预置的示例消息，方便快速测试。"""
    ts = int(time.time() * 1000)

    demos = [
        # ── Robot registration ────────────────────────────────────────────
        {
            "desc": "注册机器人 robot-001 (含 param_defs)",
            "topic": "zho/entity/registry",
            "proto": "zho.MachineRegistration",
            "data": {
                "entity_id": "robot-001",
                "entityId": "robot-001",
                "display_name": "巡逻犬 Alpha",
                "displayName": "巡逻犬 Alpha",
                "category": "ENTITY_MACHINE",
                "machine_type": "MT_ROBOT",
                "machineType": "MT_ROBOT",
                "action": "REG_REGISTER",
                "capabilities": ["navigation", "patrol", "follow_by_path", "scan"],
                "structured_capabilities": [
                    {
                        "id": "navigation",
                        "name": "自主导航",
                        "mode": "MODE_AUTONOMOUS",
                        "proficiency": 0.9,
                        "params": {"max_speed": "3.0", "nav_mesh": "true"},
                        "param_defs": [
                            {"name": "target", "type": "vec3", "required": True, "source": "llm|human", "input_mode": "point_pick", "description": "目标点，UE 自行寻路"},
                            {"name": "speed", "type": "float", "required": False, "source": "llm", "input_mode": "auto", "default_value": "2.0"},
                        ],
                    },
                    {
                        "id": "patrol",
                        "name": "区域巡逻",
                        "mode": "MODE_AUTONOMOUS",
                        "proficiency": 0.85,
                        "params": {"max_waypoints": "20"},
                        "param_defs": [
                            {"name": "zone_id", "type": "string", "required": True, "source": "llm", "input_mode": "auto", "description": "巡逻区域标识"},
                            {"name": "pattern", "type": "string", "required": False, "source": "llm", "input_mode": "auto", "default_value": "perimeter", "enum": ["perimeter", "grid", "random"]},
                        ],
                    },
                    {
                        "id": "follow_by_path",
                        "name": "路径跟随",
                        "mode": "MODE_REMOTE_CONTROL",
                        "proficiency": 1.0,
                        "params": {"max_speed": "3.0"},
                        "param_defs": [
                            {"name": "waypoints", "type": "array<vec3>", "required": True, "source": "human", "input_mode": "path_draw", "description": "路径点序列"},
                            {"name": "speed", "type": "float", "required": False, "source": "llm", "input_mode": "auto", "default_value": "1.5"},
                            {"name": "loop", "type": "bool", "required": False, "source": "llm", "input_mode": "auto", "default_value": "false"},
                        ],
                    },
                    {
                        "id": "scan",
                        "name": "环境扫描",
                        "mode": "MODE_SUPERVISED",
                        "proficiency": 0.7,
                        "params": {"range_m": "30"},
                        "param_defs": [
                            {"name": "zone_id", "type": "string", "required": True, "source": "llm", "input_mode": "auto"},
                        ],
                    },
                ],
            },
        },
        # ── Human registration ────────────────────────────────────────────
        {
            "desc": "注册操作员 operator-01 (含设备 + 认知画像)",
            "topic": "zho/entity/registry",
            "proto": "",
            "data": {
                "entity_id": "operator-01",
                "display_name": "操作员张三",
                "category": "ENTITY_HUMAN",
                "role": "ROLE_OPERATOR",
                "action": "REG_REGISTER",
                "authority_level": "operator",
                "devices": [
                    {
                        "device_id": "ring_01",
                        "type": "ring",
                        "status": "online",
                        "channels": ["tap_command", "haptic_alert"],
                        "constraints": {"battery": 0.95},
                    },
                    {
                        "device_id": "xr_01",
                        "type": "xr_glasses",
                        "status": "online",
                        "channels": ["spatial_view", "ar_marking", "gaze_select", "video_feed"],
                        "constraints": {"battery": 0.80, "render_fps": "60"},
                    },
                    {
                        "device_id": "glove_01",
                        "type": "glove",
                        "status": "online",
                        "channels": ["gesture_control", "hand_tracking", "force_feedback"],
                        "constraints": {"battery": 0.70},
                    },
                ],
                "cognitive_profile": {
                    "max_concurrent_tasks": 3,
                    "decision_accuracy": 0.85,
                    "avg_response_sec": 8.0,
                },
                "metadata": {"station": "control-room-A"},
            },
        },
        # ── Robot state ───────────────────────────────────────────────────
        {
            "desc": "机器人状态上报",
            "topic": "zho/entity/robot-001/state",
            "proto": "zho.MachineStateUpdate",
            "data": {
                "entityId": "robot-001",
                "entity_id": "robot-001",
                "category": "ENTITY_MACHINE",
                "entity_type": "robot",
                "pose": {"x": 100.5, "y": 200.3, "z": 0.0},
                "yaw": 45.0,
                "state": "ELS_MOVING",
                "velocity": {"linearX": 1.5, "linearY": 0.0, "angularZ": 0.1},
                "battery": 0.85,
                "capabilities": ["navigation", "patrol", "follow_by_path", "scan"],
                "timestamp": ts,
            },
        },
        # ── Human state ──────────────────────────────────────────────────
        {
            "desc": "操作员状态上报 (含设备状态)",
            "topic": "zho/entity/operator-01/state",
            "proto": "",
            "data": {
                "entity_id": "operator-01",
                "name": "operator-01",
                "category": "ENTITY_HUMAN",
                "entity_type": "human",
                "role": "ROLE_OPERATOR",
                "skill_level": "SKILL_EXPERT",
                "pose": {"x": 50.0, "y": 80.0, "z": 0.0},
                "yaw": 0.0,
                "state": "ELS_IDLE",
                "cognitive_load": 0.3,
                "fatigue_level": 0.1,
                "current_task_count": 1,
                "device_status": [
                    {"device_id": "ring_01", "status": "online", "battery": 0.90},
                    {"device_id": "xr_01", "status": "online", "battery": 0.75},
                    {"device_id": "glove_01", "status": "online", "battery": 0.70},
                ],
                "timestamp": ts,
            },
        },
        # ── Control commands ──────────────────────────────────────────────
        {
            "desc": "传送命令",
            "topic": "zho/entity/robot-001/control/teleport",
            "proto": "zho.TeleportCommand",
            "data": {
                "entityId": "robot-001",
                "pose": {"x": 500.0, "y": 300.0, "z": 0.0},
                "yaw": 90.0,
                "timestamp": ts,
            },
        },
        {
            "desc": "路径下发",
            "topic": "zho/entity/robot-001/control/path",
            "proto": "zho.PathCommand",
            "data": {
                "entityId": "robot-001",
                "waypoints": [
                    {"x": 100.0, "y": 200.0, "z": 0.0},
                    {"x": 300.0, "y": 200.0, "z": 0.0},
                    {"x": 300.0, "y": 400.0, "z": 0.0},
                ],
                "mode": 0,
                "speed": 2.0,
                "tolerance": 50.0,
                "replace": True,
                "timestamp": ts,
            },
        },
        {
            "desc": "Agent 请求 (自然语言)",
            "topic": "zho/agent/request",
            "proto": "zho.AgentRequest",
            "data": {
                "id": f"req-{int(time.time())}",
                "source": "SOURCE_UI",
                "naturalLanguage": "让 robot-001 去坐标 (500,300) 执行巡逻任务",
                "timestamp": ts,
            },
        },
    ]

    print(f"=== Demo: sending {len(demos)} example messages ===\n")

    with _open_session(args.connect) as session:
        for i, demo in enumerate(demos, 1):
            payload, enc = encode_message(demo["proto"], demo["data"])
            session.put(demo["topic"], payload)
            print(f"  [{i}/{len(demos)}] {demo['desc']}")
            print(f"         Topic: {demo['topic']}")
            print(f"         Proto: {demo['proto']} | {len(payload)} bytes ({enc})")
            print()
            time.sleep(0.3)

    print("=== Demo complete ===")


# ---------------------------------------------------------------------------
# mock-devices: device-only state simulation (co-exist with UE)
# ---------------------------------------------------------------------------

def cmd_mock_devices(args):
    """与 UE 共存模式：只模拟设备层 device_status，不发 pose/cognitive（由 UE 负责）。

    适用场景：UE 已在线并持续上报人类位姿和认知状态，但真实穿戴设备
    （指环/XR 眼镜/手套）尚未接入，需要 mock 设备电量、在线/离线变化
    以触发 HMTA 超图的能力降级/恢复逻辑。

    用法:
        python zenoh_client.py mock-devices
        python zenoh_client.py mock-devices --entity operator-01 --interval 3
        python zenoh_client.py mock-devices --glove-offline-at 30
    """
    entity_id = args.entity
    interval = args.interval
    duration = args.duration
    glove_offline_at = getattr(args, "glove_offline_at", -1)

    devices = [
        {"device_id": "ring_01",  "battery": 0.95, "status": "online", "drain_rate": 0.001},
        {"device_id": "xr_01",   "battery": 0.80, "status": "online", "drain_rate": 0.003},
        {"device_id": "glove_01", "battery": 0.70, "status": "online", "drain_rate": 0.002},
    ]

    print(f"=== Mock Devices (co-exist mode): {entity_id} — every {interval}s for {duration}s ===")
    print("    [note] Only device_status is sent; UE handles pose & cognitive_load.")
    if glove_offline_at > 0:
        print(f"    [scenario] glove_01 will go offline at t={glove_offline_at}s")
    print()

    start = time.time()
    tick = 0

    with _open_session(args.connect) as session:
        while True:
            elapsed = time.time() - start
            if elapsed >= duration:
                break

            tick += 1
            ts = int(time.time() * 1000)

            # Battery drain for online devices
            for d in devices:
                if d["status"] == "online":
                    d["battery"] = max(0.0, d["battery"] - d["drain_rate"] * interval)
                    if d["battery"] <= 0.0:
                        d["status"] = "offline"
                        print(f"  [t={elapsed:.0f}s] ⚠ {d['device_id']} battery depleted → offline")

            # Glove offline scenario trigger
            if glove_offline_at > 0 and elapsed >= glove_offline_at:
                glove = next((d for d in devices if d["device_id"] == "glove_01"), None)
                if glove and glove["status"] == "online":
                    glove["status"] = "offline"
                    glove["battery"] = 0.0
                    print(f"  [t={elapsed:.0f}s] ⚠ glove_01 forced offline (scenario trigger)")

            # Only publish device_status — UE owns the rest of the state
            state_msg = {
                "entity_id": entity_id,
                "category": "ENTITY_HUMAN",
                "entity_type": "human",
                "device_status": [
                    {"device_id": d["device_id"], "status": d["status"], "battery": round(d["battery"], 3)}
                    for d in devices
                ],
                "timestamp": ts,
            }

            topic = f"zho/entity/{entity_id}/state"
            payload, enc = encode_message("", state_msg)
            session.put(topic, payload)

            online_count = sum(1 for d in devices if d["status"] == "online")
            batteries = " | ".join(f"{d['device_id']}: {d['battery']:.2f}" for d in devices)
            print(
                f"  [{tick:>4}] t={elapsed:>6.1f}s  devices={online_count}/3  [{batteries}]"
            )

            time.sleep(interval)

    print(f"\n=== Mock Devices complete ({tick} ticks, {elapsed:.1f}s) ===")


# ---------------------------------------------------------------------------
# mock-human: continuous human state simulation
# ---------------------------------------------------------------------------

def cmd_mock_human(args):
    """持续模拟操作员状态上报：电量衰减、认知负荷波动、设备随机掉线/恢复。

    用法:
        python zenoh_client.py mock-human
        python zenoh_client.py mock-human --entity operator-01 --interval 2 --duration 300
        python zenoh_client.py mock-human --glove-offline-at 30   # 30秒后手套掉线
    """
    entity_id = args.entity
    interval = args.interval
    duration = args.duration
    glove_offline_at = getattr(args, "glove_offline_at", -1)

    devices = [
        {"device_id": "ring_01",  "type": "ring",       "battery": 0.95, "status": "online", "drain_rate": 0.001},
        {"device_id": "xr_01",   "type": "xr_glasses", "battery": 0.80, "status": "online", "drain_rate": 0.003},
        {"device_id": "glove_01", "type": "glove",      "battery": 0.70, "status": "online", "drain_rate": 0.002},
    ]

    base_cognitive_load = 0.3
    base_fatigue = 0.1
    task_count = 1
    pose_x, pose_y = 50.0, 80.0

    print(f"=== Mock Human: {entity_id} — publishing state every {interval}s for {duration}s ===")
    if glove_offline_at > 0:
        print(f"    [scenario] glove_01 will go offline at t={glove_offline_at}s")
    print()

    start = time.time()
    tick = 0

    with _open_session(args.connect) as session:
        while True:
            elapsed = time.time() - start
            if elapsed >= duration:
                break

            tick += 1
            ts = int(time.time() * 1000)

            # --- Battery drain ---
            for d in devices:
                if d["status"] == "online":
                    d["battery"] = max(0.0, d["battery"] - d["drain_rate"] * interval)
                    if d["battery"] <= 0.0:
                        d["status"] = "offline"
                        print(f"  [t={elapsed:.0f}s] ⚠ {d['device_id']} battery depleted → offline")

            # --- Glove offline scenario ---
            if glove_offline_at > 0 and elapsed >= glove_offline_at:
                glove = next((d for d in devices if d["device_id"] == "glove_01"), None)
                if glove and glove["status"] == "online":
                    glove["status"] = "offline"
                    glove["battery"] = 0.0
                    print(f"  [t={elapsed:.0f}s] ⚠ glove_01 forced offline (scenario trigger)")

            # --- Cognitive load fluctuation (sinusoidal + noise) ---
            cognitive_load = base_cognitive_load + 0.15 * math.sin(elapsed / 30.0) + random.uniform(-0.05, 0.05)
            cognitive_load = max(0.0, min(1.0, cognitive_load))

            # --- Fatigue increases slowly ---
            fatigue = min(1.0, base_fatigue + elapsed / duration * 0.4 + random.uniform(-0.02, 0.02))

            # --- Slight position drift ---
            pose_x += random.uniform(-0.5, 0.5)
            pose_y += random.uniform(-0.5, 0.5)

            state_msg = {
                "entity_id": entity_id,
                "name": entity_id,
                "category": "ENTITY_HUMAN",
                "entity_type": "human",
                "role": "ROLE_OPERATOR",
                "skill_level": "SKILL_EXPERT",
                "pose": {"x": round(pose_x, 1), "y": round(pose_y, 1), "z": 0.0},
                "yaw": 0.0,
                "state": "ELS_IDLE",
                "cognitive_load": round(cognitive_load, 3),
                "fatigue_level": round(fatigue, 3),
                "current_task_count": task_count,
                "device_status": [
                    {"device_id": d["device_id"], "status": d["status"], "battery": round(d["battery"], 3)}
                    for d in devices
                ],
                "timestamp": ts,
            }

            topic = f"zho/entity/{entity_id}/state"
            payload, enc = encode_message("", state_msg)
            session.put(topic, payload)

            online_count = sum(1 for d in devices if d["status"] == "online")
            batteries = " | ".join(f"{d['device_id']}: {d['battery']:.2f}" for d in devices)
            print(
                f"  [{tick:>4}] t={elapsed:>6.1f}s  cog={cognitive_load:.2f}  fat={fatigue:.2f}  "
                f"devices={online_count}/3  [{batteries}]"
            )

            time.sleep(interval)

    print(f"\n=== Mock Human complete ({tick} ticks, {elapsed:.1f}s) ===")


# ---------------------------------------------------------------------------
# CLI
# ---------------------------------------------------------------------------
def main():
    parser = argparse.ArgumentParser(
        description="Zho IDE — Zenoh Python Client",
        formatter_class=argparse.RawDescriptionHelpFormatter,
    )
    parser.add_argument(
        "-c", "--connect",
        default="tcp/localhost:7447",
        help="Zenoh router endpoint (default: tcp/localhost:7447)",
    )

    sub = parser.add_subparsers(dest="command")

    # pub
    p_pub = sub.add_parser("pub", help="发布消息")
    p_pub.add_argument("topic", help="Zenoh topic, e.g. zho/entity/registry")
    p_pub.add_argument("data", nargs="?", default="", help="JSON payload string")
    p_pub.add_argument("-f", "--file", default="", help="从文件读取 JSON (用 - 表示 stdin)")
    p_pub.add_argument("-p", "--proto", default="", help="Protobuf type, e.g. zho.MachineRegistration")
    p_pub.add_argument("--repeat", type=int, default=1, help="重复发送次数 (default: 1)")
    p_pub.add_argument("--interval", type=float, default=1.0, help="重复间隔秒数 (default: 1.0)")

    # sub
    p_sub = sub.add_parser("sub", help="订阅消息")
    p_sub.add_argument("topic", help='Zenoh topic pattern, e.g. zho/**')
    p_sub.add_argument("-p", "--proto", default="", help="Protobuf type for decoding")

    # list
    sub.add_parser("list", help="列出 manifest 中所有消息类型")

    # demo
    sub.add_parser("demo", help="发送预置示例消息 (含人类 + 机器人)")

    # mock-devices
    p_md = sub.add_parser("mock-devices", help="仅模拟设备层 device_status (与 UE 共存，不发 pose/cognitive)")
    p_md.add_argument("--entity", default="operator-01", help="操作员 entity_id (default: operator-01)")
    p_md.add_argument("--interval", type=float, default=3.0, help="上报间隔秒数 (default: 3.0)")
    p_md.add_argument("--duration", type=float, default=300.0, help="模拟总时长秒数 (default: 300)")
    p_md.add_argument("--glove-offline-at", type=float, default=-1, help="手套设备在第 N 秒强制离线 (测试降级)")

    # mock-human
    p_mh = sub.add_parser("mock-human", help="持续模拟操作员状态上报 (电量衰减/设备掉线/认知波动)")
    p_mh.add_argument("--entity", default="operator-01", help="操作员 entity_id (default: operator-01)")
    p_mh.add_argument("--interval", type=float, default=2.0, help="上报间隔秒数 (default: 2.0)")
    p_mh.add_argument("--duration", type=float, default=300.0, help="模拟总时长秒数 (default: 300)")
    p_mh.add_argument("--glove-offline-at", type=float, default=-1, help="手套设备在第 N 秒强制离线 (测试降级)")

    args = parser.parse_args()

    if not args.command:
        parser.print_help()
        sys.exit(1)

    if not _proto_available:
        print("[WARN] Protobuf 模块未编译，将使用 JSON 模式。")
        print("       如需 protobuf 编码，先运行: python compile_proto.py\n")

    handlers = {
        "pub": cmd_publish,
        "sub": cmd_subscribe,
        "list": cmd_list,
        "demo": cmd_demo,
        "mock-devices": cmd_mock_devices,
        "mock-human": cmd_mock_human,
    }
    handlers[args.command](args)


if __name__ == "__main__":
    main()
