package com.ideabase.topology.ui

import com.ideabase.topology.model.NodeType
import com.ideabase.topology.model.Topology
import com.ideabase.topology.model.TopologyEdge
import com.ideabase.topology.model.TopologyNode
import com.intellij.ui.JBColor
import com.intellij.util.ui.JBUI
import java.awt.*
import java.awt.event.*
import java.awt.geom.Ellipse2D
import java.awt.geom.Line2D
import java.awt.geom.Point2D
import java.awt.geom.RoundRectangle2D
import javax.swing.JPanel
import javax.swing.SwingUtilities
import kotlin.math.atan2
import kotlin.math.cos
import kotlin.math.sin

/**
 * 拓扑画布 - 用于可视化显示和编辑拓扑图
 */
class TopologyCanvas : JPanel() {
    
    private var topology: Topology? = null
    private var nodeStates: Map<String, NodeState> = emptyMap()
    
    // 视图变换
    private var scale: Double = 1.0
    private var translateX: Double = 0.0
    private var translateY: Double = 0.0
    
    // 交互状态
    private var selectedNode: TopologyNode? = null
    private var hoveredNode: TopologyNode? = null
    private var dragStart: Point? = null
    private var nodeDragStart: Point2D.Double? = null
    private var isPanning: Boolean = false
    
    // 连接创建模式
    private var isConnecting: Boolean = false
    private var connectionSource: TopologyNode? = null
    private var connectionTarget: Point? = null
    
    // 节点尺寸
    private val nodeWidth = 120
    private val nodeHeight = 60
    private val nodeRadius = 10
    
    // 颜色定义
    private val nodeColors = mapOf(
        NodeType.IDE_CENTER to JBColor(Color(0x2196F3), Color(0x64B5F6)),
        NodeType.DEVICE to JBColor(Color(0x4CAF50), Color(0x81C784)),
        NodeType.VIRTUAL_DEVICE to JBColor(Color(0x9C27B0), Color(0xBA68C8)),
        NodeType.ROUTER to JBColor(Color(0xFF9800), Color(0xFFB74D)),
        NodeType.BRIDGE to JBColor(Color(0x00BCD4), Color(0x4DD0E1)),
        NodeType.GROUP to JBColor(Color(0x607D8B), Color(0x90A4AE))
    )
    
    private val stateColors = mapOf(
        NodeState.ONLINE to JBColor(Color(0x4CAF50), Color(0x81C784)),
        NodeState.OFFLINE to JBColor(Color(0x9E9E9E), Color(0xBDBDBD)),
        NodeState.ERROR to JBColor(Color(0xF44336), Color(0xE57373)),
        NodeState.WARNING to JBColor(Color(0xFF9800), Color(0xFFB74D))
    )
    
    // 监听器
    private val selectionListeners = mutableListOf<(TopologyNode?) -> Unit>()
    private val topologyChangeListeners = mutableListOf<(Topology) -> Unit>()
    
    init {
        background = JBColor(Color(0xFAFAFA), Color(0x2B2B2B))
        border = JBUI.Borders.empty()
        
        addMouseListener(object : MouseAdapter() {
            override fun mousePressed(e: MouseEvent) {
                handleMousePressed(e)
            }
            
            override fun mouseReleased(e: MouseEvent) {
                handleMouseReleased(e)
            }
            
            override fun mouseClicked(e: MouseEvent) {
                if (e.clickCount == 2) {
                    handleDoubleClick(e)
                }
            }
        })
        
        addMouseMotionListener(object : MouseMotionAdapter() {
            override fun mouseDragged(e: MouseEvent) {
                handleMouseDragged(e)
            }
            
            override fun mouseMoved(e: MouseEvent) {
                handleMouseMoved(e)
            }
        })
        
        addMouseWheelListener { e ->
            handleMouseWheel(e)
        }
    }
    
    /**
     * 设置拓扑
     */
    fun setTopology(topology: Topology?) {
        this.topology = topology
        selectedNode = null
        resetView()
        repaint()
    }
    
