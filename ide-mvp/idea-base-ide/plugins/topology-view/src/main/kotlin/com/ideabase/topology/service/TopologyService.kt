package com.ideabase.topology.service

import com.ideabase.core.device.DeviceType
import com.ideabase.devicehub.service.DeviceHubService
import com.ideabase.topology.model.*
import com.intellij.openapi.Disposable
import com.intellij.openapi.application.ApplicationManager
import com.intellij.openapi.components.Service
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.*
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import java.awt.geom.Point2D
import java.io.File
import java.util.UUID

/**
 * 拓扑服务
 */
@Service(Service.Level.APP)
class TopologyService : Disposable {
    
    private val scope = CoroutineScope(Dispatchers.Default + SupervisorJob())
    
    private val _topologies = MutableStateFlow<List<Topology>>(emptyList())
    val topologies: StateFlow<List<Topology>> = _topologies.asStateFlow()
    
    private val _activeTopology = MutableStateFlow<Topology?>(null)
    val activeTopology: StateFlow<Topology?> = _activeTopology.asStateFlow()
    
    private val _nodeStates = MutableStateFlow<Map<String, NodeConnectionState>>(emptyMap())
    val nodeStates: StateFlow<Map<String, NodeConnectionState>> = _nodeStates.asStateFlow()
    
    private val json = Json {
        prettyPrint = true
        ignoreUnknownKeys = true
        encodeDefaults = true
    }
    
    init {
        // 监听设备状态变化，更新节点状态
        scope.launch {
            try {
                val deviceHubService = DeviceHubService.getInstance()
                deviceHubService.devices.collect { devices ->
                    val states = devices.associate { device ->
                        device.deviceId to NodeConnectionState(
                            nodeId = device.deviceId,
                            status = when (device.status) {
                                com.ideabase.grpc.device.DeviceStatus.DEVICE_STATUS_ONLINE -> ConnectionStatus.CONNECTED
                                com.ideabase.grpc.device.DeviceStatus.DEVICE_STATUS_OFFLINE -> ConnectionStatus.DISCONNECTED
                                com.ideabase.grpc.device.DeviceStatus.DEVICE_STATUS_CONNECTING -> ConnectionStatus.CONNECTING
                                else -> ConnectionStatus.UNKNOWN
                            },
                            lastUpdated = System.currentTimeMillis()
                        )
                    }
                    _nodeStates.value = states
                }
            } catch (e: Exception) {
                // DeviceHubService 可能不可用
            }
        }
    }
    
    /**
     * 检查设备是否在线
     */
    fun isDeviceOnline(deviceId: String): Boolean {
        val state = _nodeStates.value[deviceId]
        return state?.status == ConnectionStatus.CONNECTED
    }
    
    /**
     * 创建新拓扑
     */
    fun createTopology(name: String): Topology {
        val topology = Topology(
            id = UUID.randomUUID().toString(),
            name = name
        )
        
        // 添加 IDE 中心节点
        topology.addNode(TopologyNode.create(
            id = "ide-center",
            name = "IdeaBase IDE",
            type = NodeType.IDE_CENTER,
            position = Point2D.Double(400.0, 300.0)
        ))
        
        _topologies.update { it + topology }
        return topology
    }
    
    /**
     * 从设备自动生成拓扑
     */
    suspend fun generateFromDevices(): Topology {
        val topology = Topology(
            id = UUID.randomUUID().toString(),
            name = "Auto-Generated Topology"
        )
        
        // 添加 IDE 中心节点
        val ideCenterNode = TopologyNode.create(
            id = "ide-center",
            name = "IdeaBase IDE",
            type = NodeType.IDE_CENTER,
            position = Point2D.Double(400.0, 300.0)
        )
        topology.addNode(ideCenterNode)
        
        // 从设备列表生成节点
        try {
            val deviceHubService = DeviceHubService.getInstance()
            val devices = deviceHubService.devices.value
            val angleStep = if (devices.isNotEmpty()) 360.0 / devices.size else 0.0
            val radius = 200.0
            
            devices.forEachIndexed { index, device ->
                val angle = Math.toRadians(angleStep * index - 90)
                val x = 400.0 + radius * Math.cos(angle)
                val y = 300.0 + radius * Math.sin(angle)
                
                val node = TopologyNode.create(
                    id = device.deviceId,
                    name = device.name,
                    type = NodeType.DEVICE,
                    deviceType = mapDeviceType(device.deviceType),
                    deviceId = device.deviceId,
                    position = Point2D.Double(x, y)
                )
                topology.addNode(node)
                
                // 添加到 IDE 中心的连接
                topology.addEdge(TopologyEdge(
                    id = "edge-${device.deviceId}",
                    sourceNodeId = "ide-center",
                    targetNodeId = device.deviceId
                ))
            }
        } catch (e: Exception) {
            // DeviceHubService 可能不可用
        }
        
        _topologies.update { it + topology }
        _activeTopology.value = topology
        
        return topology
    }
    
