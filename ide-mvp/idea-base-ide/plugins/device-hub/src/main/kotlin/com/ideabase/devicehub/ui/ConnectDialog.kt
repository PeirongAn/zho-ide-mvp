package com.ideabase.devicehub.ui

import com.ideabase.devicehub.settings.DeviceHubState
import com.ideabase.devicehub.settings.ZenohModeOption
import com.intellij.openapi.project.Project
import com.intellij.openapi.ui.DialogWrapper
import com.intellij.openapi.ui.ValidationInfo
import com.intellij.ui.components.JBCheckBox
import com.intellij.ui.components.JBLabel
import com.intellij.ui.components.JBTextField
import com.intellij.util.ui.FormBuilder
import com.intellij.util.ui.JBUI
import java.awt.BorderLayout
import javax.swing.*

/**
 * Sidecar 连接对话框
 */
class ConnectDialog(
    project: Project?,
    private val onConnect: (ConnectionConfig) -> Unit
) : DialogWrapper(project) {
    
    private val state = DeviceHubState.getInstance()
    
    private val hostField = JBTextField(state.sidecarHost).apply {
        columns = 20
    }
    
    private val portField = JBTextField(state.sidecarPort.toString()).apply {
        columns = 6
    }
    
    private val zenohModeCombo = JComboBox(ZenohModeOption.values()).apply {
        selectedItem = state.zenohMode
    }
    
    private val routerEndpointsField = JBTextField(state.zenohRouterEndpoints.joinToString(",")).apply {
        toolTipText = "多个地址用逗号分隔，如: tcp/192.168.1.1:7447,tcp/192.168.1.2:7447"
    }
    
    private val autoConnectCheckbox = JBCheckBox("启动时自动连接", state.autoConnectOnStartup)
    private val saveSettingsCheckbox = JBCheckBox("保存为默认设置", true)
    
    init {
        title = "连接到 Zenoh Sidecar"
        setOKButtonText("连接")
        init()
    }
    
    override fun createCenterPanel(): JComponent {
        val panel = JPanel(BorderLayout())
        panel.border = JBUI.Borders.empty(10)
        
        val form = FormBuilder.createFormBuilder()
            .addLabeledComponent(JBLabel("Sidecar 主机:"), hostField)
            .addLabeledComponent(JBLabel("端口:"), portField)
            .addSeparator()
            .addLabeledComponent(JBLabel("Zenoh 模式:"), zenohModeCombo)
            .addLabeledComponent(JBLabel("路由器地址:"), routerEndpointsField)
            .addTooltip("仅在 Client 模式下需要指定路由器地址")
            .addSeparator()
            .addComponent(autoConnectCheckbox)
            .addComponent(saveSettingsCheckbox)
            .panel
        
        panel.add(form, BorderLayout.CENTER)
        
        // 提示信息
        val tipLabel = JBLabel("<html><small>确保 Zenoh Sidecar 服务已启动：<code>cd zenoh-sidecar && cargo run</code></small></html>")
        tipLabel.border = JBUI.Borders.emptyTop(10)
        panel.add(tipLabel, BorderLayout.SOUTH)
        
        return panel
    }
    
    override fun doValidate(): ValidationInfo? {
        if (hostField.text.isBlank()) {
            return ValidationInfo("请输入主机地址", hostField)
        }
        
        val port = portField.text.toIntOrNull()
        if (port == null || port !in 1..65535) {
            return ValidationInfo("请输入有效的端口号 (1-65535)", portField)
        }
        
        val zenohMode = zenohModeCombo.selectedItem as ZenohModeOption
        if (zenohMode == ZenohModeOption.CLIENT && routerEndpointsField.text.isBlank()) {
            return ValidationInfo("Client 模式需要指定路由器地址", routerEndpointsField)
        }
        
        return null
    }
    
    override fun doOKAction() {
        val config = ConnectionConfig(
            host = hostField.text.trim(),
            port = portField.text.toInt(),
            zenohMode = zenohModeCombo.selectedItem as ZenohModeOption,
            routerEndpoints = routerEndpointsField.text
                .split(",")
                .map { it.trim() }
                .filter { it.isNotEmpty() },
            autoConnect = autoConnectCheckbox.isSelected
        )
        
        // 保存设置
        if (saveSettingsCheckbox.isSelected) {
            state.sidecarHost = config.host
            state.sidecarPort = config.port
            state.zenohMode = config.zenohMode
            state.zenohRouterEndpoints = config.routerEndpoints.toMutableList()
            state.autoConnectOnStartup = config.autoConnect
        }
        
        onConnect(config)
        super.doOKAction()
    }
}

/**
 * 连接配置
 */
data class ConnectionConfig(
    val host: String,
    val port: Int,
    val zenohMode: ZenohModeOption,
    val routerEndpoints: List<String>,
    val autoConnect: Boolean
)
