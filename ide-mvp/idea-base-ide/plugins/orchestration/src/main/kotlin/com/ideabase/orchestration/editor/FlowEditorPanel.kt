package com.ideabase.orchestration.editor

import com.ideabase.orchestration.model.Connection
import com.ideabase.orchestration.model.FlowNode
import com.ideabase.orchestration.model.NodeConfig
import com.ideabase.orchestration.model.NodePosition
import com.ideabase.orchestration.model.NodeType
import com.ideabase.orchestration.model.Flow as OrchestrationFlow
import com.ideabase.orchestration.service.FlowExecutionService
import com.ideabase.orchestration.service.OrchestrationService
import com.intellij.openapi.project.Project
import com.intellij.ui.JBColor
import com.intellij.ui.components.JBLabel
import com.intellij.ui.components.JBScrollPane
import com.intellij.util.ui.JBUI
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import java.awt.*
import java.awt.event.*
import java.awt.geom.Path2D
import java.util.UUID
import javax.swing.*

/**
 * 流程编辑器面板
 */
class FlowEditorPanel(
    private val project: Project,
    private val onFlowChanged: (OrchestrationFlow) -> Unit
) : JPanel(BorderLayout()) {
    
    private var flow: OrchestrationFlow = OrchestrationFlow(name = "New Flow")
    private val canvas = FlowCanvas()
    private val nodeList = NodePalettePanel()
    private val propertiesPanel = NodePropertiesPanel()
    
    // 工具栏按钮
    private val runButton = JButton("运行")
    private val stopButton = JButton("停止").apply { isEnabled = false }
    private val validateButton = JButton("验证")
    private val saveButton = JButton("保存")
    
    init {
        setupUI()
        setupListeners()
    }
    
    private fun setupUI() {
        // 工具栏
        val toolbar = JPanel(FlowLayout(FlowLayout.LEFT)).apply {
            add(runButton)
            add(stopButton)
            add(JSeparator(SwingConstants.VERTICAL).apply {
                preferredSize = Dimension(1, 24)
            })
            add(validateButton)
            add(saveButton)
        }
        add(toolbar, BorderLayout.NORTH)
        
        // 左侧节点面板
        val leftPanel = JPanel(BorderLayout()).apply {
            preferredSize = Dimension(200, 0)
            border = JBUI.Borders.customLine(JBColor.border(), 0, 0, 0, 1)
            add(JBLabel("节点").apply {
                border = JBUI.Borders.empty(8)
                font = font.deriveFont(Font.BOLD)
            }, BorderLayout.NORTH)
            add(JBScrollPane(nodeList), BorderLayout.CENTER)
        }
        
        // 右侧属性面板
        val rightPanel = JPanel(BorderLayout()).apply {
            preferredSize = Dimension(250, 0)
            border = JBUI.Borders.customLine(JBColor.border(), 0, 1, 0, 0)
            add(JBLabel("属性").apply {
                border = JBUI.Borders.empty(8)
                font = font.deriveFont(Font.BOLD)
            }, BorderLayout.NORTH)
            add(JBScrollPane(propertiesPanel), BorderLayout.CENTER)
        }
        
        // 中间画布
        val centerPanel = JBScrollPane(canvas)
        
        // 主分割面板
        val mainSplit = JSplitPane(JSplitPane.HORIZONTAL_SPLIT).apply {
            leftComponent = leftPanel
            rightComponent = JSplitPane(JSplitPane.HORIZONTAL_SPLIT).apply {
                leftComponent = centerPanel
                rightComponent = rightPanel
                dividerLocation = 600
            }
            dividerLocation = 200
        }
        
        add(mainSplit, BorderLayout.CENTER)
    }
    
    private fun setupListeners() {
        runButton.addActionListener {
            runFlow()
        }
        
        stopButton.addActionListener {
            FlowExecutionService.getInstance(project).stopCurrent()
        }
        
        validateButton.addActionListener {
            validateFlow()
        }
        
        saveButton.addActionListener {
            onFlowChanged(flow)
        }
        
        canvas.onNodeSelected = { node ->
            propertiesPanel.showNode(node)
        }
        
        canvas.onNodeAdded = { nodeType, position ->
            addNode(nodeType, position)
        }
        
        nodeList.onNodeDragStart = { nodeType ->
            canvas.setDragNodeType(nodeType)
        }
    }
    
    fun setFlow(flow: OrchestrationFlow) {
        this.flow = flow
        canvas.setFlow(flow)
    }
    
    private fun addNode(type: NodeType, position: NodePosition) {
        val node = FlowNode(
            id = UUID.randomUUID().toString(),
            type = type,
            name = getDefaultNodeName(type),
            position = position
        )
        
        flow.addNode(node)
        canvas.refresh()
        onFlowChanged(flow)
    }
    
    private fun getDefaultNodeName(type: NodeType): String = when (type) {
        NodeType.TRIGGER -> "触发器"
        NodeType.ACTION -> "动作"
        NodeType.CONDITION -> "条件"
        NodeType.PARALLEL -> "并行"
        NodeType.SEQUENCE -> "顺序"
        NodeType.LOOP -> "循环"
        NodeType.DELAY -> "延时"
        NodeType.VARIABLE -> "变量"
        NodeType.SCRIPT -> "脚本"
        NodeType.SUBFLOW -> "子流程"
    }
    
    private fun runFlow() {
        CoroutineScope(Dispatchers.Main).launch {
            runButton.isEnabled = false
            stopButton.isEnabled = true
            
            try {
                FlowExecutionService.getInstance(project).execute(flow)
            } finally {
                runButton.isEnabled = true
                stopButton.isEnabled = false
            }
        }
    }
    
    private fun validateFlow() {
        val errors = OrchestrationService.getInstance().validateFlow(flow)
        
        if (errors.isEmpty()) {
            JOptionPane.showMessageDialog(
                this,
                "流程验证通过",
                "验证结果",
                JOptionPane.INFORMATION_MESSAGE
            )
        } else {
            JOptionPane.showMessageDialog(
                this,
                errors.joinToString("\n"),
                "验证错误",
                JOptionPane.WARNING_MESSAGE
            )
        }
    }
}

