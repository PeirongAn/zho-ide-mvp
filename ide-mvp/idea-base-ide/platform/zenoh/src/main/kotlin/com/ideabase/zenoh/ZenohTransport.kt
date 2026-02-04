package com.ideabase.zenoh

import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.SharedFlow

/**
 * Zenoh 配置
 */
data class ZenohConfig(
    val mode: ZenohMode = ZenohMode.PEER,
    val connectEndpoints: List<String> = emptyList(),
    val listenEndpoints: List<String> = emptyList(),
    val scouting: ScoutingConfig = ScoutingConfig()
) {
    companion object {
        fun peer() = ZenohConfig(mode = ZenohMode.PEER)
        fun client(router: String) = ZenohConfig(
            mode = ZenohMode.CLIENT,
            connectEndpoints = listOf(router)
        )
    }
}

enum class ZenohMode {
    PEER,    // 对等模式，设备直连
    CLIENT,  // 客户端模式，连接到路由
    ROUTER   // 路由模式
}

data class ScoutingConfig(
    val enabled: Boolean = true,
    val multicastAddress: String = "224.0.0.224:7446",
    val timeout: Long = 3000  // 毫秒
)

/**
 * Zenoh 会话
 */
interface ZenohSession : AutoCloseable {
    val isOpen: Boolean
    val sessionId: String
    
    /**
     * 发布消息
     */
    suspend fun publish(topic: String, payload: ByteArray)
    
    /**
     * 订阅主题
     */
    suspend fun subscribe(topic: String): Subscription
    
    /**
     * 查询（请求/响应模式）
     */
    suspend fun get(topic: String, payload: ByteArray? = null): List<Reply>
    
    /**
     * 声明查询处理器
     */
    suspend fun declareQueryable(topic: String, handler: QueryHandler): Queryable
}

/**
 * 订阅
 */
interface Subscription : AutoCloseable {
    val topic: String
    val messages: SharedFlow<Sample>
}

/**
 * 消息样本
 */
data class Sample(
    val topic: String,
    val payload: ByteArray,
    val timestamp: Long = System.currentTimeMillis(),
    val encoding: Encoding = Encoding.RAW
) {
    override fun equals(other: Any?): Boolean {
        if (this === other) return true
        if (other !is Sample) return false
        return topic == other.topic && payload.contentEquals(other.payload)
    }
    
    override fun hashCode(): Int {
        var result = topic.hashCode()
        result = 31 * result + payload.contentHashCode()
        return result
    }
}

enum class Encoding {
    RAW,
    PROTOBUF,
    JSON,
    TEXT
}

/**
 * 查询回复
 */
data class Reply(
    val topic: String,
    val payload: ByteArray
)

/**
 * 查询处理器
 */
fun interface QueryHandler {
    suspend fun handle(query: Query): ByteArray?
}

/**
 * 查询请求
 */
data class Query(
    val topic: String,
    val payload: ByteArray?
)

/**
 * 可查询资源
 */
interface Queryable : AutoCloseable {
    val topic: String
}

/**
 * Zenoh 传输层接口
 * 
 * 封装 Zenoh 的核心通信能力，提供：
 * - 发布/订阅模式
 * - 请求/响应模式
 * - 点对点通信
 */
interface ZenohTransport {
    
    /**
     * 打开会话
     */
    suspend fun open(config: ZenohConfig = ZenohConfig.peer()): ZenohSession
    
    /**
     * 关闭传输层
     */
    suspend fun close()
    
    /**
     * 发现网络中的其他 Zenoh 节点
     */
    suspend fun scout(timeout: Long = 3000): List<ScoutedPeer>
}

/**
 * 发现的 Zenoh 节点
 */
data class ScoutedPeer(
    val peerId: String,
    val mode: ZenohMode,
    val locators: List<String>
)
