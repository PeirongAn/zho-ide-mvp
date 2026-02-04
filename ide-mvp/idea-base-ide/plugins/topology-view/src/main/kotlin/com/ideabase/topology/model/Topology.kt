package com.ideabase.topology.model

import com.ideabase.core.device.DeviceType
import kotlinx.serialization.Serializable
import kotlinx.serialization.Transient
import java.awt.geom.Point2D

/**
 * 拓扑节点类型
 */
@Serializable
enum class NodeType {
    IDE_CENTER,      // IDE 控制中心
    DEVICE,          // 物理设备
    VIRTUAL_DEVICE,  // 虚拟设备（UE 中的）
    ROUTER,          // Zenoh 路由节点
    BRIDGE,          // 协议桥接节点
    GROUP            // 设备组
}

/**
 * 节点位置（用于序列化）
 */
@Serializable
data class Position(val x: Double = 0.0, val y: Double = 0.0) {
    fun toPoint2D(): Point2D.Double = Point2D.Double(x, y)
    
    companion object {
        fun fromPoint2D(point: Point2D.Double): Position = Position(point.x, point.y)
    }
}

/**
 * 拓扑节点
 */
@Serializable
data class TopologyNode(
    val id: String,
    val name: String,
    val type: NodeType,
    val deviceTypeStr: String? = null,
    val deviceId: String? = null,
    var pos: Position = Position(),
    val metadata: MutableMap<String, String> = mutableMapOf()
) {
    @Transient
    val deviceType: DeviceType?
        get() = deviceTypeStr?.let {
            try { DeviceType.valueOf(it) } catch (e: Exception) { null }
        }
    
    @Transient
    var position: Point2D.Double
        get() = pos.toPoint2D()
        set(value) { pos = Position.fromPoint2D(value) }
    
    /**
     * 是否是设备节点
     */
    @Transient
    val isDevice: Boolean
        get() = type == NodeType.DEVICE || type == NodeType.VIRTUAL_DEVICE
    
    companion object {
        fun create(
            id: String,
            name: String,
            type: NodeType,
            deviceType: DeviceType? = null,
            deviceId: String? = null,
            position: Point2D.Double = Point2D.Double(0.0, 0.0)
        ) = TopologyNode(
            id = id,
            name = name,
            type = type,
            deviceTypeStr = deviceType?.name,
            deviceId = deviceId,
            pos = Position.fromPoint2D(position)
        )
    }
}

/**
 * 拓扑边（连接）
 */
@Serializable
data class TopologyEdge(
    val id: String,
    val sourceNodeId: String,
    val targetNodeId: String,
    val label: String = "",
    val bidirectional: Boolean = true,
    val metadata: MutableMap<String, String> = mutableMapOf()
)

/**
 * 拓扑图
 */
@Serializable
data class Topology(
    val id: String,
    val name: String,
    val nodes: MutableList<TopologyNode> = mutableListOf(),
    val edges: MutableList<TopologyEdge> = mutableListOf(),
    val metadata: MutableMap<String, String> = mutableMapOf()
) {
    /**
     * 添加节点
     */
    fun addNode(node: TopologyNode) {
        nodes.add(node)
    }
    
    /**
     * 移除节点（同时移除相关的边）
     */
    fun removeNode(nodeId: String) {
        nodes.removeIf { it.id == nodeId }
        edges.removeIf { it.sourceNodeId == nodeId || it.targetNodeId == nodeId }
    }
    
    /**
     * 添加边
     */
    fun addEdge(edge: TopologyEdge) {
        edges.add(edge)
    }
    
    /**
     * 移除边
     */
    fun removeEdge(edgeId: String) {
        edges.removeIf { it.id == edgeId }
    }
    
    /**
     * 获取节点
     */
    fun getNode(nodeId: String): TopologyNode? = nodes.find { it.id == nodeId }
    
    /**
     * 获取节点的所有连接
     */
    fun getConnections(nodeId: String): List<TopologyEdge> =
        edges.filter { it.sourceNodeId == nodeId || it.targetNodeId == nodeId }
    
    /**
     * 获取连接的邻居节点
     */
    fun getNeighbors(nodeId: String): List<TopologyNode> {
        val neighborIds = getConnections(nodeId).flatMap { edge ->
            listOf(edge.sourceNodeId, edge.targetNodeId)
        }.filter { it != nodeId }.toSet()
        
        return nodes.filter { it.id in neighborIds }
    }
}

/**
 * 拓扑配置（用于序列化）
 */
@Serializable
data class TopologyConfig(
    val version: String = "1.0",
    val topology: Topology
)