    /**
     * 更新节点状态
     */
    fun updateNodeStates(states: Map<String, NodeState>) {
        this.nodeStates = states
        repaint()
    }
    
    /**
     * 获取当前拓扑
     */
    fun getTopology(): Topology? = topology
    
    /**
     * 添加选择监听器
     */
    fun addSelectionListener(listener: (TopologyNode?) -> Unit) {
        selectionListeners.add(listener)
    }
    
    /**
     * 添加拓扑变更监听器
     */
    fun addTopologyChangeListener(listener: (Topology) -> Unit) {
        topologyChangeListeners.add(listener)
    }
    
    /**
     * 重置视图
     */
    fun resetView() {
        scale = 1.0
        translateX = 0.0
        translateY = 0.0
        repaint()
    }
    
    /**
     * 适应内容
     */
    fun fitContent() {
        val topo = topology ?: return
        if (topo.nodes.isEmpty()) return
        
        val minX = topo.nodes.minOf { it.position.x }
        val maxX = topo.nodes.maxOf { it.position.x }
        val minY = topo.nodes.minOf { it.position.y }
        val maxY = topo.nodes.maxOf { it.position.y }
        
        val contentWidth = maxX - minX + nodeWidth * 2
        val contentHeight = maxY - minY + nodeHeight * 2
        
        val scaleX = width / contentWidth
        val scaleY = height / contentHeight
        scale = minOf(scaleX, scaleY, 2.0).coerceAtLeast(0.5)
        
        translateX = -minX + nodeWidth / 2
        translateY = -minY + nodeHeight / 2
        
        repaint()
    }
    
    override fun paintComponent(g: Graphics) {
        super.paintComponent(g)
        val g2d = g as Graphics2D
        
        // 启用抗锯齿
        g2d.setRenderingHint(RenderingHints.KEY_ANTIALIASING, RenderingHints.VALUE_ANTIALIAS_ON)
        g2d.setRenderingHint(RenderingHints.KEY_TEXT_ANTIALIASING, RenderingHints.VALUE_TEXT_ANTIALIAS_ON)
        
        // 绘制网格
        drawGrid(g2d)
        
        // 应用视图变换
        val originalTransform = g2d.transform
        g2d.translate(translateX * scale, translateY * scale)
        g2d.scale(scale, scale)
        
        val topo = topology
        if (topo != null) {
            // 绘制边
            for (edge in topo.edges) {
                drawEdge(g2d, edge, topo)
            }
            
            // 绘制连接预览
            if (isConnecting && connectionSource != null && connectionTarget != null) {
                drawConnectionPreview(g2d)
            }
            
            // 绘制节点
            for (node in topo.nodes) {
                drawNode(g2d, node)
            }
        }
        
        g2d.transform = originalTransform
        
        // 绘制缩放比例
        drawScaleIndicator(g2d)
    }
    
    private fun drawGrid(g2d: Graphics2D) {
        val gridSize = (50 * scale).toInt().coerceAtLeast(10)
        val gridColor = JBColor(Color(0xE0E0E0), Color(0x3C3C3C))
        
        g2d.color = gridColor
        g2d.stroke = BasicStroke(1f)
        
        val offsetX = ((translateX * scale) % gridSize).toInt()
        val offsetY = ((translateY * scale) % gridSize).toInt()
        
        var x = offsetX
        while (x < width) {
            g2d.drawLine(x, 0, x, height)
            x += gridSize
        }
        
        var y = offsetY
        while (y < height) {
            g2d.drawLine(0, y, width, y)
            y += gridSize
        }
    }
    
