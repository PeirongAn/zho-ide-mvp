package com.ideabase.layout.settings

import com.ideabase.layout.startup.LayoutSettings
import com.intellij.openapi.options.Configurable
import com.intellij.ui.components.JBCheckBox
import com.intellij.ui.components.JBLabel
import com.intellij.util.ui.FormBuilder
import javax.swing.JComponent
import javax.swing.JPanel

/**
 * 布局设置页面
 */
class LayoutSettingsConfigurable : Configurable {
    
    private var settingsPanel: LayoutSettingsPanel? = null
    
    override fun getDisplayName(): String = "IdeaBase Layout"
    
    override fun createComponent(): JComponent {
        settingsPanel = LayoutSettingsPanel()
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
class LayoutSettingsPanel {
    
    private val settings = LayoutSettings.getInstance()
    
    private val autoApplyCheckbox = JBCheckBox("启动时自动应用 IdeaBase 布局")
    private val rememberLayoutCheckbox = JBCheckBox("记住上次使用的布局")
    
    val panel: JPanel = FormBuilder.createFormBuilder()
        .addComponent(JBLabel("<html><h3>布局设置</h3></html>"))
        .addComponent(autoApplyCheckbox)
        .addComponent(rememberLayoutCheckbox)
        .addSeparator()
        .addComponent(JBLabel("<html><p>IdeaBase 布局会隐藏默认的 IntelliJ 面板，<br/>显示 Device Hub、Coze Agent 等自定义面板。</p></html>"))
        .addComponentFillVertically(JPanel(), 0)
        .panel
    
    init {
        reset()
    }
    
    fun isModified(): Boolean {
        return autoApplyCheckbox.isSelected != settings.autoApplyIdeaBaseLayout ||
               rememberLayoutCheckbox.isSelected != settings.rememberLastLayout
    }
    
    fun apply() {
        settings.autoApplyIdeaBaseLayout = autoApplyCheckbox.isSelected
        settings.rememberLastLayout = rememberLayoutCheckbox.isSelected
    }
    
    fun reset() {
        autoApplyCheckbox.isSelected = settings.autoApplyIdeaBaseLayout
        rememberLayoutCheckbox.isSelected = settings.rememberLastLayout
    }
}
