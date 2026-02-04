package com.ideabase.grpc

import com.ideabase.grpc.device.DeviceInfo
import com.ideabase.grpc.sidecar.*
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.*

/**
 * Sidecar 客户端服务
 * 
 * 提供高级 API，封装 SidecarClient 的底层操作
 */
class SidecarClientService(
    private val host: String = "localhost",
    private val port: Int = 50051
) : AutoCloseable {
    
    private val scope = CoroutineScope(Dispatchers.Default + SupervisorJob())
    private val client = SidecarClient(host, port)
    
    private val _devices = MutableStateFlow<List<DeviceInfo>>(emptyList())
    val devices: StateFlow<List<DeviceInfo>> = _devices.asStateFlow()
    
    private val _isConnected = MutableStateFlow(false)
    val isConnected: StateFlow<Boolean> = _isConnected.asStateFlow()
    
    private var discoveryJob: Job? = null
    private var statusSubscriptionJob: Job? = null
    
    init {
        // Monitor connection state
        scope.launch {
            client.connectionState.collect { state ->
                _isConnected.value = state == ConnectionState.CONNECTED
            }
        }
    }
    
    /**
     * 连接到 Sidecar
     */
    suspend fun connect(
        mode: ZenohMode = ZenohMode.ZENOH_MODE_PEER,
        connectEndpoints: List<String> = emptyList()
    ): Result<String> {
        val config = ZenohConfig.newBuilder()
            .setMode(mode)
            .addAllConnectEndpoints(connectEndpoints)
            .build()
        
        return client.connect(config)
    }
    
    /**
     * 断开连接
     */
    suspend fun disconnect(): Result<Unit> {
        discoveryJob?.cancel()
        statusSubscriptionJob?.cancel()
        return client.disconnect()
    }
    
    /**
     * 开始设备发现并自动更新设备列表
     */
    fun startAutoDiscovery(deviceTypes: List<String> = emptyList()) {
        discoveryJob?.cancel()
        
        discoveryJob = scope.launch {
            client.startDiscovery(deviceTypes).collect { event ->
                when {
                    event.hasDeviceFound() -> {
                        val device = event.deviceFound
                        _devices.update { devices ->
                            val existing = devices.find { it.deviceId == device.deviceId }
                            if (existing != null) {
                                devices.map { if (it.deviceId == device.deviceId) device else it }
                            } else {
                                devices + device
                            }
                        }
                    }
                    event.hasDeviceLostId() -> {
                        val lostId = event.deviceLostId
                        _devices.update { devices ->
                            devices.filter { it.deviceId != lostId }
                        }
                    }
                }
            }
        }
    }
    
    /**
     * 停止设备发现
     */
    suspend fun stopAutoDiscovery() {
        discoveryJob?.cancel()
        discoveryJob = null
        client.stopDiscovery()
    }
    
    /**
     * 刷新设备列表
     */
    suspend fun refreshDevices(): Result<List<DeviceInfo>> {
        val result = client.listDevices()
        if (result.isSuccess) {
            _devices.value = result.getOrNull() ?: emptyList()
        }
        return result
    }
    
    /**
     * 订阅所有设备状态并自动更新
     */
    fun startStatusSubscription() {
        statusSubscriptionJob?.cancel()
        
        statusSubscriptionJob = scope.launch {
            client.subscribeDeviceStatus().collect { event ->
                _devices.update { devices ->
                    devices.map { device ->
                        if (device.deviceId == event.deviceId) {
                            device.toBuilder()
                                .setStatus(event.status)
                                .build()
                        } else {
                            device
                        }
                    }
                }
            }
        }
    }
    
    /**
     * 发送命令到设备
     */
    suspend fun sendCommand(deviceId: String, command: ByteArray, timeoutMs: Long = 5000): Result<ByteArray> {
        return client.sendCommand(deviceId, command, timeoutMs)
    }
    
    /**
     * 订阅设备遥测数据
     */
    fun subscribeTelemetry(deviceId: String, telemetryType: String, maxRateHz: Int = 0): Flow<TelemetryData> {
        return client.subscribeTelemetry(deviceId, telemetryType, maxRateHz)
            .map { event ->
                TelemetryData(
                    deviceId = event.deviceId,
                    telemetryType = event.telemetryType,
                    payload = event.payload.toByteArray(),
                    timestampUs = event.timestampUs
                )
            }
    }
    
    /**
     * 发布消息
     */
    suspend fun publish(topic: String, payload: ByteArray): Result<Unit> {
        return client.publish(topic, payload)
    }
    
    /**
     * 订阅主题
     */
    fun subscribe(topicPattern: String): Flow<Message> {
        val subscriptionId = "sub-${System.currentTimeMillis()}"
        
        return client.subscribe(topicPattern, subscriptionId)
            .map { event ->
                Message(
                    topic = event.topic,
                    payload = event.payload.toByteArray(),
                    timestampMs = event.timestampMs
                )
            }
    }
    
    override fun close() {
        scope.cancel()
        client.close()
    }
}

/**
 * 遥测数据
 */
data class TelemetryData(
    val deviceId: String,
    val telemetryType: String,
    val payload: ByteArray,
    val timestampUs: Long
) {
    override fun equals(other: Any?): Boolean {
        if (this === other) return true
        if (other !is TelemetryData) return false
        return deviceId == other.deviceId && 
               telemetryType == other.telemetryType &&
               payload.contentEquals(other.payload) &&
               timestampUs == other.timestampUs
    }
    
    override fun hashCode(): Int {
        var result = deviceId.hashCode()
        result = 31 * result + telemetryType.hashCode()
        result = 31 * result + payload.contentHashCode()
        result = 31 * result + timestampUs.hashCode()
        return result
    }
}

/**
 * 消息
 */
data class Message(
    val topic: String,
    val payload: ByteArray,
    val timestampMs: Long
) {
    override fun equals(other: Any?): Boolean {
        if (this === other) return true
        if (other !is Message) return false
        return topic == other.topic && 
               payload.contentEquals(other.payload) &&
               timestampMs == other.timestampMs
    }
    
    override fun hashCode(): Int {
        var result = topic.hashCode()
        result = 31 * result + payload.contentHashCode()
        result = 31 * result + timestampMs.hashCode()
        return result
    }
}
