package com.ideabase.webview.action

import com.ideabase.webview.service.WebViewService
import com.intellij.openapi.actionSystem.AnAction
import com.intellij.openapi.actionSystem.AnActionEvent
import com.intellij.openapi.ui.Messages
import com.intellij.openapi.wm.ToolWindowManager
import com.intellij.ui.jcef.JBCefApp

/**
 * 打开 Coze Agent Action
 */
class OpenCozeAgentAction : AnAction() {
    
    override fun actionPerformed(e: AnActionEvent) {
        val project = e.project ?: return
        
        if (!JBCefApp.isSupported()) {
            Messages.showErrorDialog(
                project,
                "WebView 不可用，请使用带 JCEF 的 JetBrains Runtime",
                "WebView 错误"
            )
            return
        }
        
        // 打开 Coze Agent 工具窗口
        val toolWindow = ToolWindowManager.getInstance(project).getToolWindow("Coze Agent")
        toolWindow?.show()
    }
    
    override fun update(e: AnActionEvent) {
        e.presentation.isEnabled = e.project != null
    }
}

/**
 * 打开自定义 URL Action
 */
class OpenUrlAction : AnAction() {
    
    override fun actionPerformed(e: AnActionEvent) {
        val project = e.project ?: return
        
        if (!JBCefApp.isSupported()) {
            Messages.showErrorDialog(
                project,
                "WebView 不可用，请使用带 JCEF 的 JetBrains Runtime",
                "WebView 错误"
            )
            return
        }
        
        // 弹出输入对话框
        val url = Messages.showInputDialog(
            project,
            "请输入 URL:",
            "打开 WebView",
            null,
            "https://",
            null
        )
        
        if (!url.isNullOrBlank()) {
            val service = WebViewService.getInstance()
            val browserName = "custom-${System.currentTimeMillis()}"
            service.getOrCreateBrowser(browserName, url)
            
            // TODO: 打开新的编辑器标签页显示 WebView
            Messages.showInfoMessage(
                project,
                "WebView 已创建: $browserName",
                "WebView"
            )
        }
    }
}
