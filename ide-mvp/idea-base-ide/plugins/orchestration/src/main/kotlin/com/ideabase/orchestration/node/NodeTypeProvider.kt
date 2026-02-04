package com.ideabase.orchestration.node

import com.ideabase.orchestration.engine.NodeHandler
import com.ideabase.orchestration.model.NodeType
import com.intellij.openapi.extensions.ExtensionPointName
import javax.swing.Icon
import javax.swing.JPanel

/**
 * 节点类型提供者扩展点
 * 
 * 允许第三方插件扩展支持的节点类型
 */
interface NodeTypeProvider {
    
    /**
     * 节点类型
     */
    val nodeType: NodeType
    
    /**
     * 显示名称
     */
    val displayName: String
    
    /**
     * 节点描述
     */
    val description: String
    
    /**
     * 节点图标
     */
    val icon: Icon?
    
    /**
     * 节点分类
     */
    val category: String
    
    /**
     * 节点颜色 (十六进制)
     */
    val color: String
    
    /**
     * 输入端口
     */
    val inputPorts: List<PortDefinition>
    
    /**
     * 输出端口
     */
    val outputPorts: List<PortDefinition>
    
    /**
     * 获取节点处理器
     */
    fun createHandler(): NodeHandler
    
    /**
     * 创建配置面板
     */
    fun createConfigPanel(): JPanel?
    
    companion object {
        val EP_NAME: ExtensionPointName<NodeTypeProvider> =
            ExtensionPointName.create("com.ideabase.orchestration.nodeType")
        
        fun findProvider(type: NodeType): NodeTypeProvider? =
            EP_NAME.extensionList.find { it.nodeType == type }
        
        fun getAllProviders(): List<NodeTypeProvider> =
            EP_NAME.extensionList
        
        fun getByCategory(): Map<String, List<NodeTypeProvider>> =
            EP_NAME.extensionList.groupBy { it.category }
    }
}

/**
 * 端口定义
 */
data class PortDefinition(
    val id: String,
    val name: String,
    val type: PortType = PortType.DEFAULT,
    val multiple: Boolean = false
)

/**
 * 端口类型
 */
enum class PortType {
    DEFAULT,
    TRUE_BRANCH,
    FALSE_BRANCH,
    LOOP_BODY,
    LOOP_END
}
