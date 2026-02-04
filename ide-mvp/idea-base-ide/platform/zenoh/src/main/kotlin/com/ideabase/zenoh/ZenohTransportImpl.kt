package com.ideabase.zenoh

import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Zenoh 传输层实现
 * 
 * 当前为模拟实现，实际生产中需要集成 zenoh-java 或 zenoh-jni
 * 
 * TODO: 集成真实的 Zenoh Java 绑定
 * - https://github.com/eclipse-zenoh/zenoh-java
 * - https://github.com/eclipse-zenoh/zenoh-kotlin
 */
class ZenohTransportImpl : ZenohTransport {
    
    private val sessions = ConcurrentHashMap<String, ZenohSessionImpl>()
    private val mutex = Mutex()
    
    override suspend fun open(config: ZenohConfig): ZenohSession {
        return mutex.withLock {
            val sessionId = UUID.randomUUID().toString()
            val session = ZenohSessionImpl(sessionId, config)
            sessions[sessionId] = session
            session
        }
    }
    
    override suspend fun close() {
        mutex.withLock {
            sessions.values.forEach { it.close() }
            sessions.clear()
        }
    }
    
    override suspend fun scout(timeout: Long): List<ScoutedPeer> {
        // TODO: 实现真实的 Zenoh 发现
        return emptyList()
    }
}

/**
 * Zenoh 会话实现
 */
internal class ZenohSessionImpl(
    override val sessionId: String,
    private val config: ZenohConfig
) : ZenohSession {
    
    private val _isOpen = AtomicBoolean(true)
    override val isOpen: Boolean get() = _isOpen.get()
    
    // 模拟的消息总线（真实实现会使用 Zenoh 网络）
    private val messageBus = ConcurrentHashMap<String, MutableSharedFlow<Sample>>()
    private val subscriptions = ConcurrentHashMap<String, SubscriptionImpl>()
    private val queryables = ConcurrentHashMap<String, QueryableImpl>()
    
    override suspend fun publish(topic: String, payload: ByteArray) {
        checkOpen()
        val sample = Sample(topic, payload)
        
        // 发布到匹配的订阅者
        messageBus.forEach { (pattern, flow) ->
            if (topicMatches(pattern, topic)) {
                flow.emit(sample)
            }
        }
    }
    
    override suspend fun subscribe(topic: String): Subscription {
        checkOpen()
        val flow = messageBus.getOrPut(topic) { MutableSharedFlow(replay = 0, extraBufferCapacity = 1024) }
        val subscription = SubscriptionImpl(topic, flow.asSharedFlow()) {
            subscriptions.remove(topic)
        }
        subscriptions[topic] = subscription
        return subscription
    }
    
    override suspend fun get(topic: String, payload: ByteArray?): List<Reply> {
        checkOpen()
        val replies = mutableListOf<Reply>()
        
        // 查找匹配的 queryable
        queryables.forEach { (pattern, queryable) ->
            if (topicMatches(pattern, topic)) {
                val query = Query(topic, payload)
                val response = queryable.handler.handle(query)
                if (response != null) {
                    replies.add(Reply(topic, response))
                }
            }
        }
        
        return replies
    }
    
    override suspend fun declareQueryable(topic: String, handler: QueryHandler): Queryable {
        checkOpen()
        val queryable = QueryableImpl(topic, handler) {
            queryables.remove(topic)
        }
        queryables[topic] = queryable
        return queryable
    }
    
    override fun close() {
        if (_isOpen.compareAndSet(true, false)) {
            subscriptions.values.forEach { it.close() }
            queryables.values.forEach { it.close() }
            subscriptions.clear()
            queryables.clear()
            messageBus.clear()
        }
    }
    
    private fun checkOpen() {
        check(isOpen) { "Session is closed" }
    }
    
    /**
     * 简单的主题匹配（支持通配符）
     * 
     * 规则：
     * - * 匹配单层
     * - ** 匹配多层
     */
    private fun topicMatches(pattern: String, topic: String): Boolean {
        if (pattern == topic) return true
        if (pattern == "**") return true
        
        val patternParts = pattern.split("/")
        val topicParts = topic.split("/")
        
        var pi = 0
        var ti = 0
        
        while (pi < patternParts.size && ti < topicParts.size) {
            when (patternParts[pi]) {
                "**" -> return true  // 匹配剩余所有
                "*" -> {
                    pi++
                    ti++
                }
                else -> {
                    if (patternParts[pi] != topicParts[ti]) return false
                    pi++
                    ti++
                }
            }
        }
        
        return pi == patternParts.size && ti == topicParts.size
    }
}

/**
 * 订阅实现
 */
internal class SubscriptionImpl(
    override val topic: String,
    override val messages: SharedFlow<Sample>,
    private val onClose: () -> Unit
) : Subscription {
    
    private val closed = AtomicBoolean(false)
    
    override fun close() {
        if (closed.compareAndSet(false, true)) {
            onClose()
        }
    }
}

/**
 * Queryable 实现
 */
internal class QueryableImpl(
    override val topic: String,
    val handler: QueryHandler,
    private val onClose: () -> Unit
) : Queryable {
    
    private val closed = AtomicBoolean(false)
    
    override fun close() {
        if (closed.compareAndSet(false, true)) {
            onClose()
        }
    }
}
