package com.ideabase.devicehub.extension

import com.ideabase.core.device.Device
import com.ideabase.core.device.DeviceInfo
import com.ideabase.core.device.DeviceType
import com.intellij.openapi.extensions.ExtensionPointName
import javax.swing.Icon

/**
 * 设备类型提供者扩展点
 * 
 * 允许第三方插件扩展支持的设备类型
 */
interface DeviceTypeProvider {
    
    /**
     * 支持的设备类型
     */
    val deviceType: DeviceType
    
    /**
     * 设备类型显示名称
     */
    val displayName: String
    
    /**
     * 设备类型图标
     */
    val icon: Icon?
    
    /**
     * 设备类型描述
     */
    val description: String
    
    /**
     * 创建设备实例
     */
    fun createDevice(info: DeviceInfo): Device
    
    /**
     * 是否支持该设备
     */
    fun supports(info: DeviceInfo): Boolean
    
    companion object {
        val EP_NAME: ExtensionPointName<DeviceTypeProvider> =
            ExtensionPointName.create("com.ideabase.device-hub.deviceTypeProvider")
        
        fun findProvider(type: DeviceType): DeviceTypeProvider? =
            EP_NAME.extensionList.find { it.deviceType == type }
        
        fun findProvider(info: DeviceInfo): DeviceTypeProvider? =
            EP_NAME.extensionList.find { it.supports(info) }
    }
}

/**
 * 遥测数据渲染器扩展点
 */
interface TelemetryRenderer {
    
    /**
     * 支持的设备类型
     */
    val supportedDeviceTypes: Set<DeviceType>
    
    /**
     * 数据类型名称
     */
    val dataTypeName: String
    
    /**
     * 渲染遥测数据
     * 
     * @param data 遥测数据字节数组
     * @return 渲染后的文本
     */
    fun render(data: ByteArray): String
    
    /**
     * 获取渲染面板
     */
    fun createPanel(): javax.swing.JPanel?
    
    companion object {
        val EP_NAME: ExtensionPointName<TelemetryRenderer> =
            ExtensionPointName.create("com.ideabase.device-hub.telemetryRenderer")
    }
}
