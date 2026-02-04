package com.ideabase.orchestration.ui

import com.ideabase.orchestration.engine.ExecutionStatus
import com.ideabase.orchestration.engine.FlowExecution
import com.ideabase.orchestration.service.FlowExecutionService
import com.ideabase.orchestration.service.NodeExecutionStatus
import com.ideabase.orchestration.service.NodeState
import com.ideabase.orchestration.service.OrchestrationService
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
import java.text.SimpleDateFormat
import java.util.*
import javax.swing.*
import javax.swing.table.DefaultTableCellRenderer
import javax.swing.table.DefaultTableModel

/**
 * 编排工具窗口工厂
 */
class OrchestrationToolWindowFactory : ToolWindowFactory, DumbAware {
    
    override fun createToolWindowContent(project: Project, toolWindow: ToolWindow) {
        val panel = OrchestrationPanel(project)
        val content = ContentFactory.getInstance().createContent(panel, "执行", false)
        toolWindow.contentManager.addContent(content)
        
        val historyPanel = ExecutionHistoryPanel(project)
        val historyContent = ContentFactory.getInstance().createContent(historyPanel, "历史", false)
        toolWindow.contentManager.addContent(historyContent)
        
        Disposer.register(toolWindow.disposable, panel)
        Disposer.register(toolWindow.disposable, historyPanel)
    }
}

/**
 * 编排主面板
 */
class OrchestrationPanel(private val project: Project) : JPanel(BorderLayout()), Disposable {
    
    private val scope = CoroutineScope(Dispatchers.Main + SupervisorJob())
    private val executionService = FlowExecutionService.getInstance(project)
    
    // 状态显示
    private val statusLabel = JBLabel("空闲")
    private val flowNameLabel = JBLabel("-")
    private val durationLabel = JBLabel("-")
    
    // 控制按钮
    private val stopButton = JButton("停止").apply { isEnabled = false }
    
    // 节点状态表格
    private val nodeTableModel = DefaultTableModel(
        arrayOf("节点", "状态", "耗时", "错误"),
        0
    )
    private val nodeTable = JBTable(nodeTableModel)
    
    init {
        setupUI()
        setupListeners()
        observeExecution()
    }
    
    private fun setupUI() {
        border = JBUI.Borders.empty(8)
        
        // 顶部状态栏
        val statusBar = JPanel(FlowLayout(FlowLayout.LEFT)).apply {
            add(JBLabel("状态:"))
            add(statusLabel)
            add(Box.createHorizontalStrut(16))
            add(JBLabel("流程:"))
            add(flowNameLabel)
            add(Box.createHorizontalStrut(16))
            add(JBLabel("耗时:"))
            add(durationLabel)
            add(Box.createHorizontalGlue())
            add(stopButton)
        }
        add(statusBar, BorderLayout.NORTH)
        
        // 节点状态表格
        nodeTable.columnModel.getColumn(0).preferredWidth = 150
        nodeTable.columnModel.getColumn(1).preferredWidth = 80
        nodeTable.columnModel.getColumn(2).preferredWidth = 80
        nodeTable.columnModel.getColumn(3).preferredWidth = 200
        
        nodeTable.columnModel.getColumn(1).cellRenderer = StatusCellRenderer()
        
        add(JBScrollPane(nodeTable), BorderLayout.CENTER)
    }
    
    private fun setupListeners() {
        stopButton.addActionListener {
            executionService.stopCurrent()
        }
    }
    
    private fun observeExecution() {
        // 监听当前执行
        scope.launch {
            executionService.currentExecution.collectLatest { execution ->
                SwingUtilities.invokeLater {
                    updateExecutionStatus(execution)
                }
            }
        }
        
        // 监听节点状态
        scope.launch {
            executionService.nodeStates.collectLatest { states ->
                SwingUtilities.invokeLater {
                    updateNodeStates(states)
                }
            }
        }
    }
    
