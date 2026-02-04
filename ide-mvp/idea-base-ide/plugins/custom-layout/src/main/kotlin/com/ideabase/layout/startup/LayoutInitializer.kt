package com.ideabase.layout.startup

import com.ideabase.layout.service.LayoutMode
import com.ideabase.layout.service.LayoutService
import com.intellij.openapi.project.Project
import com.intellij.openapi.startup.ProjectActivity

/**
 * 项目启动时初始化布局
 */
class LayoutInitializer : ProjectActivity {
    
    override suspend fun execute(project: Project) {
        val layoutService = LayoutService.getInstance()
        
        // 检查用户设置，决定是否自动应用 IdeaBase 布局
        val settings = LayoutSettings.getInstance()
        
        if (settings.autoApplyIdeaBaseLayout) {
            // 延迟应用布局，等待 Tool Window 注册完成
            com.intellij.openapi.application.ApplicationManager.getApplication().invokeLater {
                layoutService.switchLayout(project, LayoutMode.IDEABASE)
            }
        }
    }
}

/**
 * 布局设置
 */
class LayoutSettings {
    var autoApplyIdeaBaseLayout: Boolean = false
    var rememberLastLayout: Boolean = true
    var lastLayoutMode: LayoutMode = LayoutMode.DEFAULT
    
    companion object {
        private val instance = LayoutSettings()
        
        fun getInstance(): LayoutSettings = instance
    }
}
