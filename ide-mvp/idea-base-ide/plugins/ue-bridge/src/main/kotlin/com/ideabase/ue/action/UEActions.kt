package com.ideabase.ue.action

import com.ideabase.ue.service.UEBridgeService
import com.ideabase.ue.service.UEInstanceStatus
import com.intellij.openapi.actionSystem.AnAction
import com.intellij.openapi.actionSystem.AnActionEvent
import com.intellij.openapi.ui.Messages
import com.intellij.openapi.wm.ToolWindowManager
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import javax.swing.JFileChooser

/**
 * 启动 UE Editor
 */
class LaunchUEEditorAction : AnAction() {
    
    private val scope = CoroutineScope(Dispatchers.Main)
    
    override fun actionPerformed(e: AnActionEvent) {
        val project = e.project ?: return
        val service = UEBridgeService.getInstance()
        
        // 选择项目文件
        val chooser = JFileChooser()
        chooser.fileFilter = object : javax.swing.filechooser.FileFilter() {
            override fun accept(f: java.io.File): Boolean {
                return f.isDirectory || f.extension == "uproject"
            }
            override fun getDescription(): String = "Unreal Project (*.uproject)"
        }
        
        if (chooser.showOpenDialog(null) == JFileChooser.APPROVE_OPTION) {
            scope.launch {
                val result = service.launchEditor(chooser.selectedFile.absolutePath)
                if (result.isFailure) {
                    Messages.showErrorDialog(
                        project,
                        "启动 UE Editor 失败: ${result.exceptionOrNull()?.message}",
                        "UE Bridge 错误"
                    )
                }
            }
        }
    }
    
    override fun update(e: AnActionEvent) {
        val status = UEBridgeService.getInstance().editorStatus.value
        e.presentation.isEnabled = status.status == UEInstanceStatus.NOT_RUNNING
    }
}

/**
 * 启动 Game (PIE)
 */
class LaunchGameAction : AnAction() {
    
    private val scope = CoroutineScope(Dispatchers.Main)
    
    override fun actionPerformed(e: AnActionEvent) {
        val project = e.project ?: return
        val service = UEBridgeService.getInstance()
        
        // 使用当前 Editor 的项目
        val editorStatus = service.editorStatus.value
        val projectPath = editorStatus.projectPath
        
        if (projectPath == null) {
            Messages.showWarningDialog(
                project,
                "请先启动 UE Editor",
                "UE Bridge"
            )
            return
        }
        
        scope.launch {
            val result = service.launchGame(projectPath, standalone = false)
            if (result.isFailure) {
                Messages.showErrorDialog(
                    project,
                    "启动 Game 失败: ${result.exceptionOrNull()?.message}",
                    "UE Bridge 错误"
                )
            }
        }
    }
    
    override fun update(e: AnActionEvent) {
        val editorStatus = UEBridgeService.getInstance().editorStatus.value
        val gameStatus = UEBridgeService.getInstance().gameStatus.value
        
        e.presentation.isEnabled = 
            editorStatus.status == UEInstanceStatus.RUNNING && 
            gameStatus.status == UEInstanceStatus.NOT_RUNNING
    }
}

/**
 * 停止 Game
 */
class StopGameAction : AnAction() {
    
    private val scope = CoroutineScope(Dispatchers.Main)
    
    override fun actionPerformed(e: AnActionEvent) {
        scope.launch {
            UEBridgeService.getInstance().stopGame()
        }
    }
    
    override fun update(e: AnActionEvent) {
        val status = UEBridgeService.getInstance().gameStatus.value
        e.presentation.isEnabled = status.status == UEInstanceStatus.RUNNING
    }
}

/**
 * 构建项目
 */
class BuildProjectAction : AnAction() {
    
    override fun actionPerformed(e: AnActionEvent) {
        val project = e.project ?: return
        
        // 打开 UE 工具窗口
        ToolWindowManager.getInstance(project).getToolWindow("Unreal Engine")?.show()
        
        Messages.showInfoMessage(
            project,
            "请在 Unreal Engine 面板中选择项目并点击构建",
            "UE Bridge"
        )
    }
}

/**
 * 打包项目
 */
class PackageProjectAction : AnAction() {
    
    override fun actionPerformed(e: AnActionEvent) {
        val project = e.project ?: return
        
        // 打开 UE 工具窗口
        ToolWindowManager.getInstance(project).getToolWindow("Unreal Engine")?.show()
        
        Messages.showInfoMessage(
            project,
            "请在 Unreal Engine 面板中选择项目并点击打包",
            "UE Bridge"
        )
    }
}

/**
 * 打开 Remote Control 设置
 */
class OpenRemoteControlAction : AnAction() {
    
    override fun actionPerformed(e: AnActionEvent) {
        val project = e.project ?: return
        
        // 打开 UE 工具窗口
        ToolWindowManager.getInstance(project).getToolWindow("Unreal Engine")?.show()
    }
}
