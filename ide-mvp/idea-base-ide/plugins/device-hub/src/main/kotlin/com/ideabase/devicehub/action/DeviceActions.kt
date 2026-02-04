package com.ideabase.devicehub.action

import com.ideabase.devicehub.service.DeviceHubService
import com.ideabase.devicehub.settings.DeviceHubState
import com.ideabase.devicehub.settings.ZenohModeOption
import com.ideabase.devicehub.ui.ConnectDialog
import com.ideabase.grpc.sidecar.ZenohMode
import com.intellij.notification.NotificationGroupManager
import com.intellij.notification.NotificationType
import com.intellij.openapi.actionSystem.AnAction
import com.intellij.openapi.actionSystem.AnActionEvent
import com.intellij.openapi.ui.Messages
import com.intellij.openapi.wm.ToolWindowManager
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch

/**
 * 连接设备 Action
 */
class ConnectDeviceAction : AnAction() {
    
    private val scope = CoroutineScope(Dispatchers.Main)
    
    override fun actionPerformed(e: AnActionEvent) {
        val project = e.project ?: return
        
        ConnectDialog(project) { config ->
            scope.launch {
                val service = DeviceHubService.getInstance()
                val zenohMode = when (config.zenohMode) {
                    ZenohModeOption.PEER -> ZenohMode.ZENOH_MODE_PEER
                    ZenohModeOption.CLIENT -> ZenohMode.ZENOH_MODE_CLIENT
                    ZenohModeOption.ROUTER -> ZenohMode.ZENOH_MODE_ROUTER
                }
                
                val result = service.connect(config.host, config.port, zenohMode)
                
                if (result.isSuccess) {
                    showNotification(
                        project,
                        "已连接到 Sidecar",
                        "成功连接到 ${config.host}:${config.port}",
                        NotificationType.INFORMATION
                    )
                    
                    // 打开 Device Hub 工具窗口
                    ToolWindowManager.getInstance(project)
                        .getToolWindow("Device Hub")
                        ?.show()
                    
                    // 开始设备发现
                    service.startDiscovery()
                } else {
                    showNotification(
                        project,
                        "连接失败",
                        result.exceptionOrNull()?.message ?: "未知错误",
                        NotificationType.ERROR
                    )
                }
            }
        }.show()
    }
}

/**
 * 发现设备 Action
 */
class DiscoverDevicesAction : AnAction() {
    
    private val scope = CoroutineScope(Dispatchers.Main)
    
    override fun actionPerformed(e: AnActionEvent) {
        val project = e.project
        
        scope.launch {
            val service = DeviceHubService.getInstance()
            
            if (!service.isConnected.value) {
                // 使用保存的设置自动连接
                val state = DeviceHubState.getInstance()
                val zenohMode = when (state.zenohMode) {
                    ZenohModeOption.PEER -> ZenohMode.ZENOH_MODE_PEER
                    ZenohModeOption.CLIENT -> ZenohMode.ZENOH_MODE_CLIENT
                    ZenohModeOption.ROUTER -> ZenohMode.ZENOH_MODE_ROUTER
                }
                
                val result = service.connect(state.sidecarHost, state.sidecarPort, zenohMode)
                if (result.isFailure) {
                    project?.let {
                        showNotification(
                            it,
                            "连接失败",
                            "请先连接到 Sidecar",
                            NotificationType.WARNING
                        )
                    }
                    return@launch
                }
            }
            
            service.startDiscovery()
            
            project?.let {
                showNotification(
                    it,
                    "设备发现",
                    "正在扫描设备网络...",
                    NotificationType.INFORMATION
                )
            }
        }
    }
    
    override fun update(e: AnActionEvent) {
        e.presentation.isEnabled = true
    }
}

/**
 * 打开拓扑视图 Action
 */
class OpenTopologyAction : AnAction() {
    
    override fun actionPerformed(e: AnActionEvent) {
        val project = e.project ?: return
        
        // 尝试打开拓扑编辑器（如果已安装 topology-view 插件）
        val toolWindow = ToolWindowManager.getInstance(project)
            .getToolWindow("Topology View")
        
        if (toolWindow != null) {
            toolWindow.show()
        } else {
            Messages.showInfoMessage(
                project,
                "拓扑视图插件尚未安装或正在开发中。\n\n请安装 IdeaBase Topology View 插件。",
                "拓扑视图"
            )
        }
    }
}

/**
 * 快速连接 Action
 */
class QuickConnectAction : AnAction() {
    
    private val scope = CoroutineScope(Dispatchers.Main)
    
    override fun actionPerformed(e: AnActionEvent) {
        val project = e.project
        
        scope.launch {
            val service = DeviceHubService.getInstance()
            val state = DeviceHubState.getInstance()
            
            if (service.isConnected.value) {
                service.disconnect()
                project?.let {
                    showNotification(it, "已断开连接", "", NotificationType.INFORMATION)
                }
            } else {
                val zenohMode = when (state.zenohMode) {
                    ZenohModeOption.PEER -> ZenohMode.ZENOH_MODE_PEER
                    ZenohModeOption.CLIENT -> ZenohMode.ZENOH_MODE_CLIENT
                    ZenohModeOption.ROUTER -> ZenohMode.ZENOH_MODE_ROUTER
                }
                
                val result = service.connect(state.sidecarHost, state.sidecarPort, zenohMode)
                
                project?.let {
                    if (result.isSuccess) {
                        showNotification(
                            it,
                            "已连接",
                            "连接到 ${state.sidecarHost}:${state.sidecarPort}",
                            NotificationType.INFORMATION
                        )
                        
                        // 自动开始设备发现
                        if (state.autoDiscoveryEnabled) {
                            service.startDiscovery()
                        }
                    } else {
                        showNotification(
                            it,
                            "连接失败",
                            result.exceptionOrNull()?.message ?: "未知错误",
                            NotificationType.ERROR
                        )
                    }
                }
            }
        }
    }
    
    override fun update(e: AnActionEvent) {
        val service = DeviceHubService.getInstance()
        val isConnected = service.isConnected.value
        
        e.presentation.text = if (isConnected) "断开 Sidecar" else "连接 Sidecar"
        e.presentation.description = if (isConnected) {
            "断开与 Zenoh Sidecar 的连接"
        } else {
            "快速连接到 Zenoh Sidecar"
        }
    }
}

/**
 * 刷新设备列表 Action
 */
class RefreshDevicesAction : AnAction() {
    
    private val scope = CoroutineScope(Dispatchers.Main)
    
    override fun actionPerformed(e: AnActionEvent) {
        scope.launch {
            val service = DeviceHubService.getInstance()
            
            if (service.isConnected.value) {
                service.refreshDevices()
            }
        }
    }
    
    override fun update(e: AnActionEvent) {
        val service = DeviceHubService.getInstance()
        e.presentation.isEnabled = service.isConnected.value
    }
}

/**
 * 显示通知
 */
private fun showNotification(
    project: com.intellij.openapi.project.Project,
    title: String,
    content: String,
    type: NotificationType
) {
    NotificationGroupManager.getInstance()
        .getNotificationGroup("IdeaBase Device Hub")
        .createNotification(title, content, type)
        .notify(project)
}