/**
 * 流程画布
 */
class FlowCanvas : JPanel() {
    
    private var flow: OrchestrationFlow = OrchestrationFlow(name = "")
    private var selectedNode: FlowNode? = null
    private var dragNodeType: NodeType? = null
    private var dragPosition: Point? = null
    
    private val nodeWidth = 150
    private val nodeHeight = 60
    
    var onNodeSelected: ((FlowNode?) -> Unit)? = null
    var onNodeAdded: ((NodeType, NodePosition) -> Unit)? = null
    
    init {
        preferredSize = Dimension(2000, 2000)
        background = JBColor.background()
        
        setupMouseListeners()
    }
    
    private fun setupMouseListeners() {
        addMouseListener(object : MouseAdapter() {
            override fun mouseClicked(e: MouseEvent) {
                val clickedNode = findNodeAt(e.point)
                selectedNode = clickedNode
                onNodeSelected?.invoke(clickedNode)
                repaint()
            }
            
            override fun mouseReleased(e: MouseEvent) {
                dragNodeType?.let { type ->
                    val position = NodePosition(e.x.toDouble(), e.y.toDouble())
                    onNodeAdded?.invoke(type, position)
                }
                dragNodeType = null
                dragPosition = null
                repaint()
            }
        })
        
        addMouseMotionListener(object : MouseMotionAdapter() {
            override fun mouseDragged(e: MouseEvent) {
                if (dragNodeType != null) {
                    dragPosition = e.point
                    repaint()
                }
            }
        })
    }
    
    fun setFlow(flow: OrchestrationFlow) {
        this.flow = flow
        repaint()
    }
    
    fun refresh() {
        repaint()
    }
    
    fun setDragNodeType(type: NodeType) {
        dragNodeType = type
    }
    
    private fun findNodeAt(point: Point): FlowNode? {
        return flow.nodes.find { node ->
            val x = node.position.x.toInt()
            val y = node.position.y.toInt()
            point.x in x..(x + nodeWidth) && point.y in y..(y + nodeHeight)
        }
    }
    
    override fun paintComponent(g: Graphics) {
        super.paintComponent(g)
        
        val g2d = g as Graphics2D
        g2d.setRenderingHint(RenderingHints.KEY_ANTIALIASING, RenderingHints.VALUE_ANTIALIAS_ON)
        
        // 绘制网格
        drawGrid(g2d)
        
        // 绘制连接线
        drawConnections(g2d)
        
        // 绘制节点
        drawNodes(g2d)
        
        // 绘制拖拽预览
        drawDragPreview(g2d)
    }
    
    private fun drawGrid(g2d: Graphics2D) {
        g2d.color = JBColor.border()
        val gridSize = 20
        
        for (x in 0 until width step gridSize) {
            g2d.drawLine(x, 0, x, height)
        }
        for (y in 0 until height step gridSize) {
            g2d.drawLine(0, y, width, y)
        }
    }
    