    private fun drawNode(g2d: Graphics2D, node: TopologyNode) {
        val x = node.position.x
        val y = node.position.y
        
        val baseColor = nodeColors[node.type] ?: JBColor.GRAY
        val stateColor = nodeStates[node.id]?.let { stateColors[it] }
        
        // 绘制阴影
        g2d.color = JBColor(Color(0, 0, 0, 30), Color(0, 0, 0, 50))
        g2d.fill(RoundRectangle2D.Double(x + 3, y + 3, nodeWidth.toDouble(), nodeHeight.toDouble(), nodeRadius.toDouble(), nodeRadius.toDouble()))
        
        // 绘制节点背景
        val nodeShape = RoundRectangle2D.Double(x, y, nodeWidth.toDouble(), nodeHeight.toDouble(), nodeRadius.toDouble(), nodeRadius.toDouble())
        g2d.color = if (node == selectedNode) baseColor.brighter() else baseColor
        g2d.fill(nodeShape)
        
        // 绘制边框
        if (node == selectedNode) {
            g2d.color = JBColor.BLUE
            g2d.stroke = BasicStroke(3f)
        } else if (node == hoveredNode) {
            g2d.color = baseColor.darker()
            g2d.stroke = BasicStroke(2f)
        } else {
            g2d.color = baseColor.darker()
            g2d.stroke = BasicStroke(1f)
        }
        g2d.draw(nodeShape)
        
        // 绘制节点名称
        g2d.color = JBColor.WHITE
        g2d.font = Font("SansSerif", Font.BOLD, 12)
        val fm = g2d.fontMetrics
        val textWidth = fm.stringWidth(node.name)
        val textX = x + (nodeWidth - textWidth) / 2
        val textY = y + nodeHeight / 2 - 5
        g2d.drawString(node.name, textX.toFloat(), textY.toFloat())
        
        // 绘制类型标签
        g2d.font = Font("SansSerif", Font.PLAIN, 10)
        val typeLabel = when (node.type) {
            NodeType.IDE_CENTER -> "IDE"
            NodeType.DEVICE -> "设备"
            NodeType.VIRTUAL_DEVICE -> "虚拟设备"
            NodeType.ROUTER -> "路由"
            NodeType.BRIDGE -> "桥接"
            NodeType.GROUP -> "组"
        }
        val typeFm = g2d.fontMetrics
        val typeWidth = typeFm.stringWidth(typeLabel)
        val typeX = x + (nodeWidth - typeWidth) / 2
        val typeY = y + nodeHeight / 2 + 12
        g2d.drawString(typeLabel, typeX.toFloat(), typeY.toFloat())
        
        // 绘制状态指示器
        if (stateColor != null) {
            val indicatorSize = 10.0
            val indicatorX = x + nodeWidth - indicatorSize - 5
            val indicatorY = y + 5
            g2d.color = stateColor
            g2d.fill(Ellipse2D.Double(indicatorX, indicatorY, indicatorSize, indicatorSize))
            g2d.color = Color.WHITE
            g2d.stroke = BasicStroke(1f)
            g2d.draw(Ellipse2D.Double(indicatorX, indicatorY, indicatorSize, indicatorSize))
        }
    }
    
    private fun drawEdge(g2d: Graphics2D, edge: TopologyEdge, topo: Topology) {
        val sourceNode = topo.getNode(edge.sourceNodeId) ?: return
        val targetNode = topo.getNode(edge.targetNodeId) ?: return
        
        val sourceCenter = Point2D.Double(
            sourceNode.position.x + nodeWidth / 2,
            sourceNode.position.y + nodeHeight / 2
        )
        val targetCenter = Point2D.Double(
            targetNode.position.x + nodeWidth / 2,
            targetNode.position.y + nodeHeight / 2
        )
        
        // 计算边缘点
        val sourceEdge = getEdgePoint(sourceCenter, targetCenter, nodeWidth / 2.0, nodeHeight / 2.0)
        val targetEdge = getEdgePoint(targetCenter, sourceCenter, nodeWidth / 2.0, nodeHeight / 2.0)
        
        // 绘制连接线
        g2d.color = JBColor(Color(0x757575), Color(0xAAAAAA))
        g2d.stroke = BasicStroke(2f)
        g2d.draw(Line2D.Double(sourceEdge, targetEdge))
        
        // 绘制箭头
        if (!edge.bidirectional) {
            drawArrow(g2d, sourceEdge, targetEdge)
        }
        
        // 绘制标签
        if (edge.label.isNotEmpty()) {
            val midX = (sourceEdge.x + targetEdge.x) / 2
            val midY = (sourceEdge.y + targetEdge.y) / 2
            g2d.font = Font("SansSerif", Font.PLAIN, 10)
            g2d.color = JBColor.DARK_GRAY
            g2d.drawString(edge.label, midX.toFloat(), midY.toFloat() - 5)
        }
    }
    
