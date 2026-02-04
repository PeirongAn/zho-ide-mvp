package com.ideabase.topology.ui

import com.ideabase.topology.model.NodeType
import com.ideabase.topology.model.Topology
import com.ideabase.topology.model.TopologyNode
import com.ideabase.topology.service.ConnectionStatus
import com.ideabase.topology.service.TopologyService
import com.intellij.openapi.Disposable
import com.intellij.openapi.project.DumbAware
import com.intellij.openapi.project.Project
import com.intellij.openapi.util.Disposer
import com.intellij.openapi.wm.ToolWindow
import com.intellij.openapi.wm.ToolWindowFactory
import com.intellij.ui.JBColor
import com.intellij.ui.components.JBLabel
import com.intellij.ui.components.JBScrollPane
import com.intellij.ui.content.ContentFactory
import com.intellij.ui.table.JBTable
import com.intellij.util.ui.JBUI
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.collectLatest
import java.awt.BorderLayout
import java.awt.FlowLayout
import javax.swing.*
import javax.swing.table.DefaultTableModel

/**
 * 拓扑工具窗口工厂
 */
class TopologyToolWindowFactory : ToolWindowFactory, DumbAware {
    
    override fun createToolWindowContent(project: Project, toolWindow: ToolWindow) {
        val panel = TopologyOverviewPanel(project)
        val content = ContentFactory.getInstance().createContent(panel, "概览", false)
        toolWindow.contentManager.addContent(content)
        
        Disposer.register(toolWindow.disposable, panel)
    }
}

/**
 * 拓扑概览面板
 */
class TopologyOverviewPanel(private val project: Project) : JPanel(BorderLayout()), Disposable {
    
    private val scope = CoroutineScope(Dispatchers.Main + SupervisorJob())
    private val service = TopologyService.getInstance()
    
    // 工具栏
    private val generateButton = JButton("从设备生成")
    private val refreshButton = JButton("刷新")
    private val newButton = JButton("新建")
    
    // 拓扑列表
    private val topologyListModel = DefaultListModel<Topology>()
    private val topologyList = JList(topologyListModel)
    
    // 节点状态表格
    private val nodeTableModel = DefaultTableModel(
        arrayOf("节点", "类型", "状态", "延迟"),
        0
    )
    private val nodeTable = JBTable(nodeTableModel)
    
    // 统计
    private val totalNodesLabel = JBLabel("节点: 0")
    private val connectedLabel = JBLabel("已连接: 0")
    private val disconnectedLabel = JBLabel("已断开: 0")
    
    init {
        setupUI()
        setupListeners()
        observeData()
    }
    
    private fun setupUI() {
        border = JBUI.Borders.empty(8)
        
        // 工具栏
        val toolbar = JPanel(FlowLayout(FlowLayout.LEFT)).apply {
            add(newButton)
            add(generateButton)
            add(refreshButton)
        }
        add(toolbar, BorderLayout.NORTH)
        
        // 中间分割面板
        val splitPane = JSplitPane(JSplitPane.HORIZONTAL_SPLIT).apply {
            // 左侧：拓扑列表
            leftComponent = JPanel(BorderLayout()).apply {
                border = JBUI.Borders.customLine(JBColor.border(), 0, 0, 0, 1)
                add(JBLabel("拓扑列表").apply {
                    border = JBUI.Borders.empty(4)
                }, BorderLayout.NORTH)
                add(JBScrollPane(topologyList), BorderLayout.CENTER)
            }
            
            // 右侧：节点状态
            rightComponent = JPanel(BorderLayout()).apply {
                add(JBLabel("节点状态").apply {
                    border = JBUI.Borders.empty(4)
                }, BorderLayout.NORTH)
                add(JBScrollPane(nodeTable), BorderLayout.CENTER)
            }
            
            dividerLocation = 200
        }
        add(splitPane, BorderLayout.CENTER)
        
        // 底部统计
        val statusBar = JPanel(FlowLayout(FlowLayout.LEFT)).apply {
            add(totalNodesLabel)
            add(JSeparator(SwingConstants.VERTICAL))
            add(connectedLabel.apply { foreground = JBColor.GREEN })
            add(disconnectedLabel.apply { foreground = JBColor.GRAY })
        }
        add(statusBar, BorderLayout.SOUTH)
    }
    
    private fun setupListeners() {
        newButton.addActionListener {
            val name = JOptionPane.showInputDialog(this, "请输入拓扑名称:", "新建拓扑", JOptionPane.PLAIN_MESSAGE)
            if (!name.isNullOrBlank()) {
                service.createTopology(name)
            }
        }
        
        generateButton.addActionListener {
            scope.launch {
                generateButton.isEnabled = false
                try {
                    service.generateFromDevices()
                } finally {
                    generateButton.isEnabled = true
                }
            }
        }
        
        refreshButton.addActionListener {
            updateNodeTable()
        }
        
        topologyList.addListSelectionListener { e ->
            if (!e.valueIsAdjusting) {
                val selected = topologyList.selectedValue
                service.setActiveTopology(selected)
                updateNodeTable()
            }
        }
    }
    
    private fun observeData() {
        // 监听拓扑列表
        scope.launch {
            service.topologies.collectLatest { topologies ->
                SwingUtilities.invokeLater {
                    topologyListModel.clear()
                    topologies.forEach { topologyListModel.addElement(it) }
                }
            }
        }
        
        // 监听活动拓扑
        scope.launch {
            service.activeTopology.collectLatest { topology ->
                SwingUtilities.invokeLater {
                    updateNodeTable()
                }
            }
        }
        
        // 监听节点状态
        scope.launch {
            service.nodeStates.collectLatest { states ->
                SwingUtilities.invokeLater {
                    updateNodeTable()
                    updateStatistics()
                }
            }
        }
    }
    
    private fun updateNodeTable() {
        nodeTableModel.rowCount = 0
        
        val topology = service.activeTopology.value ?: return
        val states = service.nodeStates.value
        
        topology.nodes.forEach { node ->
            val state = states[node.id]
            val statusText = when (state?.status) {
                ConnectionStatus.CONNECTED -> "已连接"
                ConnectionStatus.DISCONNECTED -> "已断开"
                ConnectionStatus.CONNECTING -> "连接中"
                ConnectionStatus.ERROR -> "错误"
                else -> "-"
            }
            val latency = state?.latencyMs?.let { "${it}ms" } ?: "-"
            
            nodeTableModel.addRow(arrayOf(
                node.name,
                getNodeTypeName(node.type),
                statusText,
                latency
            ))
        }
    }
    
    private fun updateStatistics() {
        val topology = service.activeTopology.value
        val states = service.nodeStates.value
        
        val totalNodes = topology?.nodes?.size ?: 0
        val connected = states.values.count { it.status == ConnectionStatus.CONNECTED }
        val disconnected = states.values.count { it.status == ConnectionStatus.DISCONNECTED }
        
        totalNodesLabel.text = "节点: $totalNodes"
        connectedLabel.text = "已连接: $connected"
        disconnectedLabel.text = "已断开: $disconnected"
    }
    
    private fun getNodeTypeName(type: NodeType): String = when (type) {
        NodeType.IDE_CENTER -> "IDE 中心"
        NodeType.DEVICE -> "设备"
        NodeType.VIRTUAL_DEVICE -> "虚拟设备"
        NodeType.ROUTER -> "路由器"
        NodeType.BRIDGE -> "桥接器"
        NodeType.GROUP -> "设备组"
    }
    
    override fun dispose() {
        scope.cancel()
    }
}