    private fun drawConnections(g2d: Graphics2D) {
        g2d.color = JBColor.GRAY
        g2d.stroke = BasicStroke(2f)
        
        flow.connections.forEach { connection ->
            val fromNode = flow.nodes.find { it.id == connection.fromNodeId }
            val toNode = flow.nodes.find { it.id == connection.toNodeId }
            
            if (fromNode != null && toNode != null) {
                val fromX = fromNode.position.x.toInt() + nodeWidth
                val fromY = fromNode.position.y.toInt() + nodeHeight / 2
                val toX = toNode.position.x.toInt()
                val toY = toNode.position.y.toInt() + nodeHeight / 2
                
                // 绘制贝塞尔曲线
                val path = Path2D.Double()
                path.moveTo(fromX.toDouble(), fromY.toDouble())
                val ctrlX = (fromX + toX) / 2.0
                path.curveTo(ctrlX, fromY.toDouble(), ctrlX, toY.toDouble(), toX.toDouble(), toY.toDouble())
                g2d.draw(path)
                
                // 绘制箭头
                drawArrow(g2d, toX - 10, toY, toX, toY)
            }
        }
    }
    
    private fun drawArrow(g2d: Graphics2D, x1: Int, y1: Int, x2: Int, y2: Int) {
        val arrowSize = 8
        g2d.fillPolygon(
            intArrayOf(x2, x2 - arrowSize, x2 - arrowSize),
            intArrayOf(y2, y2 - arrowSize / 2, y2 + arrowSize / 2),
            3
        )
    }
    
    private fun drawNodes(g2d: Graphics2D) {
        flow.nodes.forEach { node ->
            val x = node.position.x.toInt()
            val y = node.position.y.toInt()
            
            // 节点背景
            g2d.color = getNodeColor(node.type)
            g2d.fillRoundRect(x, y, nodeWidth, nodeHeight, 10, 10)
            
            // 选中边框
            if (node == selectedNode) {
                g2d.color = JBColor.BLUE
                g2d.stroke = BasicStroke(3f)
            } else {
                g2d.color = JBColor.border()
                g2d.stroke = BasicStroke(1f)
            }
            g2d.drawRoundRect(x, y, nodeWidth, nodeHeight, 10, 10)
            
            // 节点名称
            g2d.color = JBColor.foreground()
            g2d.font = g2d.font.deriveFont(12f)
            val fm = g2d.fontMetrics
            val textX = x + (nodeWidth - fm.stringWidth(node.name)) / 2
            val textY = y + (nodeHeight + fm.ascent) / 2
            g2d.drawString(node.name, textX, textY)
            
            // 节点类型标签
            g2d.font = g2d.font.deriveFont(10f)
            g2d.color = JBColor.GRAY
            val typeLabel = node.type.name
            g2d.drawString(typeLabel, x + 5, y + 12)
        }
    }
    
    private fun drawDragPreview(g2d: Graphics2D) {
        dragPosition?.let { pos ->
            dragNodeType?.let { type ->
                g2d.color = getNodeColor(type).brighter()
                g2d.composite = AlphaComposite.getInstance(AlphaComposite.SRC_OVER, 0.5f)
                g2d.fillRoundRect(pos.x - nodeWidth / 2, pos.y - nodeHeight / 2, nodeWidth, nodeHeight, 10, 10)
            }
        }
    }
    
    private fun getNodeColor(type: NodeType): Color = when (type) {
        NodeType.TRIGGER -> Color(76, 175, 80)      // 绿色
        NodeType.ACTION -> Color(33, 150, 243)      // 蓝色
        NodeType.CONDITION -> Color(255, 193, 7)    // 黄色
        NodeType.PARALLEL -> Color(156, 39, 176)    // 紫色
        NodeType.SEQUENCE -> Color(0, 188, 212)     // 青色
        NodeType.LOOP -> Color(255, 152, 0)         // 橙色
        NodeType.DELAY -> Color(158, 158, 158)      // 灰色
        NodeType.VARIABLE -> Color(121, 85, 72)     // 棕色
        NodeType.SCRIPT -> Color(63, 81, 181)       // 靛蓝
        NodeType.SUBFLOW -> Color(233, 30, 99)      // 粉红
    }
}

/**
 * 节点调色板面板
 */
class NodePalettePanel : JPanel() {
    
    var onNodeDragStart: ((NodeType) -> Unit)? = null
    
    init {
        layout = BoxLayout(this, BoxLayout.Y_AXIS)
        border = JBUI.Borders.empty(8)
        
        NodeType.values().forEach { type ->
            add(createNodeButton(type))
            add(Box.createVerticalStrut(4))
        }
        
        add(Box.createVerticalGlue())
    }
    
