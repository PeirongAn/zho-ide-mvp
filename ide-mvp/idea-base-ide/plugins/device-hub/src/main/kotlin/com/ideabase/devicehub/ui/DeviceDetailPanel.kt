package com.ideabase.devicehub.ui

import com.ideabase.core.device.Device
import com.ideabase.core.device.DeviceStatus
import com.ideabase.core.device.DeviceType
import com.ideabase.devicehub.service.DeviceHubService
import com.ideabase.grpc.TelemetryData
import com.intellij.ui.JBColor
import com.intellij.ui.components.JBLabel
import com.intellij.ui.components.JBScrollPane
import com.intellij.ui.components.JBTabbedPane
import com.intellij.ui.table.JBTable
import com.intellij.util.ui.JBUI
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.collectLatest
import java.awt.BorderLayout
import java.awt.FlowLayout
import java.awt.Font
import java.awt.GridBagConstraints
import java.awt.GridBagLayout
import java.text.SimpleDateFormat
import java.util.*
import javax.swing.*
import javax.swing.table.DefaultTableModel

/**
 * 设备详情面板
 */
class DeviceDetailPanel : JPanel(BorderLayout()) {
    
    private val scope = CoroutineScope(Dispatchers.Main + SupervisorJob())
    private val service = DeviceHubService.getInstance()
    
    private var currentDevice: Device? = null
    private var telemetryJob: Job? = null
    
    // 基本信息面板
    private val deviceIdLabel = JBLabel("-")
    private val deviceNameLabel = JBLabel("-")
    private val deviceTypeLabel = JBLabel("-")
    private val deviceStatusLabel = JBLabel("-")
    private val manufacturerLabel = JBLabel("-")
    private val modelLabel = JBLabel("-")
    private val firmwareLabel = JBLabel("-")
    
    // 遥测数据表格
    private val telemetryTableModel = DefaultTableModel(
        arrayOf("时间", "类型", "数据"),
        0
    )
    private val telemetryTable = JBTable(telemetryTableModel)
    
    // 实时数据面板
    private val posePanel = PoseDataPanel()
    private val telemetryPanel = TelemetryChartPanel()
    
    // 操作按钮
    private val connectButton = JButton("连接")
    private val commandButton = JButton("发送命令")
    private val refreshButton = JButton("刷新")
    
    init {
        border = JBUI.Borders.empty(8)
        setupUI()
        setupListeners()
    }
    
    private fun setupUI() {
        val tabbedPane = JBTabbedPane()
        
        // 基本信息标签页
        tabbedPane.addTab("基本信息", createInfoPanel())
        
        // 遥测数据标签页
        tabbedPane.addTab("遥测数据", createTelemetryPanel())
        
        // 实时可视化标签页
        tabbedPane.addTab("实时可视化", createVisualizationPanel())
        
        add(tabbedPane, BorderLayout.CENTER)
        
        // 底部操作栏
        add(createActionBar(), BorderLayout.SOUTH)
        
        // 初始状态：无设备选中
        showNoDevice()
    }
    
    private fun createInfoPanel(): JComponent {
        val panel = JPanel(GridBagLayout())
        panel.border = JBUI.Borders.empty(10)
        
        val gbc = GridBagConstraints().apply {
            anchor = GridBagConstraints.WEST
            insets = JBUI.insets(4)
        }
        
        var row = 0
        
        fun addRow(label: String, value: JLabel) {
            gbc.gridx = 0
            gbc.gridy = row
            gbc.weightx = 0.0
            panel.add(JBLabel("$label:").apply { 
                font = font.deriveFont(Font.BOLD) 
            }, gbc)
            
            gbc.gridx = 1
            gbc.weightx = 1.0
            gbc.fill = GridBagConstraints.HORIZONTAL
            panel.add(value, gbc)
            
            row++
        }
        
        addRow("设备 ID", deviceIdLabel)
        addRow("名称", deviceNameLabel)
        addRow("类型", deviceTypeLabel)
        addRow("状态", deviceStatusLabel)
        addRow("制造商", manufacturerLabel)
        addRow("型号", modelLabel)
        addRow("固件版本", firmwareLabel)
        
        // 填充剩余空间
        gbc.gridy = row
        gbc.weighty = 1.0
        gbc.fill = GridBagConstraints.BOTH
        panel.add(JPanel(), gbc)
        
        return JBScrollPane(panel)
    }
    
