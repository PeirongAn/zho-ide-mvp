package com.ideabase.core.device

import kotlinx.coroutines.flow.StateFlow

/**
 * 设备类型枚举
 */
enum class DeviceType {
    UNKNOWN,
    XR_HEADSET,      // XR 头显设备
    DRONE_UAV,       // 无人机
    ROBOT_ROS2,      // ROS2 机器人
    MCU_SENSOR,      // MCU 传感器
    ANDROID_DEVICE   // Android 设备
}

/**
 * 设备状态
 */
enum class DeviceStatus {
    OFFLINE,    // 离线
    ONLINE,     // 在线
    CONNECTING, // 连接中
    BUSY,       // 忙碌
    ERROR       // 错误
}

/**
 * 设备元信息
 */
data class DeviceInfo(
    val deviceId: String,
    val deviceType: DeviceType,
    val name: String,
    val manufacturer: String = "",
    val model: String = "",
    val firmwareVersion: String = "",
    val metadata: Map<String, String> = emptyMap()
)

/**
 * 设备命令
 */
interface DeviceCommand {
    val commandId: String
    val targetDeviceId: String
    val timestamp: Long
}

/**
 * 命令执行结果
 */
sealed class CommandResult {
    data class Success(val data: Any? = null) : CommandResult()
    data class Failure(val error: String, val code: Int = -1) : CommandResult()
    data object Timeout : CommandResult()
}

/**
 * 设备抽象基类
 * 
 * 所有设备类型都需要实现此接口，提供统一的设备管理能力
 */
abstract class Device(
    val info: DeviceInfo
) {
    val deviceId: String get() = info.deviceId
    val deviceType: DeviceType get() = info.deviceType
    
    /**
     * 设备当前状态
     */
    abstract val status: StateFlow<DeviceStatus>
    
    /**
     * 连接设备
     */
    abstract suspend fun connect(): Result<Unit>
    
    /**
     * 断开设备连接
     */
    abstract suspend fun disconnect(): Result<Unit>
    
    /**
     * 发送命令到设备
     */
    abstract suspend fun sendCommand(cmd: DeviceCommand): CommandResult
    
    /**
     * 检查设备是否在线
     */
    fun isOnline(): Boolean = status.value == DeviceStatus.ONLINE
    
    override fun equals(other: Any?): Boolean {
        if (this === other) return true
        if (other !is Device) return false
        return deviceId == other.deviceId
    }
    
    override fun hashCode(): Int = deviceId.hashCode()
    
    override fun toString(): String = "Device(id=$deviceId, type=$deviceType, status=${status.value})"
}
