package com.ideabase.topology.editor

import com.ideabase.topology.model.*
import com.ideabase.topology.service.TopologyService
import com.ideabase.topology.ui.NodePropertiesPanel
import com.ideabase.topology.ui.NodeState
import com.ideabase.topology.ui.TopologyCanvas
import com.intellij.openapi.application.ApplicationManager
import com.intellij.openapi.command.WriteCommandAction
import com.intellij.openapi.fileEditor.FileEditor
import com.intellij.openapi.fileEditor.FileEditorPolicy
import com.intellij.openapi.fileEditor.FileEditorProvider
import com.intellij.openapi.fileEditor.FileEditorState
import com.intellij.openapi.project.DumbAware
import com.intellij.openapi.project.Project
import com.intellij.openapi.util.UserDataHolderBase
import com.intellij.openapi.vfs.VirtualFile
import com.intellij.ui.JBColor
import com.intellij.ui.components.JBScrollPane
import com.intellij.util.ui.JBUI
import kotlinx.serialization.json.Json
import java.awt.BorderLayout
import java.awt.Dimension
import java.awt.FlowLayout
import java.beans.PropertyChangeListener
import java.beans.PropertyChangeSupport
import java.util.*
import javax.swing.*

/**
 * 拓扑编辑器提供者
 */
class TopologyEditorProvider : FileEditorProvider, DumbAware {
    
    override fun accept(project: Project, file: VirtualFile): Boolean {
        return file.extension == "topology"
    }
    
    override fun createEditor(project: Project, file: VirtualFile): FileEditor {
        return TopologyEditor(project, file)
    }
    
    override fun getEditorTypeId(): String = "ideabase-topology-editor"
    
    override fun getPolicy(): FileEditorPolicy = FileEditorPolicy.PLACE_BEFORE_DEFAULT_EDITOR
}

/**
 * 拓扑编辑器
 */