    /**
     * 设置活动拓扑
     */
    fun setActiveTopology(topology: Topology?) {
        _activeTopology.value = topology
    }
    
    /**
     * 添加节点
     */
    fun addNode(topologyId: String, node: TopologyNode) {
        _topologies.update { topologies ->
            topologies.map { topo ->
                if (topo.id == topologyId) {
                    topo.copy().also { it.addNode(node) }
                } else topo
            }
        }
    }
    
    /**
     * 移除节点
     */
    fun removeNode(topologyId: String, nodeId: String) {
        _topologies.update { topologies ->
            topologies.map { topo ->
                if (topo.id == topologyId) {
                    topo.copy().also { it.removeNode(nodeId) }
                } else topo
            }
        }
    }
    
    /**
     * 添加边
     */
    fun addEdge(topologyId: String, edge: TopologyEdge) {
        _topologies.update { topologies ->
            topologies.map { topo ->
                if (topo.id == topologyId) {
                    topo.copy().also { it.addEdge(edge) }
                } else topo
            }
        }
    }
    
    /**
     * 移除边
     */
    fun removeEdge(topologyId: String, edgeId: String) {
        _topologies.update { topologies ->
            topologies.map { topo ->
                if (topo.id == topologyId) {
                    topo.copy().also { it.removeEdge(edgeId) }
                } else topo
            }
        }
    }
    
    /**
     * 保存拓扑到文件
     */
    fun saveTopology(topology: Topology, file: File) {
        val config = TopologyConfig(topology = topology)
        val content = json.encodeToString(config)
        file.writeText(content)
    }
    
    /**
     * 从文件加载拓扑
     */
    fun loadTopology(file: File): Topology? {
        return try {
            val content = file.readText()
            val config = json.decodeFromString<TopologyConfig>(content)
            val topology = config.topology
            _topologies.update { it + topology }
            topology
        } catch (e: Exception) {
            null
        }
    }
    
    /**
     * 获取节点状态
     */
    fun getNodeState(nodeId: String): NodeConnectionState? = _nodeStates.value[nodeId]
    
    private fun mapDeviceType(grpcType: com.ideabase.grpc.device.DeviceType): DeviceType = when (grpcType) {
        com.ideabase.grpc.device.DeviceType.DEVICE_TYPE_XR_HEADSET -> DeviceType.XR_HEADSET
        com.ideabase.grpc.device.DeviceType.DEVICE_TYPE_DRONE_UAV -> DeviceType.DRONE_UAV
        com.ideabase.grpc.device.DeviceType.DEVICE_TYPE_ROBOT_ROS2 -> DeviceType.ROBOT_ROS2
        com.ideabase.grpc.device.DeviceType.DEVICE_TYPE_MCU_SENSOR -> DeviceType.MCU_SENSOR
        com.ideabase.grpc.device.DeviceType.DEVICE_TYPE_ANDROID_DEVICE -> DeviceType.ANDROID_DEVICE
        else -> DeviceType.UNKNOWN
    }
    
    override fun dispose() {
        scope.cancel()
    }
    
    companion object {
        fun getInstance(): TopologyService =
            ApplicationManager.getApplication().getService(TopologyService::class.java)
    }
}

/**
 * 节点连接状态
 */
data class NodeConnectionState(
    val nodeId: String,
    val status: ConnectionStatus,
    val lastUpdated: Long,
    val latencyMs: Long? = null,
    val errorMessage: String? = null
)

/**
 * 连接状态
 */
enum class ConnectionStatus {
    CONNECTED,
    DISCONNECTED,
    CONNECTING,
    ERROR,
    UNKNOWN
}
