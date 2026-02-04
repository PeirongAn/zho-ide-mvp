package com.ideabase.devicehub.service

import com.ideabase.core.device.Device
import com.ideabase.core.device.DeviceType
import com.intellij.openapi.Disposable
import com.intellij.openapi.components.Service
import com.intellij.openapi.project.Project
import kotlinx.coroutines.flow.StateFlow

/**
 * 项目级设备管理器接口
 * 
 * 管理与特定项目关联的设备
 */
interface ProjectDeviceManager : Disposable {
    
    /**
     * 项目关联的设备列表
     */
    val projectDevices: StateFlow<List<Device>>
    
    /**
     * 关联设备到项目
     */
    fun associateDevice(deviceId: String)
    
    /**
     * 取消设备关联
     */
    fun disassociateDevice(deviceId: String)
    
    /**
     * 获取项目的主要设备（如当前调试目标）
     */
    fun getPrimaryDevice(): Device?
    
    /**
     * 设置主要设备
     */
    fun setPrimaryDevice(deviceId: String?)
    
    /**
     * 获取指定类型的设备
     */
    fun getDevicesByType(type: DeviceType): List<Device>
    
    companion object {
        fun getInstance(project: Project): ProjectDeviceManager =
            project.getService(ProjectDeviceManager::class.java)
    }
}

/**
 * 项目级设备管理器实现
 */
@Service(Service.Level.PROJECT)
class ProjectDeviceManagerImpl(private val project: Project) : ProjectDeviceManager {
    
    private val hubService = DeviceHubService.getInstance()
    private val associatedDeviceIds = mutableSetOf<String>()
    private var primaryDeviceId: String? = null
    
    private val _projectDevices = kotlinx.coroutines.flow.MutableStateFlow<List<Device>>(emptyList())
    override val projectDevices: StateFlow<List<Device>> = _projectDevices
    
    override fun associateDevice(deviceId: String) {
        associatedDeviceIds.add(deviceId)
        updateProjectDevices()
    }
    
    override fun disassociateDevice(deviceId: String) {
        associatedDeviceIds.remove(deviceId)
        if (primaryDeviceId == deviceId) {
            primaryDeviceId = null
        }
        updateProjectDevices()
    }
    
    override fun getPrimaryDevice(): Device? {
        return primaryDeviceId?.let { hubService.deviceRegistry.getDevice(it) }
    }
    
    override fun setPrimaryDevice(deviceId: String?) {
        primaryDeviceId = deviceId
    }
    
    override fun getDevicesByType(type: DeviceType): List<Device> {
        return _projectDevices.value.filter { it.deviceType == type }
    }
    
    override fun dispose() {
        associatedDeviceIds.clear()
        primaryDeviceId = null
    }
    
    private fun updateProjectDevices() {
        val devices = associatedDeviceIds.mapNotNull { 
            hubService.deviceRegistry.getDevice(it) 
        }
        _projectDevices.value = devices
    }
}
