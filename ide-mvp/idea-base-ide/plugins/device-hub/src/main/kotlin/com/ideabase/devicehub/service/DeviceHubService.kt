package com.ideabase.devicehub.service

import com.ideabase.core.device.*
import com.ideabase.grpc.SidecarClientService
import com.ideabase.grpc.TelemetryData
import com.ideabase.grpc.device.DeviceInfo as GrpcDeviceInfo
import com.ideabase.grpc.sidecar.ZenohMode
import com.intellij.openapi.Disposable
import com.intellij.openapi.application.ApplicationManager
import com.intellij.openapi.components.Service
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.*

/**
 * Device Hub 核心服务接口
 */
interface DeviceHubService : Disposable {
    /**
     * 设备注册中心
     */
    val deviceRegistry: DeviceRegistry
    
    /**
     * 设备列表（来自 gRPC）
     */
    val devices: StateFlow<List<GrpcDeviceInfo>>
    
    /**
     * 连接状态
     */
    val isConnected: StateFlow<Boolean>
    
    /**
     * Sidecar 地址
     */
    val sidecarHost: String
    val sidecarPort: Int
    
    /**
     * 初始化服务
     */
    suspend fun initialize()
    
    /**
     * 连接到 Sidecar
     */
    suspend fun connect(
        host: String = "localhost",
        port: Int = 50051,
        zenohMode: ZenohMode = ZenohMode.ZENOH_MODE_PEER
    ): Result<String>
    
    /**
     * 断开连接
     */
    suspend fun disconnect()
    
    /**
     * 开始设备发现
     */
    suspend fun startDiscovery()
    
    /**
     * 停止设备发现
     */
    suspend fun stopDiscovery()
    
    /**
     * 刷新设备列表
     */
    suspend fun refreshDevices(): Result<List<GrpcDeviceInfo>>
    
    /**
     * 发送命令到设备
     */
    suspend fun sendCommand(deviceId: String, command: ByteArray): Result<ByteArray>
    
    /**
     * 订阅遥测数据
     */
    fun subscribeTelemetry(deviceId: String, telemetryType: String): Flow<TelemetryData>
    
    companion object {
        fun getInstance(): DeviceHubService =
            ApplicationManager.getApplication().getService(DeviceHubService::class.java)
    }
}

/**
 * Device Hub 服务实现
 */
@Service(Service.Level.APP)
class DeviceHubServiceImpl : DeviceHubService {
    
    private val scope = CoroutineScope(Dispatchers.Default + SupervisorJob())
    
    override val deviceRegistry: DeviceRegistry = DefaultDeviceRegistry()
    
    private var sidecarClient: SidecarClientService? = null
    
    private val _devices = MutableStateFlow<List<GrpcDeviceInfo>>(emptyList())
    override val devices: StateFlow<List<GrpcDeviceInfo>> = _devices.asStateFlow()
    
    private val _isConnected = MutableStateFlow(false)
    override val isConnected: StateFlow<Boolean> = _isConnected.asStateFlow()
    
    private var _sidecarHost = "localhost"
    private var _sidecarPort = 50051
    
    override val sidecarHost: String get() = _sidecarHost
    override val sidecarPort: Int get() = _sidecarPort
    
    private var discoveryJob: Job? = null
    private var statusJob: Job? = null
    
    override suspend fun initialize() {
        // 初始化逻辑
    }
    
    override suspend fun connect(host: String, port: Int, zenohMode: ZenohMode): Result<String> {
        return try {
            _sidecarHost = host
            _sidecarPort = port
            
            // 创建新的客户端
            sidecarClient?.close()
            sidecarClient = SidecarClientService(host, port)
            
            // 连接
            val result = sidecarClient!!.connect(zenohMode)
            
            if (result.isSuccess) {
                _isConnected.value = true
                
                // 监听设备列表变化
                scope.launch {
                    sidecarClient!!.devices.collect { devices ->
                        _devices.value = devices
                        
                        // 同步到本地注册中心
                        syncToRegistry(devices)
                    }
                }
                
                // 监听连接状态
                scope.launch {
                    sidecarClient!!.isConnected.collect { connected ->
                        _isConnected.value = connected
                    }
                }
            }
            
            result
        } catch (e: Exception) {
            _isConnected.value = false
            Result.failure(e)
        }
    }
    
    override suspend fun disconnect() {
        discoveryJob?.cancel()
        statusJob?.cancel()
        
        sidecarClient?.disconnect()
        sidecarClient?.close()
        sidecarClient = null
        
        _isConnected.value = false
        _devices.value = emptyList()
    }
    
    override suspend fun startDiscovery() {
        discoveryJob?.cancel()
        
        sidecarClient?.startAutoDiscovery()
        sidecarClient?.startStatusSubscription()
    }
    
