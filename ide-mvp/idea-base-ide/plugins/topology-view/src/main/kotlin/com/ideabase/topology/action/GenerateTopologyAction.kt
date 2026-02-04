package com.ideabase.topology.action

import com.ideabase.topology.service.TopologyService
import com.intellij.notification.NotificationGroupManager
import com.intellij.notification.NotificationType
import com.intellij.openapi.actionSystem.AnAction
import com.intellij.openapi.actionSystem.AnActionEvent
import com.intellij.openapi.project.Project
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch

/**
 * 从设备生成拓扑 Action
 */
class GenerateTopologyAction : AnAction() {
    
    private val scope = CoroutineScope(Dispatchers.Main)
    
    override fun actionPerformed(e: AnActionEvent) {
        val project = e.project ?: return
        
        scope.launch {
            try {
                val service = TopologyService.getInstance()
                val topology = service.generateFromDevices()
                
                showNotification(
                    project,
                    "拓扑已生成",
                    "已从 ${topology.nodes.size - 1} 个设备生成拓扑图",
                    NotificationType.INFORMATION
                )
            } catch (ex: Exception) {
                showNotification(
                    project,
                    "生成失败",
                    ex.message ?: "未知错误",
                    NotificationType.ERROR
                )
            }
        }
    }
}

/**
 * 显示通知
 */
private fun showNotification(
    project: Project,
    title: String,
    content: String,
    type: NotificationType
) {
    NotificationGroupManager.getInstance()
        .getNotificationGroup("IdeaBase Topology")
        .createNotification(title, content, type)
        .notify(project)
}
