package com.ideabase.core.device

import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.SharedFlow

/**
 * 发现的设备信息
 */
data class DiscoveredDevice(
    val deviceId: String,
    val deviceType: DeviceType,
    val name: String,
    val address: String,           // 网络地址或连接标识
    val protocol: String,          // 通信协议
    val metadata: Map<String, String> = emptyMap(),
    val discoveredAt: Long = System.currentTimeMillis()
)

/**
 * 发现事件
 */
sealed class DiscoveryEvent {
    data class DeviceFound(val device: DiscoveredDevice) : DiscoveryEvent()
    data class DeviceLost(val deviceId: String) : DiscoveryEvent()
    data class DiscoveryError(val error: Throwable) : DiscoveryEvent()
}

/**
 * 设备发现服务接口
 * 
 * 负责自动发现网络中的设备
 */
interface DeviceDiscovery {
    /**
     * 开始设备发现
     */
    suspend fun startDiscovery()
    
    /**
     * 停止设备发现
     */
    suspend fun stopDiscovery()
    
    /**
     * 是否正在发现
     */
    val isDiscovering: Boolean
    
    /**
     * 发现事件流
     */
    val discoveryEvents: SharedFlow<DiscoveryEvent>
    
    /**
     * 当前发现的设备列表
     */
    val discoveredDevices: Flow<List<DiscoveredDevice>>
}

/**
 * 设备发现服务提供者
 * 
 * 用于扩展不同协议的设备发现能力
 */
interface DeviceDiscoveryProvider {
    /**
     * 提供者名称
     */
    val name: String
    
    /**
     * 支持的设备类型
     */
    val supportedDeviceTypes: Set<DeviceType>
    
    /**
     * 创建发现服务实例
     */
    fun createDiscovery(): DeviceDiscovery
}