    private fun createNodeButton(type: NodeType): JButton {
        return JButton(getNodeDisplayName(type)).apply {
            alignmentX = Component.LEFT_ALIGNMENT
            maximumSize = Dimension(Int.MAX_VALUE, 30)
            
            addMouseListener(object : MouseAdapter() {
                override fun mousePressed(e: MouseEvent) {
                    onNodeDragStart?.invoke(type)
                }
            })
        }
    }
    
    private fun getNodeDisplayName(type: NodeType): String = when (type) {
        NodeType.TRIGGER -> "触发器"
        NodeType.ACTION -> "动作"
        NodeType.CONDITION -> "条件判断"
        NodeType.PARALLEL -> "并行执行"
        NodeType.SEQUENCE -> "顺序执行"
        NodeType.LOOP -> "循环"
        NodeType.DELAY -> "延时"
        NodeType.VARIABLE -> "变量操作"
        NodeType.SCRIPT -> "脚本执行"
        NodeType.SUBFLOW -> "子流程"
    }
}

/**
 * 节点属性面板
 */
class NodePropertiesPanel : JPanel(BorderLayout()) {
    
    private val nameField = JTextField()
    private val typeLabel = JLabel()
    private val configPanel = JPanel().apply {
        layout = BoxLayout(this, BoxLayout.Y_AXIS)
    }
    
    private var currentNode: FlowNode? = null
    
    init {
        border = JBUI.Borders.empty(8)
        
        val formPanel = JPanel(GridBagLayout())
        val gbc = GridBagConstraints().apply {
            fill = GridBagConstraints.HORIZONTAL
            insets = JBUI.insets(4)
        }
        
        gbc.gridx = 0; gbc.gridy = 0; gbc.weightx = 0.0
        formPanel.add(JLabel("名称:"), gbc)
        gbc.gridx = 1; gbc.weightx = 1.0
        formPanel.add(nameField, gbc)
        
        gbc.gridx = 0; gbc.gridy = 1; gbc.weightx = 0.0
        formPanel.add(JLabel("类型:"), gbc)
        gbc.gridx = 1; gbc.weightx = 1.0
        formPanel.add(typeLabel, gbc)
        
        add(formPanel, BorderLayout.NORTH)
        add(JBScrollPane(configPanel), BorderLayout.CENTER)
        
        showEmpty()
    }
    
    fun showNode(node: FlowNode?) {
        currentNode = node
        
        if (node == null) {
            showEmpty()
            return
        }
        
        nameField.text = node.name
        nameField.isEnabled = true
        typeLabel.text = node.type.name
        
        // 更新配置面板
        configPanel.removeAll()
        
        when (node.type) {
            NodeType.TRIGGER -> addTriggerConfig(node)
            NodeType.ACTION -> addActionConfig(node)
            NodeType.CONDITION -> addConditionConfig(node)
            NodeType.DELAY -> addDelayConfig(node)
            NodeType.LOOP -> addLoopConfig(node)
            else -> configPanel.add(JLabel("无可配置项"))
        }
        
        configPanel.revalidate()
        configPanel.repaint()
    }
    
    private fun showEmpty() {
        nameField.text = ""
        nameField.isEnabled = false
        typeLabel.text = "-"
        configPanel.removeAll()
        configPanel.add(JLabel("选择一个节点查看属性"))
        configPanel.revalidate()
    }
    
    private fun addTriggerConfig(node: FlowNode) {
        val triggerTypes = arrayOf("手动触发", "设备事件", "定时触发")
        val combo = JComboBox(triggerTypes)
        addConfigRow("触发类型:", combo)
    }
    
    private fun addActionConfig(node: FlowNode) {
        val actionTypes = arrayOf("设备命令", "HTTP 请求", "日志输出")
        val combo = JComboBox(actionTypes)
        addConfigRow("动作类型:", combo)
        addConfigRow("设备 ID:", JTextField())
        addConfigRow("命令:", JTextField())
    }
    
    private fun addConditionConfig(node: FlowNode) {
        addConfigRow("左值:", JTextField())
        addConfigRow("操作符:", JComboBox(arrayOf("==", "!=", ">", ">=", "<", "<=")))
        addConfigRow("右值:", JTextField())
    }
    
    private fun addDelayConfig(node: FlowNode) {
        addConfigRow("延时 (ms):", JTextField("1000"))
    }
    
    private fun addLoopConfig(node: FlowNode) {
        addConfigRow("循环类型:", JComboBox(arrayOf("计数", "条件", "遍历")))
        addConfigRow("循环次数:", JTextField("10"))
    }
    
    private fun addConfigRow(label: String, component: JComponent) {
        val row = JPanel(FlowLayout(FlowLayout.LEFT)).apply {
            add(JLabel(label))
            add(component)
        }
        configPanel.add(row)
    }
}