class TopologyEditor(
    private val project: Project,
    private val file: VirtualFile
) : UserDataHolderBase(), FileEditor {
    
    private val propertyChangeSupport = PropertyChangeSupport(this)
    private var modified = false
    
    private val json = Json { 
        prettyPrint = true
        ignoreUnknownKeys = true
    }
    
    private val topology: Topology = loadTopology()
    private val canvas = TopologyCanvas()
    private val propertiesPanel = NodePropertiesPanel()
    private val toolbarPanel = createToolbar()
    
    private val mainPanel = JPanel(BorderLayout()).apply {
        // 顶部工具栏
        add(toolbarPanel, BorderLayout.NORTH)
        
        // 中间画布
        add(canvas, BorderLayout.CENTER)
        
        // 右侧属性面板
        add(JBScrollPane(propertiesPanel).apply {
            preferredSize = Dimension(280, 0)
        }, BorderLayout.EAST)
    }
    
    init {
        canvas.setTopology(topology)
        
        // 监听选择变化
        canvas.addSelectionListener { node ->
            propertiesPanel.setNode(node)
        }
        
        // 监听拓扑变化
        canvas.addTopologyChangeListener { 
            setModified(true)
        }
        
        // 监听属性面板变化
        propertiesPanel.addChangeListener { updatedNode ->
            // 更新拓扑中的节点
            val index = topology.nodes.indexOfFirst { it.id == updatedNode.id }
            if (index >= 0) {
                topology.nodes[index] = updatedNode
                canvas.repaint()
                setModified(true)
            }
        }
        
        // 更新节点状态
        updateNodeStates()
    }
    
    private fun createToolbar(): JPanel {
        return JPanel(FlowLayout(FlowLayout.LEFT)).apply {
            border = JBUI.Borders.empty(4)
            background = JBColor.background()
            
            add(JButton("适应内容").apply {
                addActionListener { canvas.fitContent() }
            })
            
            add(JButton("重置视图").apply {
                addActionListener { canvas.resetView() }
            })
            
            add(JSeparator(JSeparator.VERTICAL).apply {
                preferredSize = Dimension(2, 20)
            })
            
            add(JButton("添加节点").apply {
                addActionListener { addNewNode() }
            })
            
            add(JButton("删除节点").apply {
                addActionListener { canvas.deleteSelectedNode() }
            })
            
            add(JSeparator(JSeparator.VERTICAL).apply {
                preferredSize = Dimension(2, 20)
            })
            
            add(JButton("保存").apply {
                addActionListener { saveTopology() }
            })
            
            add(JButton("刷新状态").apply {
                addActionListener { updateNodeStates() }
            })
        }
    }
    
    private fun loadTopology(): Topology {
        return try {
            val content = String(file.contentsToByteArray(), Charsets.UTF_8)
            if (content.isNotBlank()) {
                val config = json.decodeFromString<TopologyConfig>(content)
                config.topology
            } else {
                createDefaultTopology()
            }
        } catch (e: Exception) {
            createDefaultTopology()
        }
    }
    
    private fun createDefaultTopology(): Topology {
        return Topology(
            id = UUID.randomUUID().toString(),
            name = file.nameWithoutExtension
        ).apply {
            // 添加默认的 IDE 中心节点
            addNode(TopologyNode.create(
                id = "ide-center",
                name = "IDE 控制中心",
                type = NodeType.IDE_CENTER,
                position = java.awt.geom.Point2D.Double(300.0, 200.0)
            ))
        }
    }
    
    private fun saveTopology() {
        val config = TopologyConfig(topology = topology)
        val content = json.encodeToString(TopologyConfig.serializer(), config)
        
        WriteCommandAction.runWriteCommandAction(project) {
            file.setBinaryContent(content.toByteArray(Charsets.UTF_8))
        }
        
        setModified(false)
    }
    
    private fun addNewNode() {
        val nodeId = "node_${System.currentTimeMillis()}"
        val newNode = TopologyNode.create(
            id = nodeId,
            name = "新设备",
            type = NodeType.DEVICE,
            position = java.awt.geom.Point2D.Double(100.0, 100.0)
        )
        topology.addNode(newNode)
        canvas.repaint()
        setModified(true)
    }
    
    private fun updateNodeStates() {
        ApplicationManager.getApplication().executeOnPooledThread {
            try {
                val service = ApplicationManager.getApplication().getService(TopologyService::class.java)
                val states = mutableMapOf<String, NodeState>()
                
                for (node in topology.nodes) {
                    if (node.isDevice && node.deviceId != null) {
                        val isOnline = service.isDeviceOnline(node.deviceId!!)
                        states[node.id] = if (isOnline) NodeState.ONLINE else NodeState.OFFLINE
                    } else if (node.type == NodeType.IDE_CENTER) {
                        states[node.id] = NodeState.ONLINE
                    }
                }
                
                SwingUtilities.invokeLater {
                    canvas.updateNodeStates(states)
                }
            } catch (e: Exception) {
                // 忽略更新失败
            }
        }
    }
    
    private fun setModified(value: Boolean) {
        if (modified != value) {
            val oldValue = modified
            modified = value
            propertyChangeSupport.firePropertyChange(FileEditor.PROP_MODIFIED, oldValue, value)
        }
    }
    
    override fun getComponent(): JComponent = mainPanel
    
    override fun getPreferredFocusedComponent(): JComponent = canvas
    
    override fun getName(): String = "Topology"
    
    override fun setState(state: FileEditorState) {}
    
    override fun isModified(): Boolean = modified
    
    override fun isValid(): Boolean = file.isValid
    
    override fun addPropertyChangeListener(listener: PropertyChangeListener) {
        propertyChangeSupport.addPropertyChangeListener(listener)
    }
    
    override fun removePropertyChangeListener(listener: PropertyChangeListener) {
        propertyChangeSupport.removePropertyChangeListener(listener)
    }
    
    override fun getFile(): VirtualFile = file
    
    override fun dispose() {}
}
