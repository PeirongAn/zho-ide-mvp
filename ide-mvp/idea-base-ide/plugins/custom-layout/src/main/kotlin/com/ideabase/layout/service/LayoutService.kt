package com.ideabase.layout.service

import com.intellij.openapi.Disposable
import com.intellij.openapi.application.ApplicationManager
import com.intellij.openapi.components.Service
import com.intellij.openapi.project.Project
import com.intellij.openapi.wm.ToolWindow
import com.intellij.openapi.wm.ToolWindowAnchor
import com.intellij.openapi.wm.ToolWindowManager
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

/**
 * 布局模式
 */
enum class LayoutMode {
    DEFAULT,    // IntelliJ 默认布局
    IDEABASE,   // IdeaBase 自定义布局
    FOCUS       // 专注模式（最大化编辑器）
}

/**
 * 布局服务接口
 */
interface LayoutService : Disposable {
    
    /**
     * 当前布局模式
     */
    val currentMode: StateFlow<LayoutMode>
    
    /**
     * 切换布局模式
     */
    fun switchLayout(project: Project, mode: LayoutMode)
    
    /**
     * 应用 IdeaBase 布局
     */
    fun applyIdeaBaseLayout(project: Project)
    
    /**
     * 恢复默认布局
     */
    fun restoreDefaultLayout(project: Project)
    
    /**
     * 进入专注模式
     */
    fun enterFocusMode(project: Project)
    
    /**
     * 隐藏指定的 Tool Window
     */
    fun hideToolWindow(project: Project, toolWindowId: String)
    
    /**
     * 显示指定的 Tool Window
     */
    fun showToolWindow(project: Project, toolWindowId: String)
    
    /**
     * 设置 Tool Window 锚点位置
     */
    fun setToolWindowAnchor(project: Project, toolWindowId: String, anchor: ToolWindowAnchor)
    
    companion object {
        fun getInstance(): LayoutService =
            ApplicationManager.getApplication().getService(LayoutService::class.java)
    }
}

/**
 * 布局服务实现
 */
@Service(Service.Level.APP)
class LayoutServiceImpl : LayoutService {
    
    private val _currentMode = MutableStateFlow(LayoutMode.DEFAULT)
    override val currentMode: StateFlow<LayoutMode> = _currentMode.asStateFlow()
    
    // 要隐藏的默认 Tool Window
    private val defaultToolWindowsToHide = listOf(
        "Project",
        "Structure",
        "Favorites",
        "TODO",
        "Problems",
        "Terminal",
        "Services",
        "Build",
        "Run",
        "Debug",
        "Git",
        "Commit"
    )
    
    // IdeaBase 自定义 Tool Window
    private val ideaBaseToolWindows = listOf(
        "Device Hub",
        "Coze Agent",
        "Topology"
    )
    
    override fun switchLayout(project: Project, mode: LayoutMode) {
        when (mode) {
            LayoutMode.DEFAULT -> restoreDefaultLayout(project)
            LayoutMode.IDEABASE -> applyIdeaBaseLayout(project)
            LayoutMode.FOCUS -> enterFocusMode(project)
        }
        _currentMode.value = mode
    }
    
    override fun applyIdeaBaseLayout(project: Project) {
        val toolWindowManager = ToolWindowManager.getInstance(project)
        
        // 隐藏默认 Tool Window
        defaultToolWindowsToHide.forEach { id ->
            toolWindowManager.getToolWindow(id)?.hide()
        }
        
        // 配置 IdeaBase Tool Window
        configureIdeaBaseToolWindows(project, toolWindowManager)
    }
    
    override fun restoreDefaultLayout(project: Project) {
        val toolWindowManager = ToolWindowManager.getInstance(project)
        
        // 恢复默认 Tool Window
        toolWindowManager.getToolWindow("Project")?.show()
    }
    
    override fun enterFocusMode(project: Project) {
        val toolWindowManager = ToolWindowManager.getInstance(project)
        
        // 隐藏所有 Tool Window
        toolWindowManager.toolWindowIds.forEach { id ->
            toolWindowManager.getToolWindow(id)?.hide()
        }
    }
    
    override fun hideToolWindow(project: Project, toolWindowId: String) {
        ToolWindowManager.getInstance(project).getToolWindow(toolWindowId)?.hide()
    }
    
    override fun showToolWindow(project: Project, toolWindowId: String) {
        ToolWindowManager.getInstance(project).getToolWindow(toolWindowId)?.show()
    }
    
    override fun setToolWindowAnchor(project: Project, toolWindowId: String, anchor: ToolWindowAnchor) {
        ToolWindowManager.getInstance(project).getToolWindow(toolWindowId)?.setAnchor(anchor, null)
    }
    
    override fun dispose() {
        // 清理资源
    }
    
    private fun configureIdeaBaseToolWindows(project: Project, manager: ToolWindowManager) {
        // Device Hub - 右侧
        manager.getToolWindow("Device Hub")?.let { tw ->
            tw.setAnchor(ToolWindowAnchor.RIGHT, null)
            tw.show()
        }
        
        // Coze Agent - 底部
        manager.getToolWindow("Coze Agent")?.let { tw ->
            tw.setAnchor(ToolWindowAnchor.BOTTOM, null)
        }
    }
}
