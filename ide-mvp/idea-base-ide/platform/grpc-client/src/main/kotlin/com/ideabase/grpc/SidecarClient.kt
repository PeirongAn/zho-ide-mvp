package com.ideabase.grpc

import com.ideabase.grpc.device.DeviceInfo
import com.ideabase.grpc.device.DeviceStatus
import com.ideabase.grpc.sidecar.*
import io.grpc.ManagedChannel
import io.grpc.ManagedChannelBuilder
import io.grpc.StatusException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.*
import kotlinx.coroutines.withContext
import java.util.concurrent.TimeUnit

/**
 * Zenoh Sidecar gRPC 客户端
 * 
 * 与 Zenoh Sidecar 服务通信，提供设备发现、发布/订阅、命令发送等功能
 */
class SidecarClient(
    private val host: String = "localhost",
    private val port: Int = 50051
) : AutoCloseable {
    
    private var channel: ManagedChannel? = null
    private var zenohStub: ZenohSidecarGrpcKt.ZenohSidecarCoroutineStub? = null
    private var deviceStub: DeviceManagerGrpcKt.DeviceManagerCoroutineStub? = null
    
    private val _connectionState = MutableStateFlow(ConnectionState.DISCONNECTED)
    val connectionState: StateFlow<ConnectionState> = _connectionState.asStateFlow()
    
    /**
     * 连接到 Sidecar
     */
    suspend fun connect(config: ZenohConfig = ZenohConfig.getDefaultInstance()): Result<String> = 
        withContext(Dispatchers.IO) {
            try {
                _connectionState.value = ConnectionState.CONNECTING
                
                // Create gRPC channel
                channel = ManagedChannelBuilder.forAddress(host, port)
                    .usePlaintext()
                    .build()
                
                zenohStub = ZenohSidecarGrpcKt.ZenohSidecarCoroutineStub(channel!!)
                deviceStub = DeviceManagerGrpcKt.DeviceManagerCoroutineStub(channel!!)
                
                // Connect to Zenoh
                val request = ConnectRequest.newBuilder()
                    .setConfig(config)
                    .build()
                
                val response = zenohStub!!.connect(request)
                
                if (response.success) {
                    _connectionState.value = ConnectionState.CONNECTED
                    Result.success(response.sessionId)
                } else {
                    _connectionState.value = ConnectionState.ERROR
                    Result.failure(Exception(response.errorMessage))
                }
            } catch (e: Exception) {
                _connectionState.value = ConnectionState.ERROR
                Result.failure(e)
            }
        }
    
    /**
     * 断开连接
     */
    suspend fun disconnect(): Result<Unit> = withContext(Dispatchers.IO) {
        try {
            zenohStub?.disconnect(DisconnectRequest.getDefaultInstance())
            
            channel?.shutdown()?.awaitTermination(5, TimeUnit.SECONDS)
            channel = null
            zenohStub = null
            deviceStub = null
            
            _connectionState.value = ConnectionState.DISCONNECTED
            
            Result.success(Unit)
        } catch (e: Exception) {
            Result.failure(e)
        }
    }
    
    /**
     * 获取状态
     */
    suspend fun getStatus(): Result<StatusResponse> = withContext(Dispatchers.IO) {
        try {
            val response = zenohStub?.getStatus(StatusRequest.getDefaultInstance())
                ?: return@withContext Result.failure(Exception("Not connected"))
            Result.success(response)
        } catch (e: Exception) {
            Result.failure(e)
        }
    }
    
    /**
     * 发布消息
     */
    suspend fun publish(topic: String, payload: ByteArray, encoding: Encoding = Encoding.ENCODING_RAW): Result<Unit> =
        withContext(Dispatchers.IO) {
            try {
                val request = PublishRequest.newBuilder()
                    .setTopic(topic)
                    .setPayload(com.google.protobuf.ByteString.copyFrom(payload))
                    .setEncoding(encoding)
                    .build()
                
                val response = zenohStub?.publish(request)
                    ?: return@withContext Result.failure(Exception("Not connected"))
                
                if (response.success) {
                    Result.success(Unit)
                } else {
                    Result.failure(Exception(response.errorMessage))
                }
            } catch (e: Exception) {
                Result.failure(e)
            }
        }
    
    /**
     * 订阅主题
     */
    fun subscribe(topicPattern: String, subscriptionId: String): Flow<SubscribeEvent> = flow {
        val request = SubscribeRequest.newBuilder()
            .setTopicPattern(topicPattern)
            .setSubscriptionId(subscriptionId)
            .build()
        
        zenohStub?.subscribe(request)?.collect { event ->
            emit(event)
        }
    }.flowOn(Dispatchers.IO)
    
    /**
     * 取消订阅
     */
    suspend fun unsubscribe(subscriptionId: String): Result<Unit> = withContext(Dispatchers.IO) {
        try {
            val request = UnsubscribeRequest.newBuilder()
                .setSubscriptionId(subscriptionId)
                .build()
            
            zenohStub?.unsubscribe(request)
            Result.success(Unit)
        } catch (e: Exception) {
            Result.failure(e)
        }
    }
    
    /**
     * 查询
     */
    suspend fun query(topic: String, payload: ByteArray? = null, timeoutMs: Long = 5000): Result<List<QueryReply>> =
        withContext(Dispatchers.IO) {
            try {
                val builder = QueryRequest.newBuilder()
                    .setTopic(topic)
                    .setTimeoutMs(timeoutMs)
                
                if (payload != null) {
                    builder.payload = com.google.protobuf.ByteString.copyFrom(payload)
                }
                
                val response = zenohStub?.query(builder.build())
                    ?: return@withContext Result.failure(Exception("Not connected"))
                
                if (response.success) {
                    Result.success(response.repliesList)
                } else {
                    Result.failure(Exception(response.errorMessage))
                }
            } catch (e: Exception) {
                Result.failure(e)
            }
        }
    
    /**
     * 开始设备发现
     */
    fun startDiscovery(deviceTypes: List<String> = emptyList(), timeoutMs: Long = 0): Flow<DiscoveryEvent> = flow {
        val request = StartDiscoveryRequest.newBuilder()
            .addAllDeviceTypes(deviceTypes)
            .setTimeoutMs(timeoutMs)
            .build()
        
        zenohStub?.startDiscovery(request)?.collect { event ->
            emit(event)
        }
    }.flowOn(Dispatchers.IO)
    
    /**
     * 停止设备发现
     */
    suspend fun stopDiscovery(): Result<Unit> = withContext(Dispatchers.IO) {
        try {
            zenohStub?.stopDiscovery(StopDiscoveryRequest.getDefaultInstance())
            Result.success(Unit)
        } catch (e: Exception) {
            Result.failure(e)
        }
    }
    
    // ========== Device Manager APIs ==========
    
    /**
     * 列出设备
     */
    suspend fun listDevices(typeFilter: String? = null): Result<List<DeviceInfo>> = withContext(Dispatchers.IO) {
        try {
            val builder = ListDevicesRequest.newBuilder()
            if (typeFilter != null) {
                builder.deviceTypeFilter = typeFilter
            }
            
            val response = deviceStub?.listDevices(builder.build())
                ?: return@withContext Result.failure(Exception("Not connected"))
            
            Result.success(response.devicesList)
        } catch (e: Exception) {
            Result.failure(e)
        }
    }
    
    /**
     * 获取设备信息
     */
    suspend fun getDevice(deviceId: String): Result<DeviceInfo> = withContext(Dispatchers.IO) {
        try {
            val request = GetDeviceRequest.newBuilder()
                .setDeviceId(deviceId)
                .build()
            
            val response = deviceStub?.getDevice(request)
                ?: return@withContext Result.failure(Exception("Not connected"))
            
            Result.success(response)
        } catch (e: StatusException) {
            Result.failure(Exception("Device not found: $deviceId"))
        } catch (e: Exception) {
            Result.failure(e)
        }
    }
    
    /**
     * 发送命令
     */
    suspend fun sendCommand(deviceId: String, commandPayload: ByteArray, timeoutMs: Long = 5000): Result<ByteArray> =
        withContext(Dispatchers.IO) {
            try {
                val request = SendCommandRequest.newBuilder()
                    .setDeviceId(deviceId)
                    .setCommandPayload(com.google.protobuf.ByteString.copyFrom(commandPayload))
                    .setTimeoutMs(timeoutMs)
                    .build()
                
                val response = deviceStub?.sendCommand(request)
                    ?: return@withContext Result.failure(Exception("Not connected"))
                
                if (response.success) {
                    Result.success(response.resultPayload.toByteArray())
                } else {
                    Result.failure(Exception(response.errorMessage))
                }
            } catch (e: Exception) {
                Result.failure(e)
            }
        }
    
    /**
     * 订阅设备状态
     */
    fun subscribeDeviceStatus(deviceIds: List<String> = emptyList()): Flow<DeviceStatusEvent> = flow {
        val request = SubscribeDeviceStatusRequest.newBuilder()
            .addAllDeviceIds(deviceIds)
            .build()
        
        deviceStub?.subscribeDeviceStatus(request)?.collect { event ->
            emit(event)
        }
    }.flowOn(Dispatchers.IO)
    
    /**
     * 订阅遥测数据
     */
    fun subscribeTelemetry(deviceId: String, telemetryType: String, maxRateHz: Int = 0): Flow<TelemetryEvent> = flow {
        val request = SubscribeTelemetryRequest.newBuilder()
            .setDeviceId(deviceId)
            .setTelemetryType(telemetryType)
            .setMaxRateHz(maxRateHz)
            .build()
        
        deviceStub?.subscribeTelemetry(request)?.collect { event ->
            emit(event)
        }
    }.flowOn(Dispatchers.IO)
    
    override fun close() {
        channel?.shutdown()
    }
}

/**
 * 连接状态
 */
enum class ConnectionState {
    DISCONNECTED,
    CONNECTING,
    CONNECTED,
    ERROR
}