    private fun createTelemetryPanel(): JPanel {
        val panel = JPanel(BorderLayout())
        
        // 遥测类型选择
        val typePanel = JPanel(FlowLayout(FlowLayout.LEFT)).apply {
            add(JBLabel("遥测类型:"))
            add(JComboBox(arrayOf("全部", "pose", "battery", "sensor", "status")))
            add(JButton("清空").apply {
                addActionListener {
                    telemetryTableModel.rowCount = 0
                }
            })
        }
        panel.add(typePanel, BorderLayout.NORTH)
        
        // 遥测数据表格
        telemetryTable.autoResizeMode = JTable.AUTO_RESIZE_LAST_COLUMN
        telemetryTable.columnModel.getColumn(0).preferredWidth = 100
        telemetryTable.columnModel.getColumn(1).preferredWidth = 80
        telemetryTable.columnModel.getColumn(2).preferredWidth = 300
        
        panel.add(JBScrollPane(telemetryTable), BorderLayout.CENTER)
        
        return panel
    }
    
    private fun createVisualizationPanel(): JPanel {
        val panel = JPanel(BorderLayout())
        
        val splitPane = JSplitPane(JSplitPane.VERTICAL_SPLIT).apply {
            topComponent = posePanel
            bottomComponent = telemetryPanel
            dividerLocation = 200
        }
        
        panel.add(splitPane, BorderLayout.CENTER)
        
        return panel
    }
    
    private fun createActionBar(): JPanel {
        val panel = JPanel(FlowLayout(FlowLayout.RIGHT))
        
        panel.add(refreshButton)
        panel.add(commandButton)
        panel.add(connectButton)
        
        return panel
    }
    
    private fun setupListeners() {
        connectButton.addActionListener {
            currentDevice?.let { device ->
                scope.launch {
                    if (device.status.value == DeviceStatus.ONLINE) {
                        device.disconnect()
                    } else {
                        device.connect()
                    }
                }
            }
        }
        
        refreshButton.addActionListener {
            currentDevice?.let { updateDeviceInfo(it) }
        }
        
        commandButton.addActionListener {
            currentDevice?.let { device ->
                showCommandDialog(device)
            }
        }
    }
    
    /**
     * 显示设备信息
     */
    fun showDevice(device: Device) {
        currentDevice = device
        updateDeviceInfo(device)
        startTelemetrySubscription(device)
        
        connectButton.isEnabled = true
        commandButton.isEnabled = true
        refreshButton.isEnabled = true
    }
    
    /**
     * 显示无设备选中状态
     */
    fun showNoDevice() {
        currentDevice = null
        telemetryJob?.cancel()
        
        deviceIdLabel.text = "-"
        deviceNameLabel.text = "-"
        deviceTypeLabel.text = "-"
        deviceStatusLabel.text = "-"
        manufacturerLabel.text = "-"
        modelLabel.text = "-"
        firmwareLabel.text = "-"
        
        connectButton.isEnabled = false
        commandButton.isEnabled = false
        refreshButton.isEnabled = false
        
        telemetryTableModel.rowCount = 0
        posePanel.clear()
        telemetryPanel.clear()
    }
    
    private fun updateDeviceInfo(device: Device) {
        deviceIdLabel.text = device.deviceId
        deviceNameLabel.text = device.info.name
        deviceTypeLabel.text = getTypeDisplayName(device.deviceType)
        
        val status = device.status.value
        deviceStatusLabel.text = getStatusDisplayName(status)
        deviceStatusLabel.foreground = getStatusColor(status)
        
        manufacturerLabel.text = device.info.manufacturer ?: "-"
        modelLabel.text = device.info.model ?: "-"
        firmwareLabel.text = device.info.firmwareVersion ?: "-"
        
        connectButton.text = if (status == DeviceStatus.ONLINE) "断开" else "连接"
        
        // 监听状态变化
        scope.launch {
            device.status.collectLatest { newStatus ->
                SwingUtilities.invokeLater {
                    deviceStatusLabel.text = getStatusDisplayName(newStatus)
                    deviceStatusLabel.foreground = getStatusColor(newStatus)
                    connectButton.text = if (newStatus == DeviceStatus.ONLINE) "断开" else "连接"
                }
            }
        }
    }
    
    private fun startTelemetrySubscription(device: Device) {
        telemetryJob?.cancel()
        
        telemetryJob = scope.launch {
            service.subscribeTelemetry(device.deviceId, "*").collect { data ->
                SwingUtilities.invokeLater {
                    addTelemetryRow(data)
                    updateVisualization(data)
                }
            }
        }
    }
    
    private fun addTelemetryRow(data: TelemetryData) {
        val timeFormat = SimpleDateFormat("HH:mm:ss.SSS")
        val time = timeFormat.format(Date(data.timestampUs / 1000))
        
        val dataStr = when {
            data.payload.size <= 100 -> data.payload.contentToString()
            else -> "${data.payload.take(100).toByteArray().contentToString()}..."
        }
        
        telemetryTableModel.insertRow(0, arrayOf(time, data.telemetryType, dataStr))
        
        // 最多保留 1000 行
        if (telemetryTableModel.rowCount > 1000) {
            telemetryTableModel.removeRow(telemetryTableModel.rowCount - 1)
        }
    }
    
