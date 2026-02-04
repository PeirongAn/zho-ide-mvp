package com.ideabase.ue.service

import io.ktor.client.*
import io.ktor.client.engine.cio.*
import io.ktor.client.plugins.contentnegotiation.*
import io.ktor.client.plugins.websocket.*
import io.ktor.client.request.*
import io.ktor.client.statement.*
import io.ktor.http.*
import io.ktor.serialization.kotlinx.json.*
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject

/**
 * UE Remote Control API 客户端
 * 
 * 基于 Unreal Engine 的 Remote Control Plugin
 * 文档: https://docs.unrealengine.com/5.0/en-US/remote-control-for-unreal-engine/
 */
interface UERemoteControl {
    
    /**
     * 是否已连接
     */
    val isConnected: Boolean
    
    /**
     * 连接到 UE Remote Control
     */
    suspend fun connect(host: String = "127.0.0.1", port: Int = 30010): Result<Unit>
    
    /**
     * 断开连接
     */
    suspend fun disconnect()
    
    /**
     * 调用对象函数
     */
    suspend fun callFunction(
        objectPath: String,
        functionName: String,
        parameters: Map<String, Any> = emptyMap()
    ): Result<JsonElement?>
    
    /**
     * 获取对象属性
     */
    suspend fun getProperty(objectPath: String, propertyName: String): Result<JsonElement?>
    
    /**
     * 设置对象属性
     */
    suspend fun setProperty(objectPath: String, propertyName: String, value: Any): Result<Unit>
    
    /**
     * 执行控制台命令
     */
    suspend fun executeCommand(command: String): Result<String>
    
    /**
     * 获取所有已注册的预设
     */
    suspend fun getPresets(): Result<List<String>>
    
    /**
     * 订阅属性变化
     */
    suspend fun subscribeProperty(objectPath: String, propertyName: String): Flow<PropertyChange>
    
    /**
     * 发送批量命令
     */
    suspend fun batch(requests: List<RemoteControlRequest>): Result<List<JsonElement?>>
}

/**
 * 属性变化事件
 */
data class PropertyChange(
    val objectPath: String,
    val propertyName: String,
    val newValue: JsonElement?
)

/**
 * Remote Control 请求
 */
@Serializable
data class RemoteControlRequest(
    val requestId: Int,
    val url: String,
    val verb: String,
    val body: JsonObject? = null
)

/**
 * UE Remote Control 实现
 */
class UERemoteControlImpl : UERemoteControl {
    
    private var client: HttpClient? = null
    private var baseUrl: String = ""
    private var _isConnected: Boolean = false
    
    override val isConnected: Boolean get() = _isConnected
    
    private val _propertyChanges = MutableSharedFlow<PropertyChange>()
    
    private val json = Json {
        ignoreUnknownKeys = true
        isLenient = true
    }
    
    override suspend fun connect(host: String, port: Int): Result<Unit> {
        return try {
            baseUrl = "http://$host:$port"
            
            client = HttpClient(CIO) {
                install(ContentNegotiation) {
                    json(json)
                }
                install(WebSockets)
            }
            
            // 测试连接
            val response = client!!.get("$baseUrl/remote/info")
            if (response.status.isSuccess()) {
                _isConnected = true
                Result.success(Unit)
            } else {
                Result.failure(Exception("无法连接到 UE Remote Control: ${response.status}"))
            }
        } catch (e: Exception) {
            _isConnected = false
            Result.failure(e)
        }
    }
    
    override suspend fun disconnect() {
        client?.close()
        client = null
        _isConnected = false
    }
    
    override suspend fun callFunction(
        objectPath: String,
        functionName: String,
        parameters: Map<String, Any>
    ): Result<JsonElement?> {
        return try {
            val response = client!!.post("$baseUrl/remote/object/call") {
                contentType(ContentType.Application.Json)
                setBody(mapOf(
                    "objectPath" to objectPath,
                    "functionName" to functionName,
                    "parameters" to parameters
                ))
            }
            
            if (response.status.isSuccess()) {
                val body = response.bodyAsText()
                Result.success(json.parseToJsonElement(body))
            } else {
                Result.failure(Exception("调用失败: ${response.status}"))
            }
        } catch (e: Exception) {
            Result.failure(e)
        }
    }
    
    override suspend fun getProperty(objectPath: String, propertyName: String): Result<JsonElement?> {
        return try {
            val response = client!!.put("$baseUrl/remote/object/property") {
                contentType(ContentType.Application.Json)
                setBody(mapOf(
                    "objectPath" to objectPath,
                    "propertyName" to propertyName,
                    "access" to "READ_ACCESS"
                ))
            }
            
            if (response.status.isSuccess()) {
                val body = response.bodyAsText()
                Result.success(json.parseToJsonElement(body))
            } else {
                Result.failure(Exception("获取属性失败: ${response.status}"))
            }
        } catch (e: Exception) {
            Result.failure(e)
        }
    }
    
    override suspend fun setProperty(objectPath: String, propertyName: String, value: Any): Result<Unit> {
        return try {
            val response = client!!.put("$baseUrl/remote/object/property") {
                contentType(ContentType.Application.Json)
                setBody(mapOf(
                    "objectPath" to objectPath,
                    "propertyName" to propertyName,
                    "propertyValue" to value,
                    "access" to "WRITE_ACCESS"
                ))
            }
            
            if (response.status.isSuccess()) {
                Result.success(Unit)
            } else {
                Result.failure(Exception("设置属性失败: ${response.status}"))
            }
        } catch (e: Exception) {
            Result.failure(e)
        }
    }
    
    override suspend fun executeCommand(command: String): Result<String> {
        return try {
            val response = client!!.put("$baseUrl/remote/object/call") {
                contentType(ContentType.Application.Json)
                setBody(mapOf(
                    "objectPath" to "/Script/Engine.KismetSystemLibrary",
                    "functionName" to "ExecuteConsoleCommand",
                    "parameters" to mapOf(
                        "Command" to command
                    )
                ))
            }
            
            if (response.status.isSuccess()) {
                Result.success(response.bodyAsText())
            } else {
                Result.failure(Exception("执行命令失败: ${response.status}"))
            }
        } catch (e: Exception) {
            Result.failure(e)
        }
    }
    
    override suspend fun getPresets(): Result<List<String>> {
        return try {
            val response = client!!.get("$baseUrl/remote/presets")
            
            if (response.status.isSuccess()) {
                val body = response.bodyAsText()
                // 解析预设列表
                Result.success(emptyList()) // TODO: 解析 JSON
            } else {
                Result.failure(Exception("获取预设失败: ${response.status}"))
            }
        } catch (e: Exception) {
            Result.failure(e)
        }
    }
    
    override suspend fun subscribeProperty(objectPath: String, propertyName: String): Flow<PropertyChange> {
        // TODO: 实现 WebSocket 订阅
        return _propertyChanges.asSharedFlow()
    }
    
    override suspend fun batch(requests: List<RemoteControlRequest>): Result<List<JsonElement?>> {
        return try {
            val response = client!!.put("$baseUrl/remote/batch") {
                contentType(ContentType.Application.Json)
                setBody(mapOf("requests" to requests))
            }
            
            if (response.status.isSuccess()) {
                val body = response.bodyAsText()
                // 解析批量响应
                Result.success(emptyList()) // TODO: 解析 JSON
            } else {
                Result.failure(Exception("批量请求失败: ${response.status}"))
            }
        } catch (e: Exception) {
            Result.failure(e)
        }
    }
}
