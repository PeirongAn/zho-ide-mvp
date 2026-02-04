package com.ideabase.protobuf

import com.google.protobuf.Message
import com.google.protobuf.Parser

/**
 * Protobuf 编解码器接口
 */
interface ProtobufCodec<T : Message> {
    /**
     * 序列化为字节数组
     */
    fun encode(message: T): ByteArray
    
    /**
     * 从字节数组反序列化
     */
    fun decode(bytes: ByteArray): T
    
    /**
     * 消息类型名称
     */
    val typeName: String
}

/**
 * 通用 Protobuf 编解码器实现
 */
class DefaultProtobufCodec<T : Message>(
    private val parser: Parser<T>,
    override val typeName: String
) : ProtobufCodec<T> {
    
    override fun encode(message: T): ByteArray = message.toByteArray()
    
    override fun decode(bytes: ByteArray): T = parser.parseFrom(bytes)
}

/**
 * 编解码器注册中心
 */
object CodecRegistry {
    
    private val codecs = mutableMapOf<String, ProtobufCodec<*>>()
    
    /**
     * 注册编解码器
     */
    fun <T : Message> register(codec: ProtobufCodec<T>) {
        codecs[codec.typeName] = codec
    }
    
    /**
     * 获取编解码器
     */
    @Suppress("UNCHECKED_CAST")
    fun <T : Message> get(typeName: String): ProtobufCodec<T>? {
        return codecs[typeName] as? ProtobufCodec<T>
    }
    
    /**
     * 编码消息
     */
    fun encode(message: Message): ByteArray = message.toByteArray()
    
    /**
     * 解码消息
     */
    fun <T : Message> decode(typeName: String, bytes: ByteArray): T? {
        val codec = get<T>(typeName) ?: return null
        return codec.decode(bytes)
    }
}

/**
 * 消息包装器，包含类型信息
 */
data class TypedMessage(
    val typeName: String,
    val payload: ByteArray
) {
    override fun equals(other: Any?): Boolean {
        if (this === other) return true
        if (other !is TypedMessage) return false
        return typeName == other.typeName && payload.contentEquals(other.payload)
    }
    
    override fun hashCode(): Int {
        var result = typeName.hashCode()
        result = 31 * result + payload.contentHashCode()
        return result
    }
}
