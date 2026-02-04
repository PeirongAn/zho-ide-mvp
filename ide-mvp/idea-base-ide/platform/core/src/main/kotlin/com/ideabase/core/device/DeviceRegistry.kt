package com.ideabase.core.device

import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.map
import java.util.concurrent.ConcurrentHashMap

/**
 * 设备注册中心接口
 * 
 * 管理所有已注册设备，提供设备的增删改查能力
 */
interface DeviceRegistry {
    /**
     * 注册设备
     */
    fun register(device: Device)
    
    /**
     * 注销设备
     */
    fun unregister(deviceId: String): Device?
    
    /**
     * 根据 ID 获取设备
     */
    fun getDevice(deviceId: String): Device?
    
    /**
     * 获取所有设备
     */
    fun getAllDevices(): List<Device>
    
    /**
     * 根据类型获取设备
     */
    fun getDevicesByType(type: DeviceType): List<Device>
    
    /**
     * 观察设备列表变化
     */
    fun observeDevices(): StateFlow<List<Device>>
    
    /**
     * 观察指定设备
     */
    fun observeDevice(deviceId: String): Flow<Device?>
    
    /**
     * 设备数量
     */
    val deviceCount: Int
}

/**
 * 设备注册中心默认实现
 */
class DefaultDeviceRegistry : DeviceRegistry {
    
    private val devices = ConcurrentHashMap<String, Device>()
    private val _devicesFlow = MutableStateFlow<List<Device>>(emptyList())
    
    override fun register(device: Device) {
        devices[device.deviceId] = device
        updateFlow()
    }
    
    override fun unregister(deviceId: String): Device? {
        val removed = devices.remove(deviceId)
        if (removed != null) {
            updateFlow()
        }
        return removed
    }
    
    override fun getDevice(deviceId: String): Device? = devices[deviceId]
    
    override fun getAllDevices(): List<Device> = devices.values.toList()
    
    override fun getDevicesByType(type: DeviceType): List<Device> =
        devices.values.filter { it.deviceType == type }
    
    override fun observeDevices(): StateFlow<List<Device>> = _devicesFlow.asStateFlow()
    
    override fun observeDevice(deviceId: String): Flow<Device?> =
        _devicesFlow.map { list -> list.find { it.deviceId == deviceId } }
    
    override val deviceCount: Int
        get() = devices.size
    
    private fun updateFlow() {
        _devicesFlow.value = devices.values.toList()
    }
}
