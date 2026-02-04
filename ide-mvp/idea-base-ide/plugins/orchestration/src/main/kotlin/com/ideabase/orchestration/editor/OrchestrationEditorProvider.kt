package com.ideabase.orchestration.editor

import com.ideabase.orchestration.model.Flow as OrchestrationFlow
import com.ideabase.orchestration.service.OrchestrationService
import com.intellij.openapi.fileEditor.*
import com.intellij.openapi.project.DumbAware
import com.intellij.openapi.project.Project
import com.intellij.openapi.util.UserDataHolderBase
import com.intellij.openapi.vfs.VirtualFile
import kotlinx.serialization.json.Json
import java.beans.PropertyChangeListener
import javax.swing.JComponent

/**
 * 编排编辑器提供者
 */
class OrchestrationEditorProvider : FileEditorProvider, DumbAware {
    
    override fun getEditorTypeId(): String = "orchestration-flow-editor"
    
    override fun getPolicy(): FileEditorPolicy = FileEditorPolicy.HIDE_DEFAULT_EDITOR
    
    override fun accept(project: Project, file: VirtualFile): Boolean {
        return file.extension == "flow"
    }
    
    override fun createEditor(project: Project, file: VirtualFile): FileEditor {
        return OrchestrationFlowEditor(project, file)
    }
}

/**
 * 流程编辑器
 */
class OrchestrationFlowEditor(
    private val project: Project,
    private val file: VirtualFile
) : UserDataHolderBase(), FileEditor {
    
    private val orchestrationService = OrchestrationService.getInstance()
    private var flow: OrchestrationFlow? = null
    
    private val editorPanel = FlowEditorPanel(project) { updatedFlow ->
        flow = updatedFlow
    }
    
    private val json = Json {
        prettyPrint = true
        ignoreUnknownKeys = true
        encodeDefaults = true
    }
    
    init {
        loadFlow()
    }
    
    private fun loadFlow() {
        try {
            val content = String(file.contentsToByteArray())
            flow = json.decodeFromString<OrchestrationFlow>(content)
            flow?.let { editorPanel.setFlow(it) }
        } catch (e: Exception) {
            // 新建空流程
            flow = OrchestrationFlow(name = file.nameWithoutExtension)
            flow?.let { editorPanel.setFlow(it) }
        }
    }
    
    override fun getComponent(): JComponent = editorPanel
    
    override fun getPreferredFocusedComponent(): JComponent = editorPanel
    
    override fun getName(): String = "Flow Editor"
    
    override fun getFile(): VirtualFile = file
    
    override fun setState(state: FileEditorState) {}
    
    override fun isModified(): Boolean = false
    
    override fun isValid(): Boolean = file.isValid
    
    override fun addPropertyChangeListener(listener: PropertyChangeListener) {}
    
    override fun removePropertyChangeListener(listener: PropertyChangeListener) {}
    
    override fun dispose() {}
}
