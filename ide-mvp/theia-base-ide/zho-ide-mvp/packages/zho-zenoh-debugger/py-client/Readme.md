# 1. 安装依赖
pip install -r requirements.txt

# 2. 编译 protobuf (可选，不编译则自动用 JSON 模式)
python compile_proto.py

# 3. 发送示例消息
python zenoh_client.py demo

# 4. 发布自定义消息 (自动根据 topic 匹配 proto type)
python zenoh_client.py pub zho/entity/registry '{"entityId":"uav-002","displayName":"无人机Beta"}'

# 5. 指定 proto type 发布
python zenoh_client.py pub zho/entity/registry -p zho.MachineRegistration '{"entityId":"uav-002"}'

# 6. 重复发布 (模拟高频状态上报，每 0.5 秒一次，共 20 次)
python zenoh_client.py pub zho/entity/robot-001/state '{\"entityId\":\"robot-001\",\"pose\":{\"x\":100,\"y\":200,\"z\":0}}' --repeat 3 --interval 0.5

# 7. 订阅所有消息
python zenoh_client.py sub "zho/**"

# 8. 列出所有消息类型
python zenoh_client.py list