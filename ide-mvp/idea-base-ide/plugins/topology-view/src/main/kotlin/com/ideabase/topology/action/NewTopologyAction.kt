package com.ideabase.topology.action

import com.intellij.ide.actions.CreateFileFromTemplateAction
import com.intellij.ide.actions.CreateFileFromTemplateDialog
import com.intellij.icons.AllIcons
import com.intellij.openapi.project.DumbAware
import com.intellij.openapi.project.Project
import com.intellij.psi.PsiDirectory

/**
 * 新建拓扑文件 Action
 */
class NewTopologyAction : CreateFileFromTemplateAction(
    "Topology File",
    "Create a new topology configuration file",
    AllIcons.Graph.Layout
), DumbAware {
    
    override fun buildDialog(
        project: Project,
        directory: PsiDirectory,
        builder: CreateFileFromTemplateDialog.Builder
    ) {
        builder
            .setTitle("New Topology File")
            .addKind("Topology", AllIcons.Graph.Layout, "Topology")
    }
    
    override fun getActionName(
        directory: PsiDirectory?,
        newName: String,
        templateName: String?
    ): String = "Create Topology File: $newName"
}
