package com.ideabase.orchestration.file

import com.intellij.openapi.fileTypes.LanguageFileType
import com.intellij.lang.Language
import com.intellij.icons.AllIcons
import javax.swing.Icon

/**
 * 流程文件类型
 */
class FlowFileType private constructor() : LanguageFileType(Language.findLanguageByID("JSON") ?: Language.ANY) {
    
    override fun getName(): String = "IdeaBase Flow"
    
    override fun getDescription(): String = "IdeaBase 编排流程文件"
    
    override fun getDefaultExtension(): String = "flow"
    
    override fun getIcon(): Icon = AllIcons.FileTypes.Diagram
    
    companion object {
        @JvmField
        val INSTANCE = FlowFileType()
    }
}
