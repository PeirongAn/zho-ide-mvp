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

  # 发送预置的示例消息
  python zenoh_client.py demo
"""

import argparse
import json
import os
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
        {
            "desc": "注册机器人 robot-001",
            "topic": "zho/entity/registry",
            "proto": "zho.MachineRegistration",
            "data": {
                "entityId": "robot-001",
                "displayName": "巡逻机器人 Alpha",
                "machineType": "MT_ROBOT",
                "capabilities": ["locomotion", "lidar", "camera"],
                "action": "REG_REGISTER",
            },
        },
        {
            "desc": "机器人状态上报",
            "topic": "zho/entity/robot-001/state",
            "proto": "zho.MachineStateUpdate",
            "data": {
                "entityId": "robot-001",
                "pose": {"x": 100.5, "y": 200.3, "z": 0.0},
                "yaw": 45.0,
                "state": "ELS_MOVING",
                "velocity": {"linearX": 1.5, "linearY": 0.0, "angularZ": 0.1},
                "battery": 0.85,
                "timestamp": ts,
            },
        },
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
    sub.add_parser("demo", help="发送预置示例消息")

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
    }
    handlers[args.command](args)


if __name__ == "__main__":
    main()
