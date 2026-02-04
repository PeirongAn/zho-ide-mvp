package com.ideabase.orchestration.action

import com.ideabase.orchestration.model.Flow as OrchestrationFlow
import com.ideabase.orchestration.service.FlowExecutionService
import com.ideabase.orchestration.service.OrchestrationService
import com.intellij.notification.NotificationGroupManager
import com.intellij.notification.NotificationType
import com.intellij.openapi.actionSystem.AnAction
import com.intellij.openapi.actionSystem.AnActionEvent
import com.intellij.openapi.fileChooser.FileChooserDescriptorFactory
import com.intellij.openapi.fileChooser.FileChooserFactory
import com.intellij.openapi.fileEditor.FileEditorManager
import com.intellij.openapi.project.Project
import com.intellij.openapi.ui.InputValidator
import com.intellij.openapi.ui.Messages
import com.intellij.openapi.vfs.LocalFileSystem
import com.intellij.openapi.vfs.VirtualFile
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import java.io.File

/**
 * 新建流程 Action
 */
class NewFlowAction : AnAction() {
    
    private val json = Json {
        prettyPrint = true
        encodeDefaults = true
    }
    
    override fun actionPerformed(e: AnActionEvent) {
        val project = e.project ?: return
        
        val flowName = Messages.showInputDialog(
            project,
            "请输入流程名称：",
            "新建流程",
            null,
            "新流程",
            object : InputValidator {
                override fun checkInput(inputString: String): Boolean = inputString.isNotBlank()
                override fun canClose(inputString: String): Boolean = inputString.isNotBlank()
            }
        ) ?: return
        
        // 选择保存位置
        val descriptor = FileChooserDescriptorFactory.createSingleFolderDescriptor()
        descriptor.title = "选择保存位置"
        
        val chooser = FileChooserFactory.getInstance().createPathChooser(descriptor, project, null)
        chooser.choose(project.baseDir) { files ->
            if (files.isNotEmpty()) {
                val dir = files[0]
                createFlowFile(project, dir, flowName)
            }
        }
    }
    
    private fun createFlowFile(project: Project, dir: VirtualFile, name: String) {
        val flow = OrchestrationFlow(name = name)
        val content = json.encodeToString(flow)
        
        val fileName = "${name.replace(" ", "_")}.flow"
        val file = File(dir.path, fileName)
        file.writeText(content)
        
        // 刷新并打开文件
        LocalFileSystem.getInstance().refreshAndFindFileByPath(file.absolutePath)?.let { vf ->
            FileEditorManager.getInstance(project).openFile(vf, true)
        }
        
        showNotification(project, "流程已创建", "已创建流程: $name", NotificationType.INFORMATION)
    }
}

/**
 * 打开流程 Action
 */
class OpenFlowAction : AnAction() {
    
    override fun actionPerformed(e: AnActionEvent) {
        val project = e.project ?: return
        
        val descriptor = FileChooserDescriptorFactory.createSingleFileDescriptor("flow")
        descriptor.title = "打开流程"
        
        val chooser = FileChooserFactory.getInstance().createFileChooser(descriptor, project, null)
        val files = chooser.choose(project)
        
        if (files.isNotEmpty()) {
            FileEditorManager.getInstance(project).openFile(files[0], true)
        }
    }
}

/**
 * 运行流程 Action
 */
class RunFlowAction : AnAction() {
    
    private val scope = CoroutineScope(Dispatchers.Main)
    
    override fun actionPerformed(e: AnActionEvent) {
        val project = e.project ?: return
        
        // 获取当前打开的流程
        val editor = FileEditorManager.getInstance(project).selectedEditor ?: return
        val file = editor.file ?: return
        
        if (file.extension != "flow") {
            showNotification(project, "无法运行", "请先打开一个 .flow 文件", NotificationType.WARNING)
            return
        }
        
        scope.launch {
            try {
                val flow = OrchestrationService.getInstance().loadFlow(File(file.path))
                if (flow != null) {
                    FlowExecutionService.getInstance(project).execute(flow)
                    showNotification(project, "流程已启动", "正在执行: ${flow.name}", NotificationType.INFORMATION)
                } else {
                    showNotification(project, "加载失败", "无法加载流程文件", NotificationType.ERROR)
                }
            } catch (ex: Exception) {
                showNotification(project, "执行失败", ex.message ?: "未知错误", NotificationType.ERROR)
            }
        }
    }
    
    override fun update(e: AnActionEvent) {
        val project = e.project ?: run {
            e.presentation.isEnabled = false
            return
        }
        
        val file = FileEditorManager.getInstance(project).selectedEditor?.file
        e.presentation.isEnabled = file?.extension == "flow"
    }
}

/**
 * 停止流程 Action
 */
class StopFlowAction : AnAction() {
    
    override fun actionPerformed(e: AnActionEvent) {
        val project = e.project ?: return
        
        FlowExecutionService.getInstance(project).stopCurrent()
        showNotification(project, "流程已停止", "", NotificationType.INFORMATION)
    }
    
    override fun update(e: AnActionEvent) {
        val project = e.project
        if (project == null) {
            e.presentation.isEnabled = false
            return
        }
        
        val executionService = FlowExecutionService.getInstance(project)
        e.presentation.isEnabled = executionService.currentExecution.value?.let {
            it.status == com.ideabase.orchestration.engine.ExecutionStatus.RUNNING
        } ?: false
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
        .getNotificationGroup("IdeaBase Orchestration")
        .createNotification(title, content, type)
        .notify(project)
}
