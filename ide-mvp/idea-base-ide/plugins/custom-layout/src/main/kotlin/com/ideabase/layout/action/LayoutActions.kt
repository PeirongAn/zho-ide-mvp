package com.ideabase.layout.action

import com.ideabase.layout.service.LayoutMode
import com.ideabase.layout.service.LayoutService
import com.intellij.openapi.actionSystem.AnAction
import com.intellij.openapi.actionSystem.AnActionEvent

/**
 * 切换到默认布局
 */
class SwitchToDefaultLayoutAction : AnAction() {
    
    override fun actionPerformed(e: AnActionEvent) {
        val project = e.project ?: return
        LayoutService.getInstance().switchLayout(project, LayoutMode.DEFAULT)
    }
    
    override fun update(e: AnActionEvent) {
        val isCurrentMode = LayoutService.getInstance().currentMode.value == LayoutMode.DEFAULT
        e.presentation.isEnabled = e.project != null && !isCurrentMode
    }
}

/**
 * 切换到 IdeaBase 布局
 */
class SwitchToIdeaBaseLayoutAction : AnAction() {
    
    override fun actionPerformed(e: AnActionEvent) {
        val project = e.project ?: return
        LayoutService.getInstance().switchLayout(project, LayoutMode.IDEABASE)
    }
    
    override fun update(e: AnActionEvent) {
        val isCurrentMode = LayoutService.getInstance().currentMode.value == LayoutMode.IDEABASE
        e.presentation.isEnabled = e.project != null && !isCurrentMode
    }
}

/**
 * 切换到专注模式
 */
class SwitchToFocusModeAction : AnAction() {
    
    override fun actionPerformed(e: AnActionEvent) {
        val project = e.project ?: return
        LayoutService.getInstance().switchLayout(project, LayoutMode.FOCUS)
    }
    
    override fun update(e: AnActionEvent) {
        val isCurrentMode = LayoutService.getInstance().currentMode.value == LayoutMode.FOCUS
        e.presentation.isEnabled = e.project != null && !isCurrentMode
    }
}
