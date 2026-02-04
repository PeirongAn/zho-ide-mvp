package com.ideabase.ue.settings

import com.ideabase.ue.service.UEBridgeService
import com.intellij.openapi.options.Configurable
import com.intellij.ui.components.JBLabel
import com.intellij.ui.components.JBList
import com.intellij.ui.components.JBScrollPane
import com.intellij.ui.components.JBTextField
import com.intellij.util.ui.FormBuilder
import java.awt.BorderLayout
import javax.swing.*

/**
 * UE Bridge 设置页面
 */
class UEBridgeSettingsConfigurable : Configurable {
    
    private var settingsPanel: UEBridgeSettingsPanel? = null
    
    override fun getDisplayName(): String = "Unreal Engine Bridge"
    
    override fun createComponent(): JComponent {
        settingsPanel = UEBridgeSettingsPanel()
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
class UEBridgeSettingsPanel {
    
    private val service = UEBridgeService.getInstance()
    
    // UE 安装路径
    private val customEnginePath = JBTextField()
    private val detectedInstallations = JBList<String>()
    
    // Remote Control 设置
    private val remoteHost = JBTextField("127.0.0.1")
    private val remotePort = JBTextField("30010")
    private val autoConnect = JCheckBox("启动时自动连接")
    
    // 构建设置
    private val defaultPlatform = JComboBox(arrayOf("Win64", "Mac", "Linux", "Android", "iOS"))
    private val defaultConfiguration = JComboBox(arrayOf("Development", "Shipping", "DebugGame"))
    
    val panel: JPanel = JPanel(BorderLayout())
    
    init {
        setupUI()
        reset()
    }
    
    private fun setupUI() {
        val mainPanel = FormBuilder.createFormBuilder()
            .addComponent(JBLabel("<html><h3>Unreal Engine 安装</h3></html>"))
            .addLabeledComponent("自定义引擎路径:", customEnginePath)
            .addComponent(JBLabel("检测到的安装:"))
            .addComponent(JBScrollPane(detectedInstallations).apply { 
                preferredSize = java.awt.Dimension(400, 100) 
            })
            .addSeparator()
            .addComponent(JBLabel("<html><h3>Remote Control</h3></html>"))
            .addLabeledComponent("Host:", remoteHost)
            .addLabeledComponent("Port:", remotePort)
            .addComponent(autoConnect)
            .addSeparator()
            .addComponent(JBLabel("<html><h3>构建默认设置</h3></html>"))
            .addLabeledComponent("目标平台:", defaultPlatform)
            .addLabeledComponent("构建配置:", defaultConfiguration)
            .addComponentFillVertically(JPanel(), 0)
            .panel
        
        panel.add(mainPanel, BorderLayout.NORTH)
        
        // 检测 UE 安装
        val installations = service.detectUEInstallations()
        detectedInstallations.setListData(installations.toTypedArray())
    }
    
    fun isModified(): Boolean {
        // TODO: 实现修改检测
        return false
    }
    
    fun apply() {
        // TODO: 保存设置
    }
    
    fun reset() {
        remoteHost.text = "127.0.0.1"
        remotePort.text = "30010"
        autoConnect.isSelected = false
        defaultPlatform.selectedIndex = 0
        defaultConfiguration.selectedIndex = 0
    }
}
