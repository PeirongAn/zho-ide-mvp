package com.ideabase.orchestration.model

import kotlinx.serialization.Serializable
import java.util.UUID

/**
 * 编排流程
 */
@Serializable
data class Flow(
    val id: String = UUID.randomUUID().toString(),
    val name: String,
    val description: String = "",
    val version: String = "1.0.0",
    val nodes: MutableList<FlowNode> = mutableListOf(),
    val connections: MutableList<Connection> = mutableListOf(),
    val variables: MutableMap<String, String> = mutableMapOf(),
    val metadata: FlowMetadata = FlowMetadata()
) {
    /**
     * 获取起始节点
     */
    fun getStartNodes(): List<FlowNode> {
        val targetNodeIds = connections.map { it.toNodeId }.toSet()
        return nodes.filter { it.id !in targetNodeIds && it.type == NodeType.TRIGGER }
    }
    
    /**
     * 获取节点的下游节点
     */
    fun getDownstreamNodes(nodeId: String): List<FlowNode> {
        val downstreamIds = connections
            .filter { it.fromNodeId == nodeId }
            .map { it.toNodeId }
        return nodes.filter { it.id in downstreamIds }
    }
    
    /**
     * 获取节点的上游节点
     */
    fun getUpstreamNodes(nodeId: String): List<FlowNode> {
        val upstreamIds = connections
            .filter { it.toNodeId == nodeId }
            .map { it.fromNodeId }
        return nodes.filter { it.id in upstreamIds }
    }
    
    /**
     * 添加节点
     */
    fun addNode(node: FlowNode) {
        nodes.add(node)
    }
    
    /**
     * 移除节点
     */
    fun removeNode(nodeId: String) {
        nodes.removeIf { it.id == nodeId }
        connections.removeIf { it.fromNodeId == nodeId || it.toNodeId == nodeId }
    }
    
    /**
     * 添加连接
     */
    fun addConnection(from: String, to: String, fromPort: String = "out", toPort: String = "in") {
        connections.add(Connection(
            id = UUID.randomUUID().toString(),
            fromNodeId = from,
            toNodeId = to,
            fromPort = fromPort,
            toPort = toPort
        ))
    }
    
    /**
     * 移除连接
     */
    fun removeConnection(connectionId: String) {
        connections.removeIf { it.id == connectionId }
    }
}

/**
 * 流程元数据
 */
@Serializable
data class FlowMetadata(
    val author: String = "",
    val createdAt: Long = System.currentTimeMillis(),
    val updatedAt: Long = System.currentTimeMillis(),
    val tags: List<String> = emptyList()
)

/**
 * 流程节点
 */
@Serializable
data class FlowNode(
    val id: String = UUID.randomUUID().toString(),
    val type: NodeType,
    val name: String,
    val config: NodeConfig = NodeConfig(),
    val position: NodePosition = NodePosition(0.0, 0.0)
)

/**
 * 节点类型
 */
@Serializable
enum class NodeType {
    TRIGGER,      // 触发器
    ACTION,       // 动作
    CONDITION,    // 条件判断
    PARALLEL,     // 并行执行
    SEQUENCE,     // 顺序执行
    LOOP,         // 循环
    DELAY,        // 延时
    VARIABLE,     // 变量操作
    SCRIPT,       // 脚本执行
    SUBFLOW       // 子流程
}

/**
 * 节点配置
 */
@Serializable
data class NodeConfig(
    val properties: MutableMap<String, String> = mutableMapOf()
) {
    fun getString(key: String, default: String = ""): String = properties[key] ?: default
    fun getInt(key: String, default: Int = 0): Int = properties[key]?.toIntOrNull() ?: default
    fun getBoolean(key: String, default: Boolean = false): Boolean = properties[key]?.toBoolean() ?: default
    fun getLong(key: String, default: Long = 0L): Long = properties[key]?.toLongOrNull() ?: default
    fun getDouble(key: String, default: Double = 0.0): Double = properties[key]?.toDoubleOrNull() ?: default
    
    fun set(key: String, value: Any) {
        properties[key] = value.toString()
    }
}

/**
 * 节点位置
 */
@Serializable
data class NodePosition(
    val x: Double,
    val y: Double
)

/**
 * 节点连接
 */
@Serializable
data class Connection(
    val id: String = UUID.randomUUID().toString(),
    val fromNodeId: String,
    val toNodeId: String,
    val fromPort: String = "out",
    val toPort: String = "in"
)