    private fun getEdgePoint(from: Point2D.Double, to: Point2D.Double, halfWidth: Double, halfHeight: Double): Point2D.Double {
        val dx = to.x - from.x
        val dy = to.y - from.y
        val angle = atan2(dy, dx)
        
        return Point2D.Double(
            from.x + cos(angle) * halfWidth,
            from.y + sin(angle) * halfHeight
        )
    }
    
    private fun drawArrow(g2d: Graphics2D, from: Point2D.Double, to: Point2D.Double) {
        val arrowSize = 10.0
        val angle = atan2(to.y - from.y, to.x - from.x)
        
        val x1 = to.x - arrowSize * cos(angle - Math.PI / 6)
        val y1 = to.y - arrowSize * sin(angle - Math.PI / 6)
        val x2 = to.x - arrowSize * cos(angle + Math.PI / 6)
        val y2 = to.y - arrowSize * sin(angle + Math.PI / 6)
        
        val arrow = Polygon()
        arrow.addPoint(to.x.toInt(), to.y.toInt())
        arrow.addPoint(x1.toInt(), y1.toInt())
        arrow.addPoint(x2.toInt(), y2.toInt())
        g2d.fill(arrow)
    }
    
    private fun drawConnectionPreview(g2d: Graphics2D) {
        val source = connectionSource ?: return
        val target = connectionTarget ?: return
        
        val sourceCenter = Point2D.Double(
            source.position.x + nodeWidth / 2,
            source.position.y + nodeHeight / 2
        )
        
        val targetWorld = screenToWorld(target)
        
        g2d.color = JBColor(Color(0x2196F3), Color(0x64B5F6))
        g2d.stroke = BasicStroke(2f, BasicStroke.CAP_ROUND, BasicStroke.JOIN_ROUND, 0f, floatArrayOf(5f, 5f), 0f)
        g2d.draw(Line2D.Double(sourceCenter, targetWorld))
    }
    
    private fun drawScaleIndicator(g2d: Graphics2D) {
        val text = "${(scale * 100).toInt()}%"
        g2d.font = Font("SansSerif", Font.PLAIN, 11)
        g2d.color = JBColor.GRAY
        g2d.drawString(text, 10, height - 10)
    }
    
    private fun handleMousePressed(e: MouseEvent) {
        val worldPoint = screenToWorld(e.point)
        val clickedNode = findNodeAt(worldPoint)
        
        if (SwingUtilities.isLeftMouseButton(e)) {
            if (clickedNode != null) {
                selectedNode = clickedNode
                dragStart = e.point
                nodeDragStart = Point2D.Double(clickedNode.position.x, clickedNode.position.y)
                notifySelectionChanged()
            } else {
                selectedNode = null
                notifySelectionChanged()
                isPanning = true
                dragStart = e.point
            }
        } else if (SwingUtilities.isRightMouseButton(e)) {
            if (clickedNode != null) {
                isConnecting = true
                connectionSource = clickedNode
                connectionTarget = e.point
            }
        }
        
        repaint()
    }
    
    private fun handleMouseReleased(e: MouseEvent) {
        if (isConnecting && connectionSource != null) {
            val worldPoint = screenToWorld(e.point)
            val targetNode = findNodeAt(worldPoint)
            
            if (targetNode != null && targetNode != connectionSource) {
                val topo = topology
                if (topo != null) {
                    val edgeId = "edge_${System.currentTimeMillis()}"
                    val newEdge = TopologyEdge(
                        id = edgeId,
                        sourceNodeId = connectionSource!!.id,
                        targetNodeId = targetNode.id
                    )
                    topo.addEdge(newEdge)
                    notifyTopologyChanged()
                }
            }
        }
        
        isConnecting = false
        connectionSource = null
        connectionTarget = null
        isPanning = false
        dragStart = null
        nodeDragStart = null
        
        repaint()
    }
    
