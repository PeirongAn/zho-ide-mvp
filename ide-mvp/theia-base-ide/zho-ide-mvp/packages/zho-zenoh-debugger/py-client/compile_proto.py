#!/usr/bin/env python3
"""
编译 .proto 文件为 Python 模块。
运行: python compile_proto.py
"""

import subprocess
import sys
import os

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
PROTO_ROOT = os.path.normpath(os.path.join(SCRIPT_DIR, "..", "..", "..", "proto"))
OUT_DIR = os.path.join(SCRIPT_DIR, "generated")

PROTO_FILES = [
    os.path.join(PROTO_ROOT, "sub", "common.proto"),
    os.path.join(PROTO_ROOT, "sub", "human.proto"),
    os.path.join(PROTO_ROOT, "sub", "machine.proto"),
    os.path.join(PROTO_ROOT, "sub", "object.proto"),
    os.path.join(PROTO_ROOT, "sub", "task.proto"),
]


def main():
    os.makedirs(OUT_DIR, exist_ok=True)

    missing = [f for f in PROTO_FILES if not os.path.exists(f)]
    if missing:
        print(f"[ERROR] Proto files not found:\n  " + "\n  ".join(missing))
        print(f"\nExpected proto root: {PROTO_ROOT}")
        sys.exit(1)

    try:
        from grpc_tools import protoc as _  # noqa: F401
    except ImportError:
        print("[ERROR] grpcio-tools not installed. Run: pip install grpcio-tools")
        sys.exit(1)

    cmd = [
        sys.executable, "-m", "grpc_tools.protoc",
        f"--proto_path={PROTO_ROOT}",
        f"--python_out={OUT_DIR}",
    ] + PROTO_FILES

    print(f"Proto root : {PROTO_ROOT}")
    print(f"Output dir : {OUT_DIR}")
    print(f"Compiling {len(PROTO_FILES)} proto files...")

    result = subprocess.run(cmd, capture_output=True, text=True)
    if result.returncode != 0:
        print(f"[ERROR] protoc failed:\n{result.stderr}")
        sys.exit(1)

    # protoc 生成的 import 路径是 sub.xxx_pb2，需要修复为相对导入
    generated_files = [
        os.path.join(OUT_DIR, "sub", f)
        for f in os.listdir(os.path.join(OUT_DIR, "sub"))
        if f.endswith("_pb2.py")
    ] if os.path.isdir(os.path.join(OUT_DIR, "sub")) else []

    for fpath in generated_files:
        with open(fpath, "r", encoding="utf-8") as f:
            content = f.read()
        content = content.replace(
            "from sub import ", "from . import "
        ).replace(
            "from sub.", "from ."
        )
        with open(fpath, "w", encoding="utf-8") as f:
            f.write(content)

    # 确保 sub/ 目录有 __init__.py
    sub_dir = os.path.join(OUT_DIR, "sub")
    if os.path.isdir(sub_dir):
        init_file = os.path.join(sub_dir, "__init__.py")
        if not os.path.exists(init_file):
            open(init_file, "w").close()

    print("\n[OK] Proto compilation complete!")
    print(f"     Generated files in: {OUT_DIR}/sub/")

    # 列出生成的文件
    if os.path.isdir(sub_dir):
        for f in sorted(os.listdir(sub_dir)):
            if f.endswith(".py"):
                print(f"       - sub/{f}")


if __name__ == "__main__":
    main()
