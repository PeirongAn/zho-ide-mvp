package com.ideabase.ue.ui

import com.ideabase.ue.service.UEBridgeService
import com.ideabase.ue.service.UEInstanceStatus
import com.intellij.openapi.project.DumbAware
import com.intellij.openapi.project.Project
import com.intellij.openapi.wm.ToolWindow
import com.intellij.openapi.wm.ToolWindowFactory
import com.intellij.ui.JBColor
import com.intellij.ui.components.JBLabel
import com.intellij.ui.components.JBScrollPane
import com.intellij.ui.content.ContentFactory
import com.intellij.util.ui.JBUI
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.collectLatest
import java.awt.BorderLayout
import java.awt.FlowLayout
import java.awt.GridLayout
import javax.swing.*

/**
 * UE 工具窗口工厂
 */
class UEToolWindowFactory : ToolWindowFactory, DumbAware {
    
    override fun createToolWindowContent(project: Project, toolWindow: ToolWindow) {
        val panel = UEControlPanel(project)
        val content = ContentFactory.getInstance().createContent(panel, "", false)
        toolWindow.contentManager.addContent(content)
    }
}

/**
 * UE 控制面板
 */
class UEControlPanel(private val project: Project) : JPanel(BorderLayout()) {
    
    private val scope = CoroutineScope(Dispatchers.Main + SupervisorJob())
    private val service = UEBridgeService.getInstance()
    
    // Editor 状态面板
    private val editorStatusLabel = JBLabel("Editor: 未运行")
    private val launchEditorButton = JButton("启动 Editor")
    private val stopEditorButton = JButton("停止")
    
    // Game 状态面板
    private val gameStatusLabel = JBLabel("Game: 未运行")
    private val launchGameButton = JButton("启动 Game (PIE)")
    private val stopGameButton = JButton("停止")
    
    // Remote Control 面板
    private val remoteStatusLabel = JBLabel("Remote Control: 未连接")
    private val connectButton = JButton("连接")
    private val hostField = JTextField("127.0.0.1", 15)
    private val portField = JTextField("30010", 6)
    
    // 项目选择
    private val projectPathField = JTextField()
    private val browseButton = JButton("浏览...")
    
    // 构建面板
    private val buildButton = JButton("构建项目")
    private val packageButton = JButton("打包项目")
    private val buildOutput = JTextArea(10, 40)
    
    init {
        border = JBUI.Borders.empty(8)
        setupUI()
        setupListeners()
        observeStatus()
    }
    
    private fun setupUI() {
        val mainPanel = JPanel()
        mainPanel.layout = BoxLayout(mainPanel, BoxLayout.Y_AXIS)
        
        // 项目选择面板
        val projectPanel = JPanel(BorderLayout()).apply {
            border = BorderFactory.createTitledBorder("UE 项目")
            add(JBLabel("项目路径: "), BorderLayout.WEST)
            add(projectPathField, BorderLayout.CENTER)
            add(browseButton, BorderLayout.EAST)
        }
        mainPanel.add(projectPanel)
        mainPanel.add(Box.createVerticalStrut(10))
        
        // Editor 控制面板
        val editorPanel = JPanel(BorderLayout()).apply {
            border = BorderFactory.createTitledBorder("Editor")
            add(editorStatusLabel, BorderLayout.WEST)
            val buttons = JPanel(FlowLayout(FlowLayout.RIGHT))
            buttons.add(launchEditorButton)
            buttons.add(stopEditorButton)
            add(buttons, BorderLayout.EAST)
        }
        mainPanel.add(editorPanel)
        mainPanel.add(Box.createVerticalStrut(10))
        
        // Game 控制面板
        val gamePanel = JPanel(BorderLayout()).apply {
            border = BorderFactory.createTitledBorder("Game")
            add(gameStatusLabel, BorderLayout.WEST)
            val buttons = JPanel(FlowLayout(FlowLayout.RIGHT))
            buttons.add(launchGameButton)
            buttons.add(stopGameButton)
            add(buttons, BorderLayout.EAST)
        }
        mainPanel.add(gamePanel)
        mainPanel.add(Box.createVerticalStrut(10))
        
        // Remote Control 面板
        val remotePanel = JPanel(BorderLayout()).apply {
            border = BorderFactory.createTitledBorder("Remote Control")
            
            val statusPanel = JPanel(FlowLayout(FlowLayout.LEFT))
            statusPanel.add(remoteStatusLabel)
            add(statusPanel, BorderLayout.NORTH)
            
            val configPanel = JPanel(FlowLayout(FlowLayout.LEFT))
            configPanel.add(JBLabel("Host:"))
            configPanel.add(hostField)
            configPanel.add(JBLabel("Port:"))
            configPanel.add(portField)
            configPanel.add(connectButton)
            add(configPanel, BorderLayout.CENTER)
        }
        mainPanel.add(remotePanel)
        mainPanel.add(Box.createVerticalStrut(10))
        
        // 构建面板
        val buildPanel = JPanel(BorderLayout()).apply {
            border = BorderFactory.createTitledBorder("构建")
            
            val buttonsPanel = JPanel(FlowLayout(FlowLayout.LEFT))
            buttonsPanel.add(buildButton)
            buttonsPanel.add(packageButton)
            add(buttonsPanel, BorderLayout.NORTH)
            
            buildOutput.isEditable = false
            add(JBScrollPane(buildOutput), BorderLayout.CENTER)
        }
        mainPanel.add(buildPanel)
        
        add(JBScrollPane(mainPanel), BorderLayout.CENTER)
        
        // 初始状态
        stopEditorButton.isEnabled = false
        stopGameButton.isEnabled = false
    }
    