    private fun updateExecutionStatus(execution: FlowExecution?) {
        if (execution == null) {
            statusLabel.text = "空闲"
            statusLabel.foreground = JBColor.GRAY
            flowNameLabel.text = "-"
            durationLabel.text = "-"
            stopButton.isEnabled = false
            return
        }
        
        flowNameLabel.text = execution.flowName
        stopButton.isEnabled = execution.status == ExecutionStatus.RUNNING
        
        when (execution.status) {
            ExecutionStatus.PENDING -> {
                statusLabel.text = "等待中"
                statusLabel.foreground = JBColor.GRAY
            }
            ExecutionStatus.RUNNING -> {
                statusLabel.text = "运行中"
                statusLabel.foreground = JBColor.BLUE
            }
            ExecutionStatus.COMPLETED -> {
                statusLabel.text = "已完成"
                statusLabel.foreground = JBColor.GREEN
            }
            ExecutionStatus.FAILED -> {
                statusLabel.text = "失败"
                statusLabel.foreground = JBColor.RED
            }
            ExecutionStatus.CANCELLED -> {
                statusLabel.text = "已取消"
                statusLabel.foreground = JBColor.ORANGE
            }
        }
        
        execution.duration?.let {
            durationLabel.text = "${it}ms"
        }
    }
    
    private fun updateNodeStates(states: Map<String, NodeState>) {
        nodeTableModel.rowCount = 0
        
        states.values.forEach { state ->
            val duration = state.duration?.let { "${it}ms" } ?: "-"
            val error = state.error ?: ""
            
            nodeTableModel.addRow(arrayOf(
                state.nodeName,
                state.status.name,
                duration,
                error
            ))
        }
    }
    
    override fun dispose() {
        scope.cancel()
    }
}

/**
 * 执行历史面板
 */
class ExecutionHistoryPanel(private val project: Project) : JPanel(BorderLayout()), Disposable {
    
    private val scope = CoroutineScope(Dispatchers.Main + SupervisorJob())
    private val executionService = FlowExecutionService.getInstance(project)
    
    private val historyTableModel = DefaultTableModel(
        arrayOf("流程", "状态", "开始时间", "耗时"),
        0
    )
    private val historyTable = JBTable(historyTableModel)
    
    private val dateFormat = SimpleDateFormat("yyyy-MM-dd HH:mm:ss")
    
    init {
        setupUI()
        observeHistory()
    }
    
    private fun setupUI() {
        border = JBUI.Borders.empty(8)
        
        val toolbar = JPanel(FlowLayout(FlowLayout.LEFT)).apply {
            add(JButton("清空历史").apply {
                addActionListener {
                    historyTableModel.rowCount = 0
                }
            })
        }
        add(toolbar, BorderLayout.NORTH)
        
        historyTable.columnModel.getColumn(1).cellRenderer = StatusCellRenderer()
        add(JBScrollPane(historyTable), BorderLayout.CENTER)
    }
    
    private fun observeHistory() {
        scope.launch {
            executionService.executionHistory.collectLatest { history ->
                SwingUtilities.invokeLater {
                    historyTableModel.rowCount = 0
                    
                    history.forEach { execution ->
                        val startTime = dateFormat.format(Date(execution.startTime))
                        val duration = execution.duration?.let { "${it}ms" } ?: "-"
                        
                        historyTableModel.addRow(arrayOf(
                            execution.flowName,
                            execution.status.name,
                            startTime,
                            duration
                        ))
                    }
                }
            }
        }
    }
    
    override fun dispose() {
        scope.cancel()
    }
}

/**
 * 状态单元格渲染器
 */
class StatusCellRenderer : DefaultTableCellRenderer() {
    override fun setValue(value: Any?) {
        super.setValue(value)
        
        val status = value?.toString() ?: ""
        
        foreground = when (status) {
            "RUNNING", ExecutionStatus.RUNNING.name -> JBColor.BLUE
            "COMPLETED", ExecutionStatus.COMPLETED.name, NodeExecutionStatus.COMPLETED.name -> JBColor.GREEN
            "FAILED", ExecutionStatus.FAILED.name, NodeExecutionStatus.FAILED.name -> JBColor.RED
            "CANCELLED", ExecutionStatus.CANCELLED.name -> JBColor.ORANGE
            "SKIPPED", NodeExecutionStatus.SKIPPED.name -> JBColor.GRAY
            else -> JBColor.foreground()
        }
    }
}
