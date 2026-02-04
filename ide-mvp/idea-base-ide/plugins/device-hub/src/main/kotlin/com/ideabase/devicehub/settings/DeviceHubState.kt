package com.ideabase.devicehub.settings

import com.intellij.openapi.application.ApplicationManager
import com.intellij.openapi.components.PersistentStateComponent
import com.intellij.openapi.components.State
import com.intellij.openapi.components.Storage
import com.intellij.util.xmlb.XmlSerializerUtil

/**
 * Device Hub 持久化设置状态
 */
@State(
    name = "DeviceHubSettings",
    storages = [Storage("ideabase-device-hub.xml")]
)
class DeviceHubState : PersistentStateComponent<DeviceHubState> {
    
    // Sidecar 连接配置
    var sidecarHost: String = "localhost"
    var sidecarPort: Int = 50051
    var autoConnectOnStartup: Boolean = false
    
    // Zenoh 配置
    var zenohMode: ZenohModeOption = ZenohModeOption.PEER
    var zenohRouterEndpoints: MutableList<String> = mutableListOf()
    var zenohListenEndpoints: MutableList<String> = mutableListOf()
    
    // 设备发现配置
    var autoDiscoveryEnabled: Boolean = true
    var discoveryTimeoutMs: Int = 3000
    var deviceTypeFilters: MutableList<String> = mutableListOf()
    
    // 遥测配置
    var maxTelemetryRateHz: Int = 100
    var enableTelemetryLogging: Boolean = false
    var telemetryLogPath: String = ""
    
    // UI 配置
    var showOfflineDevices: Boolean = true
    var sortOrder: DeviceSortOrder = DeviceSortOrder.BY_NAME
    var groupByType: Boolean = true
    
    // 最近连接的设备
    var recentDevices: MutableList<RecentDevice> = mutableListOf()
    
    override fun getState(): DeviceHubState = this
    
    override fun loadState(state: DeviceHubState) {
        XmlSerializerUtil.copyBean(state, this)
    }
    
    /**
     * 添加最近设备
     */
    fun addRecentDevice(deviceId: String, deviceName: String, deviceType: String) {
        // 移除已存在的
        recentDevices.removeIf { it.deviceId == deviceId }
        
        // 添加到最前
        recentDevices.add(0, RecentDevice(deviceId, deviceName, deviceType, System.currentTimeMillis()))
        
        // 最多保留 10 个
        if (recentDevices.size > 10) {
            recentDevices = recentDevices.take(10).toMutableList()
        }
    }
    
    companion object {
        fun getInstance(): DeviceHubState =
            ApplicationManager.getApplication().getService(DeviceHubState::class.java)
    }
}

/**
 * Zenoh 模式选项
 */
enum class ZenohModeOption(val displayName: String) {
    PEER("Peer (P2P)"),
    CLIENT("Client"),
    ROUTER("Router");
    
    override fun toString(): String = displayName
}

/**
 * 设备排序方式
 */
enum class DeviceSortOrder(val displayName: String) {
    BY_NAME("按名称"),
    BY_TYPE("按类型"),
    BY_STATUS("按状态"),
    BY_LAST_SEEN("按最后连接");
    
    override fun toString(): String = displayName
}

/**
 * 最近连接的设备
 */
data class RecentDevice(
    var deviceId: String = "",
    var deviceName: String = "",
    var deviceType: String = "",
    var lastConnectedMs: Long = 0
) {
    // 无参构造函数用于 XML 序列化
    constructor() : this("", "", "", 0)
}