    private fun setupListeners() {
        browseButton.addActionListener {
            val chooser = JFileChooser()
            chooser.fileSelectionMode = JFileChooser.FILES_ONLY
            chooser.fileFilter = object : javax.swing.filechooser.FileFilter() {
                override fun accept(f: java.io.File): Boolean {
                    return f.isDirectory || f.extension == "uproject"
                }
                override fun getDescription(): String = "Unreal Project (*.uproject)"
            }
            
            if (chooser.showOpenDialog(this) == JFileChooser.APPROVE_OPTION) {
                projectPathField.text = chooser.selectedFile.absolutePath
            }
        }
        
        launchEditorButton.addActionListener {
            val projectPath = projectPathField.text
            if (projectPath.isBlank()) {
                JOptionPane.showMessageDialog(this, "请选择 UE 项目", "错误", JOptionPane.ERROR_MESSAGE)
                return@addActionListener
            }
            
            scope.launch {
                val result = service.launchEditor(projectPath)
                if (result.isFailure) {
                    SwingUtilities.invokeLater {
                        JOptionPane.showMessageDialog(
                            this@UEControlPanel,
                            "启动失败: ${result.exceptionOrNull()?.message}",
                            "错误",
                            JOptionPane.ERROR_MESSAGE
                        )
                    }
                }
            }
        }
        
        stopEditorButton.addActionListener {
            scope.launch {
                service.stopEditor()
            }
        }
        
        launchGameButton.addActionListener {
            val projectPath = projectPathField.text
            scope.launch {
                service.launchGame(projectPath, standalone = false)
            }
        }
        
        stopGameButton.addActionListener {
            scope.launch {
                service.stopGame()
            }
        }
        
        connectButton.addActionListener {
            val host = hostField.text
            val port = portField.text.toIntOrNull() ?: 30010
            
            scope.launch {
                val result = service.getRemoteControl().connect(host, port)
                SwingUtilities.invokeLater {
                    if (result.isSuccess) {
                        remoteStatusLabel.text = "Remote Control: 已连接"
                        remoteStatusLabel.foreground = JBColor.GREEN
                    } else {
                        remoteStatusLabel.text = "Remote Control: 连接失败"
                        remoteStatusLabel.foreground = JBColor.RED
                    }
                }
            }
        }
        
        buildButton.addActionListener {
            val projectPath = projectPathField.text
            if (projectPath.isBlank()) return@addActionListener
            
            val enginePath = service.detectUEInstallations().firstOrNull()
            if (enginePath == null) {
                buildOutput.append("错误: 未找到 UE 安装\n")
                return@addActionListener
            }
            
            buildOutput.append("开始构建...\n")
            
            scope.launch {
                val config = com.ideabase.ue.service.UEProjectConfig(
                    projectPath = projectPath,
                    enginePath = enginePath,
                    projectName = java.io.File(projectPath).nameWithoutExtension
                )
                
                val result = service.buildProject(config)
                
                SwingUtilities.invokeLater {
                    if (result.isSuccess) {
                        buildOutput.append("构建完成\n")
                        buildOutput.append(result.getOrNull())
                    } else {
                        buildOutput.append("构建失败: ${result.exceptionOrNull()?.message}\n")
                    }
                }
            }
        }
    }
    
    private fun observeStatus() {
        scope.launch {
            service.editorStatus.collectLatest { status ->
                SwingUtilities.invokeLater {
                    editorStatusLabel.text = "Editor: ${getStatusText(status.status)}"
                    editorStatusLabel.foreground = getStatusColor(status.status)
                    launchEditorButton.isEnabled = status.status == UEInstanceStatus.NOT_RUNNING
                    stopEditorButton.isEnabled = status.status == UEInstanceStatus.RUNNING
                }
            }
        }
        
        scope.launch {
            service.gameStatus.collectLatest { status ->
                SwingUtilities.invokeLater {
                    gameStatusLabel.text = "Game: ${getStatusText(status.status)}"
                    gameStatusLabel.foreground = getStatusColor(status.status)
                    launchGameButton.isEnabled = status.status == UEInstanceStatus.NOT_RUNNING
                    stopGameButton.isEnabled = status.status == UEInstanceStatus.RUNNING
                }
            }
        }
    }
    
    private fun getStatusText(status: UEInstanceStatus): String = when (status) {
        UEInstanceStatus.NOT_RUNNING -> "未运行"
        UEInstanceStatus.STARTING -> "启动中..."
        UEInstanceStatus.RUNNING -> "运行中"
        UEInstanceStatus.STOPPING -> "停止中..."
    }
    
    private fun getStatusColor(status: UEInstanceStatus): JBColor = when (status) {
        UEInstanceStatus.NOT_RUNNING -> JBColor.GRAY
        UEInstanceStatus.STARTING -> JBColor.YELLOW
        UEInstanceStatus.RUNNING -> JBColor.GREEN
        UEInstanceStatus.STOPPING -> JBColor.ORANGE
    }
}
