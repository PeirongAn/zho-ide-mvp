package com.ideabase.devicehub.settings

import com.intellij.openapi.options.Configurable
import com.intellij.ui.components.JBCheckBox
import com.intellij.ui.components.JBLabel
import com.intellij.ui.components.JBTextField
import com.intellij.util.ui.FormBuilder
import javax.swing.JComboBox
import javax.swing.JComponent
import javax.swing.JPanel

/**
 * Device Hub 设置页面
 */
class DeviceHubSettingsConfigurable : Configurable {
    
    private var settingsPanel: DeviceHubSettingsPanel? = null
    
    override fun getDisplayName(): String = "Device Hub"
    
    override fun createComponent(): JComponent {
        settingsPanel = DeviceHubSettingsPanel()
        return settingsPanel!!.panel
    }
    
    override fun isModified(): Boolean {
        return settingsPanel?.isModified() ?: false
    }
    
    override fun apply() {
        settingsPanel?.apply()
    }
    
    override fun reset() {
        settingsPanel?.reset()
    }
    
    override fun disposeUIResources() {
        settingsPanel = null
    }
}

/**
 * 设置面板
 */
class DeviceHubSettingsPanel {
    
    private val state = DeviceHubState.getInstance()
    
    // Sidecar 连接配置
    private val sidecarHostField = JBTextField().apply { columns = 20 }
    private val sidecarPortField = JBTextField().apply { columns = 6 }
    private val autoConnectCheckbox = JBCheckBox("启动时自动连接")
    
    // Zenoh 配置
    private val zenohModeCombo = JComboBox(ZenohModeOption.values())
    private val routerEndpointsField = JBTextField().apply { 
        columns = 30
        toolTipText = "多个地址用逗号分隔，如: tcp/192.168.1.1:7447,tcp/192.168.1.2:7447"
    }
    
    // 设备发现配置
    private val autoDiscoveryCheckbox = JBCheckBox("自动发现设备")
    private val discoveryTimeoutField = JBTextField().apply { columns = 6 }
    
    // 遥测配置
    private val maxTelemetryRateField = JBTextField().apply { columns = 6 }
    private val enableTelemetryLoggingCheckbox = JBCheckBox("启用遥测日志")
    private val telemetryLogPathField = JBTextField().apply { columns = 30 }
    
    // UI 配置
    private val showOfflineDevicesCheckbox = JBCheckBox("显示离线设备")
    private val sortOrderCombo = JComboBox(DeviceSortOrder.values())
    private val groupByTypeCheckbox = JBCheckBox("按类型分组")
    
    val panel: JPanel = FormBuilder.createFormBuilder()
        .addSeparator()
        .addLabeledComponent(JBLabel("<html><b>Sidecar 连接</b></html>"), JPanel())
        .addLabeledComponent(JBLabel("主机地址:"), sidecarHostField)
        .addLabeledComponent(JBLabel("端口:"), sidecarPortField)
        .addComponent(autoConnectCheckbox)
        .addSeparator()
        .addLabeledComponent(JBLabel("<html><b>Zenoh 配置</b></html>"), JPanel())
        .addLabeledComponent(JBLabel("运行模式:"), zenohModeCombo)
        .addLabeledComponent(JBLabel("路由器地址:"), routerEndpointsField)
        .addTooltip("仅在 Client 模式下需要")
        .addSeparator()
        .addLabeledComponent(JBLabel("<html><b>设备发现</b></html>"), JPanel())
        .addComponent(autoDiscoveryCheckbox)
        .addLabeledComponent(JBLabel("发现超时 (ms):"), discoveryTimeoutField)
        .addSeparator()
        .addLabeledComponent(JBLabel("<html><b>遥测数据</b></html>"), JPanel())
        .addLabeledComponent(JBLabel("最大采样率 (Hz):"), maxTelemetryRateField)
        .addComponent(enableTelemetryLoggingCheckbox)
        .addLabeledComponent(JBLabel("日志路径:"), telemetryLogPathField)
        .addSeparator()
        .addLabeledComponent(JBLabel("<html><b>界面设置</b></html>"), JPanel())
        .addComponent(showOfflineDevicesCheckbox)
        .addLabeledComponent(JBLabel("排序方式:"), sortOrderCombo)
        .addComponent(groupByTypeCheckbox)
        .addComponentFillVertically(JPanel(), 0)
        .panel
    
    init {
        reset()
    }
    
    fun isModified(): Boolean {
        return sidecarHostField.text != state.sidecarHost ||
            sidecarPortField.text.toIntOrNull() != state.sidecarPort ||
            autoConnectCheckbox.isSelected != state.autoConnectOnStartup ||
            zenohModeCombo.selectedItem != state.zenohMode ||
            routerEndpointsField.text != state.zenohRouterEndpoints.joinToString(",") ||
            autoDiscoveryCheckbox.isSelected != state.autoDiscoveryEnabled ||
            discoveryTimeoutField.text.toIntOrNull() != state.discoveryTimeoutMs ||
            maxTelemetryRateField.text.toIntOrNull() != state.maxTelemetryRateHz ||
            enableTelemetryLoggingCheckbox.isSelected != state.enableTelemetryLogging ||
            telemetryLogPathField.text != state.telemetryLogPath ||
            showOfflineDevicesCheckbox.isSelected != state.showOfflineDevices ||
            sortOrderCombo.selectedItem != state.sortOrder ||
            groupByTypeCheckbox.isSelected != state.groupByType
    }
    
    fun apply() {
        state.sidecarHost = sidecarHostField.text
        state.sidecarPort = sidecarPortField.text.toIntOrNull() ?: 50051
        state.autoConnectOnStartup = autoConnectCheckbox.isSelected
        state.zenohMode = zenohModeCombo.selectedItem as ZenohModeOption
        state.zenohRouterEndpoints = routerEndpointsField.text
            .split(",")
            .map { it.trim() }
            .filter { it.isNotEmpty() }
            .toMutableList()
        state.autoDiscoveryEnabled = autoDiscoveryCheckbox.isSelected
        state.discoveryTimeoutMs = discoveryTimeoutField.text.toIntOrNull() ?: 3000
        state.maxTelemetryRateHz = maxTelemetryRateField.text.toIntOrNull() ?: 100
        state.enableTelemetryLogging = enableTelemetryLoggingCheckbox.isSelected
        state.telemetryLogPath = telemetryLogPathField.text
        state.showOfflineDevices = showOfflineDevicesCheckbox.isSelected
        state.sortOrder = sortOrderCombo.selectedItem as DeviceSortOrder
        state.groupByType = groupByTypeCheckbox.isSelected
    }
    
    fun reset() {
        sidecarHostField.text = state.sidecarHost
        sidecarPortField.text = state.sidecarPort.toString()
        autoConnectCheckbox.isSelected = state.autoConnectOnStartup
        zenohModeCombo.selectedItem = state.zenohMode
        routerEndpointsField.text = state.zenohRouterEndpoints.joinToString(",")
        autoDiscoveryCheckbox.isSelected = state.autoDiscoveryEnabled
        discoveryTimeoutField.text = state.discoveryTimeoutMs.toString()
        maxTelemetryRateField.text = state.maxTelemetryRateHz.toString()
        enableTelemetryLoggingCheckbox.isSelected = state.enableTelemetryLogging
        telemetryLogPathField.text = state.telemetryLogPath
        showOfflineDevicesCheckbox.isSelected = state.showOfflineDevices
        sortOrderCombo.selectedItem = state.sortOrder
        groupByTypeCheckbox.isSelected = state.groupByType
    }
}
