package com.ideabase.zenoh

import com.ideabase.core.device.DeviceType

/**
 * Topic 构建器
 * 
 * Topic 命名规范：
 * - device/{device_type}/{device_id}/{data_type}
 * 
 * 示例:
 * - device/xr/headset-001/pose
 * - device/drone/uav-alpha/telemetry
 * - device/robot/ros2-arm/cmd_vel
 */
object TopicBuilder {
    
    private const val PREFIX_DEVICE = "device"
    private const val PREFIX_SYSTEM = "system"
    
    /**
     * 设备数据类型
     */
    enum class DataType(val value: String) {
        STATUS("status"),           // 设备状态 (1Hz)
        TELEMETRY("telemetry"),     // 遥测数据 (10-100Hz)
        POSE("pose"),               // 姿态数据 (90Hz for XR)
        COMMAND("cmd"),             // 控制指令
        VIDEO("video"),             // 视频流
        AUDIO("audio"),             // 音频流
        EVENT("event"),             // 事件通知
        CONFIG("config")            // 配置数据
    }
    
    /**
     * 构建设备 Topic
     */
    fun device(
        deviceType: DeviceType,
        deviceId: String,
        dataType: DataType
    ): String {
        val typeStr = deviceType.name.lowercase().replace("_", "-")
        return "$PREFIX_DEVICE/$typeStr/$deviceId/${dataType.value}"
    }
    
    /**
     * 构建设备 Topic（使用字符串类型）
     */
    fun device(
        deviceType: String,
        deviceId: String,
        dataType: String
    ): String = "$PREFIX_DEVICE/$deviceType/$deviceId/$dataType"
    
    /**
     * 构建系统 Topic
     */
    fun system(component: String, event: String): String =
        "$PREFIX_SYSTEM/$component/$event"
    
    /**
     * 订阅某类型所有设备
     */
    fun allDevicesOfType(deviceType: DeviceType, dataType: DataType): String {
        val typeStr = deviceType.name.lowercase().replace("_", "-")
        return "$PREFIX_DEVICE/$typeStr/*/${dataType.value}"
    }
    
    /**
     * 订阅某设备所有数据
     */
    fun allDataOfDevice(deviceType: DeviceType, deviceId: String): String {
        val typeStr = deviceType.name.lowercase().replace("_", "-")
        return "$PREFIX_DEVICE/$typeStr/$deviceId/*"
    }
    
    /**
     * 订阅所有设备状态
     */
    fun allDeviceStatus(): String = "$PREFIX_DEVICE/*/*/status"
    
    /**
     * 解析 Topic
     */
    fun parse(topic: String): TopicInfo? {
        val parts = topic.split("/")
        if (parts.size < 4 || parts[0] != PREFIX_DEVICE) return null
        
        return TopicInfo(
            prefix = parts[0],
            deviceType = parts[1],
            deviceId = parts[2],
            dataType = parts[3]
        )
    }
}

/**
 * Topic 解析结果
 */
data class TopicInfo(
    val prefix: String,
    val deviceType: String,
    val deviceId: String,
    val dataType: String
)