    override suspend fun stopDiscovery() {
        discoveryJob?.cancel()
        discoveryJob = null
        
        sidecarClient?.stopAutoDiscovery()
    }
    
    override suspend fun refreshDevices(): Result<List<GrpcDeviceInfo>> {
        val result = sidecarClient?.refreshDevices()
            ?: return Result.failure(Exception("Not connected"))
        
        if (result.isSuccess) {
            _devices.value = result.getOrNull() ?: emptyList()
        }
        
        return result
    }
    
    override suspend fun sendCommand(deviceId: String, command: ByteArray): Result<ByteArray> {
        return sidecarClient?.sendCommand(deviceId, command)
            ?: Result.failure(Exception("Not connected"))
    }
    
    override fun subscribeTelemetry(deviceId: String, telemetryType: String): Flow<TelemetryData> {
        return sidecarClient?.subscribeTelemetry(deviceId, telemetryType) ?: emptyFlow()
    }
    
    private fun syncToRegistry(grpcDevices: List<GrpcDeviceInfo>) {
        // 同步 gRPC 设备信息到本地注册中心
        grpcDevices.forEach { grpcDevice ->
            val existingDevice = deviceRegistry.getDevice(grpcDevice.deviceId)
            if (existingDevice == null) {
                // 创建包装设备
                val device = GrpcDeviceWrapper(grpcDevice)
                deviceRegistry.register(device)
            }
        }
        
        // 移除不存在的设备
        val grpcDeviceIds = grpcDevices.map { it.deviceId }.toSet()
        deviceRegistry.getAllDevices()
            .filter { it.deviceId !in grpcDeviceIds }
            .forEach { deviceRegistry.unregister(it.deviceId) }
    }
    
    override fun dispose() {
        scope.cancel()
        runBlocking {
            disconnect()
        }
    }
}

/**
 * gRPC 设备包装器
 */
class GrpcDeviceWrapper(
    private val grpcDevice: GrpcDeviceInfo
) : Device(
    DeviceInfo(
        deviceId = grpcDevice.deviceId,
        deviceType = grpcDevice.deviceType.toLocalType(),
        name = grpcDevice.name,
        manufacturer = grpcDevice.manufacturer,
        model = grpcDevice.model,
        firmwareVersion = grpcDevice.firmwareVersion,
        metadata = grpcDevice.metadataMap
    )
) {
    private val _status = MutableStateFlow(grpcDevice.status.toLocalStatus())
    override val status: StateFlow<DeviceStatus> = _status.asStateFlow()
    
    override suspend fun connect(): Result<Unit> {
        // 通过 gRPC 连接
        return Result.success(Unit)
    }
    
    override suspend fun disconnect(): Result<Unit> {
        return Result.success(Unit)
    }
    
    override suspend fun sendCommand(cmd: DeviceCommand): CommandResult {
        // 通过 DeviceHubService 发送命令
        return CommandResult.Success()
    }
    
    fun updateStatus(newStatus: com.ideabase.grpc.device.DeviceStatus) {
        _status.value = newStatus.toLocalStatus()
    }
}

// 类型转换扩展
private fun com.ideabase.grpc.device.DeviceType.toLocalType(): DeviceType = when (this) {
    com.ideabase.grpc.device.DeviceType.DEVICE_TYPE_XR_HEADSET -> DeviceType.XR_HEADSET
    com.ideabase.grpc.device.DeviceType.DEVICE_TYPE_DRONE_UAV -> DeviceType.DRONE_UAV
    com.ideabase.grpc.device.DeviceType.DEVICE_TYPE_ROBOT_ROS2 -> DeviceType.ROBOT_ROS2
    com.ideabase.grpc.device.DeviceType.DEVICE_TYPE_MCU_SENSOR -> DeviceType.MCU_SENSOR
    com.ideabase.grpc.device.DeviceType.DEVICE_TYPE_ANDROID_DEVICE -> DeviceType.ANDROID_DEVICE
    else -> DeviceType.UNKNOWN
}

private fun com.ideabase.grpc.device.DeviceStatus.toLocalStatus(): DeviceStatus = when (this) {
    com.ideabase.grpc.device.DeviceStatus.DEVICE_STATUS_ONLINE -> DeviceStatus.ONLINE
    com.ideabase.grpc.device.DeviceStatus.DEVICE_STATUS_OFFLINE -> DeviceStatus.OFFLINE
    com.ideabase.grpc.device.DeviceStatus.DEVICE_STATUS_CONNECTING -> DeviceStatus.CONNECTING
    com.ideabase.grpc.device.DeviceStatus.DEVICE_STATUS_BUSY -> DeviceStatus.BUSY
    com.ideabase.grpc.device.DeviceStatus.DEVICE_STATUS_ERROR -> DeviceStatus.ERROR
    else -> DeviceStatus.OFFLINE
}