    private fun updateVisualization(data: TelemetryData) {
        when (data.telemetryType) {
            "pose" -> posePanel.updatePose(data.payload)
            else -> telemetryPanel.addDataPoint(data.telemetryType, data.payload, data.timestampUs)
        }
    }
    
    private fun showCommandDialog(device: Device) {
        // TODO: 实现命令发送对话框
        JOptionPane.showMessageDialog(
            this,
            "命令发送功能开发中...\n设备: ${device.info.name}",
            "发送命令",
            JOptionPane.INFORMATION_MESSAGE
        )
    }
    
    private fun getTypeDisplayName(type: DeviceType): String = when (type) {
        DeviceType.XR_HEADSET -> "XR 头显"
        DeviceType.DRONE_UAV -> "无人机"
        DeviceType.ROBOT_ROS2 -> "ROS2 机器人"
        DeviceType.MCU_SENSOR -> "MCU 传感器"
        DeviceType.ANDROID_DEVICE -> "Android 设备"
        DeviceType.UNKNOWN -> "未知设备"
    }
    
    private fun getStatusDisplayName(status: DeviceStatus): String = when (status) {
        DeviceStatus.ONLINE -> "在线"
        DeviceStatus.OFFLINE -> "离线"
        DeviceStatus.CONNECTING -> "连接中..."
        DeviceStatus.BUSY -> "忙碌"
        DeviceStatus.ERROR -> "错误"
    }
    
    private fun getStatusColor(status: DeviceStatus): JBColor = when (status) {
        DeviceStatus.ONLINE -> JBColor.GREEN
        DeviceStatus.OFFLINE -> JBColor.GRAY
        DeviceStatus.CONNECTING -> JBColor.YELLOW
        DeviceStatus.BUSY -> JBColor.ORANGE
        DeviceStatus.ERROR -> JBColor.RED
    }
    
    fun dispose() {
        scope.cancel()
    }
}

/**
 * 姿态数据可视化面板
 */
class PoseDataPanel : JPanel(BorderLayout()) {
    
    private val positionLabel = JBLabel("位置: -")
    private val rotationLabel = JBLabel("旋转: -")
    private val velocityLabel = JBLabel("速度: -")
    
    init {
        border = JBUI.Borders.empty(10)
        
        val titleLabel = JBLabel("姿态数据").apply {
            font = font.deriveFont(Font.BOLD, 14f)
        }
        add(titleLabel, BorderLayout.NORTH)
        
        val dataPanel = JPanel(GridBagLayout())
        val gbc = GridBagConstraints().apply {
            anchor = GridBagConstraints.WEST
            insets = JBUI.insets(4)
            gridx = 0
            fill = GridBagConstraints.HORIZONTAL
            weightx = 1.0
        }
        
        gbc.gridy = 0
        dataPanel.add(positionLabel, gbc)
        
        gbc.gridy = 1
        dataPanel.add(rotationLabel, gbc)
        
        gbc.gridy = 2
        dataPanel.add(velocityLabel, gbc)
        
        add(dataPanel, BorderLayout.CENTER)
    }
    
    fun updatePose(data: ByteArray) {
        // TODO: 解析 Protobuf 姿态数据
        if (data.size >= 24) {
            // 简单示例：假设前 24 字节是 6 个 float
            positionLabel.text = "位置: X=%.2f, Y=%.2f, Z=%.2f".format(0f, 0f, 0f)
            rotationLabel.text = "旋转: Roll=%.2f, Pitch=%.2f, Yaw=%.2f".format(0f, 0f, 0f)
        }
    }
    
    fun clear() {
        positionLabel.text = "位置: -"
        rotationLabel.text = "旋转: -"
        velocityLabel.text = "速度: -"
    }
}

/**
 * 遥测数据图表面板
 */
class TelemetryChartPanel : JPanel(BorderLayout()) {
    
    private val dataPoints = mutableMapOf<String, MutableList<DataPoint>>()
    private val maxPoints = 100
    
    init {
        border = JBUI.Borders.empty(10)
        
        val titleLabel = JBLabel("遥测图表").apply {
            font = font.deriveFont(Font.BOLD, 14f)
        }
        add(titleLabel, BorderLayout.NORTH)
        
        // TODO: 使用 JFreeChart 或其他图表库实现实时图表
        add(JBLabel("遥测数据图表 (开发中)"), BorderLayout.CENTER)
    }
    
    fun addDataPoint(type: String, payload: ByteArray, timestampUs: Long) {
        val points = dataPoints.getOrPut(type) { mutableListOf() }
        
        // 解析数值（简单示例）
        val value = if (payload.isNotEmpty()) {
            payload[0].toFloat()
        } else {
            0f
        }
        
        points.add(DataPoint(timestampUs, value))
        
        // 限制点数
        if (points.size > maxPoints) {
            points.removeAt(0)
        }
        
        repaint()
    }
    
    fun clear() {
        dataPoints.clear()
        repaint()
    }
    
    data class DataPoint(val timestamp: Long, val value: Float)
}