    private fun handleMouseDragged(e: MouseEvent) {
        val start = dragStart ?: return
        
        if (isPanning) {
            val dx = (e.x - start.x) / scale
            val dy = (e.y - start.y) / scale
            translateX += dx
            translateY += dy
            dragStart = e.point
        } else if (selectedNode != null && nodeDragStart != null) {
            val dx = (e.x - start.x) / scale
            val dy = (e.y - start.y) / scale
            selectedNode?.position = Point2D.Double(nodeDragStart!!.x + dx, nodeDragStart!!.y + dy)
            notifyTopologyChanged()
        } else if (isConnecting) {
            connectionTarget = e.point
        }
        
        repaint()
    }
    
    private fun handleMouseMoved(e: MouseEvent) {
        val worldPoint = screenToWorld(e.point)
        val newHovered = findNodeAt(worldPoint)
        
        if (newHovered != hoveredNode) {
            hoveredNode = newHovered
            cursor = if (newHovered != null) Cursor.getPredefinedCursor(Cursor.HAND_CURSOR)
                     else Cursor.getDefaultCursor()
            repaint()
        }
    }
    
    private fun handleMouseWheel(e: MouseWheelEvent) {
        val oldScale = scale
        val factor = if (e.wheelRotation < 0) 1.1 else 0.9
        scale = (scale * factor).coerceIn(0.25, 4.0)
        
        // 以鼠标位置为中心缩放
        val mouseX = e.x
        val mouseY = e.y
        translateX += mouseX / scale - mouseX / oldScale
        translateY += mouseY / scale - mouseY / oldScale
        
        repaint()
    }
    
    private fun handleDoubleClick(e: MouseEvent) {
        val worldPoint = screenToWorld(e.point)
        val clickedNode = findNodeAt(worldPoint)
        
        if (clickedNode == null) {
            // 在空白处双击创建新节点
            val topo = topology ?: return
            val nodeId = "node_${System.currentTimeMillis()}"
            val newNode = TopologyNode(
                id = nodeId,
                name = "新节点",
                type = NodeType.DEVICE
            )
            newNode.position = worldPoint
            topo.addNode(newNode)
            selectedNode = newNode
            notifySelectionChanged()
            notifyTopologyChanged()
            repaint()
        }
    }
    
    private fun screenToWorld(screen: Point): Point2D.Double {
        return Point2D.Double(
            screen.x / scale - translateX,
            screen.y / scale - translateY
        )
    }
    
    private fun findNodeAt(worldPoint: Point2D.Double): TopologyNode? {
        return topology?.nodes?.reversed()?.find { node ->
            worldPoint.x >= node.position.x &&
            worldPoint.x <= node.position.x + nodeWidth &&
            worldPoint.y >= node.position.y &&
            worldPoint.y <= node.position.y + nodeHeight
        }
    }
    
    private fun notifySelectionChanged() {
        selectionListeners.forEach { it(selectedNode) }
    }
    
    private fun notifyTopologyChanged() {
        topology?.let { topo ->
            topologyChangeListeners.forEach { it(topo) }
        }
    }
    
    /**
     * 删除选中的节点
     */
    fun deleteSelectedNode() {
        val node = selectedNode ?: return
        topology?.removeNode(node.id)
        selectedNode = null
        notifySelectionChanged()
        notifyTopologyChanged()
        repaint()
    }
    
    /**
     * 获取选中的节点
     */
    fun getSelectedNode(): TopologyNode? = selectedNode
}

/**
 * 节点状态
 */
enum class NodeState {
    ONLINE,
    OFFLINE,
    ERROR,
    WARNING
}
