package com.ideabase.topology.file

import com.intellij.icons.AllIcons
import com.intellij.openapi.fileTypes.LanguageFileType
import com.intellij.json.JsonLanguage
import javax.swing.Icon

/**
 * 拓扑文件类型
 */
class TopologyFileType private constructor() : LanguageFileType(JsonLanguage.INSTANCE) {
    
    override fun getName(): String = "IdeaBase Topology"
    
    override fun getDescription(): String = "IdeaBase 设备拓扑配置文件"
    
    override fun getDefaultExtension(): String = "topology"
    
    override fun getIcon(): Icon = AllIcons.Graph.Layout
    
    companion object {
        @JvmField
        val INSTANCE = TopologyFileType()
    }
}
