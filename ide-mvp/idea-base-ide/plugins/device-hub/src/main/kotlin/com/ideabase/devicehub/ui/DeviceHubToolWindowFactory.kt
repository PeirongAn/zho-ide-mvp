package com.ideabase.devicehub.ui

import com.ideabase.core.device.Device
import com.ideabase.core.device.DeviceStatus
import com.ideabase.core.device.DeviceType
import com.ideabase.devicehub.service.DeviceHubService
import com.ideabase.devicehub.settings.DeviceHubState
import com.ideabase.devicehub.settings.DeviceSortOrder
import com.ideabase.devicehub.settings.ZenohModeOption
import com.ideabase.grpc.sidecar.ZenohMode
import com.intellij.openapi.Disposable
import com.intellij.openapi.project.DumbAware
import com.intellij.openapi.project.Project
import com.intellij.openapi.util.Disposer
import com.intellij.openapi.wm.ToolWindow
import com.intellij.openapi.wm.ToolWindowFactory
import com.intellij.ui.DocumentAdapter
import com.intellij.ui.JBColor
import com.intellij.ui.SearchTextField
import com.intellij.ui.components.JBLabel
import com.intellij.ui.components.JBList
import com.intellij.ui.components.JBScrollPane
import com.intellij.ui.content.ContentFactory
import com.intellij.util.ui.JBUI
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.flow.combine
import java.awt.BorderLayout
import java.awt.Component
import java.awt.Dimension
import java.awt.FlowLayout
import javax.swing.*
import javax.swing.event.DocumentEvent

/**
 * Device Hub 工具窗口工厂
 */
class DeviceHubToolWindowFactory : ToolWindowFactory, DumbAware {
    
    override fun createToolWindowContent(project: Project, toolWindow: ToolWindow) {
        val panel = DeviceHubPanel(project)
        val content = ContentFactory.getInstance().createContent(panel, "", false)
        toolWindow.contentManager.addContent(content)
        
        // 注册 Disposable
        Disposer.register(toolWindow.disposable, panel)
    }
}

/**
 * Device Hub 主面板
 */
class DeviceHubPanel(private val project: Project) : JPanel(BorderLayout()), Disposable {
    
    private val scope = CoroutineScope(Dispatchers.Main + SupervisorJob())
    private val service = DeviceHubService.getInstance()
    private val state = DeviceHubState.getInstance()
    
    // 设备列表
    private val deviceListModel = DefaultListModel<Device>()
    private val deviceList = JBList(deviceListModel)
    private var allDevices: List<Device> = emptyList()
    
    // 设备详情面板
    private val detailPanel = DeviceDetailPanel()
    
    // 工具栏组件
    private val statusLabel = JBLabel("未连接")
    private val connectButton = JButton("连接")
    private val discoverButton = JButton("发现设备")
    private val refreshButton = JButton("刷新")
    private val settingsButton = JButton("设置")
    
    // 搜索和过滤
    private val searchField = SearchTextField().apply {
        textEditor.emptyText.text = "搜索设备..."
    }
    private val typeFilterCombo = JComboBox(arrayOf(
        "全部类型",
        "XR 头显",
        "无人机",
        "ROS2 机器人",
        "MCU 传感器",
        "Android 设备"
    ))
    private val statusFilterCombo = JComboBox(arrayOf(
        "全部状态",
        "在线",
        "离线",
        "连接中",
        "忙碌",
        "错误"
    ))
    
    // 统计标签
    private val totalCountLabel = JBLabel("总计: 0")
    private val onlineCountLabel = JBLabel("在线: 0")
    private val offlineCountLabel = JBLabel("离线: 0")
    
    init {
        setupUI()
        setupListeners()
        observeDevices()
        checkAutoConnect()
    }
    
    private fun setupUI() {
        border = JBUI.Borders.empty(4)
        
        // 顶部工具栏
        add(createToolbar(), BorderLayout.NORTH)
        
        // 中间内容区：左侧设备列表 + 右侧详情
        val splitPane = JSplitPane(JSplitPane.HORIZONTAL_SPLIT).apply {
            leftComponent = createDeviceListPanel()
            rightComponent = detailPanel
            dividerLocation = 250
            dividerSize = 4
        }
        add(splitPane, BorderLayout.CENTER)
        
        // 底部状态栏
        add(createStatusBar(), BorderLayout.SOUTH)
    }
    
    private fun createToolbar(): JPanel {
        val panel = JPanel(BorderLayout())
        panel.border = JBUI.Borders.emptyBottom(4)
        
        // 左侧：连接和发现按钮
        val leftPanel = JPanel(FlowLayout(FlowLayout.LEFT, 4, 0)).apply {
            add(connectButton)
            add(discoverButton)
            add(refreshButton)
            add(JSeparator(SwingConstants.VERTICAL).apply {
                preferredSize = Dimension(1, 24)
            })
            add(statusLabel)
        }
        
        // 右侧：设置按钮
        val rightPanel = JPanel(FlowLayout(FlowLayout.RIGHT, 4, 0)).apply {
            add(settingsButton)
        }
        
        panel.add(leftPanel, BorderLayout.WEST)
        panel.add(rightPanel, BorderLayout.EAST)
        
        return panel
    }
    
    private fun createDeviceListPanel(): JPanel {
        val panel = JPanel(BorderLayout())
        
        // 搜索和过滤栏
        val filterPanel = JPanel(BorderLayout()).apply {
            border = JBUI.Borders.emptyBottom(4)
            
            add(searchField, BorderLayout.CENTER)
            
            val filterRow = JPanel(FlowLayout(FlowLayout.LEFT, 4, 4)).apply {
                add(typeFilterCombo)
                add(statusFilterCombo)
            }
            add(filterRow, BorderLayout.SOUTH)
        }
        panel.add(filterPanel, BorderLayout.NORTH)
        
        // 设备列表
        deviceList.cellRenderer = DeviceListCellRenderer()
        deviceList.selectionMode = ListSelectionModel.SINGLE_SELECTION
        
        val scrollPane = JBScrollPane(deviceList)
        panel.add(scrollPane, BorderLayout.CENTER)
        
        return panel
    }
    
    private fun createStatusBar(): JPanel {
        val panel = JPanel(FlowLayout(FlowLayout.LEFT, 8, 2))
        panel.border = JBUI.Borders.emptyTop(4)
        
        panel.add(totalCountLabel)
        panel.add(JSeparator(SwingConstants.VERTICAL).apply {
            preferredSize = Dimension(1, 16)
        })
        panel.add(onlineCountLabel.apply { foreground = JBColor.GREEN })
        panel.add(offlineCountLabel.apply { foreground = JBColor.GRAY })
        
        return panel
    }
    
    private fun setupListeners() {
        // 连接按钮
        connectButton.addActionListener {
            if (service.isConnected.value) {
                scope.launch {
                    service.disconnect()
                    updateConnectionStatus(false)
                }
            } else {
                showConnectDialog()
            }
        }
        
        // 发现按钮
        discoverButton.addActionListener {
            scope.launch {
                service.startDiscovery()
            }
        }
        
        // 刷新按钮
        refreshButton.addActionListener {
            scope.launch {
                service.refreshDevices()
            }
        }
        
        // 设置按钮
        settingsButton.addActionListener {
            showConnectDialog()
        }
        
        // 设备选择
        deviceList.addListSelectionListener { e ->
            if (!e.valueIsAdjusting) {
                val selectedDevice = deviceList.selectedValue
                if (selectedDevice != null) {
                    detailPanel.showDevice(selectedDevice)
                } else {
                    detailPanel.showNoDevice()
                }
            }
        }
        
        // 搜索
        searchField.addDocumentListener(object : DocumentAdapter() {
            override fun textChanged(e: DocumentEvent) {
                filterDevices()
            }
        })
        
        // 类型过滤
        typeFilterCombo.addActionListener {
            filterDevices()
        }
        
        // 状态过滤
        statusFilterCombo.addActionListener {
            filterDevices()
        }
    }
    
    private fun observeDevices() {
        // 监听设备列表变化
        scope.launch {
            service.deviceRegistry.observeDevices().collectLatest { devices ->
                allDevices = devices
                SwingUtilities.invokeLater {
                    filterDevices()
                    updateStatistics()
                }
            }
        }
        
        // 监听连接状态
        scope.launch {
            service.isConnected.collectLatest { connected ->
                SwingUtilities.invokeLater {
                    updateConnectionStatus(connected)
                }
            }
        }
    }
    
    private fun filterDevices() {
        val searchText = searchField.text.lowercase()
        val typeFilter = typeFilterCombo.selectedIndex
        val statusFilter = statusFilterCombo.selectedIndex
        
        val filtered = allDevices.filter { device ->
            // 搜索匹配
            val matchesSearch = searchText.isEmpty() ||
                device.info.name.lowercase().contains(searchText) ||
                device.deviceId.lowercase().contains(searchText)
            
            // 类型匹配
            val matchesType = typeFilter == 0 || device.deviceType.ordinal == typeFilter - 1
            
            // 状态匹配
            val matchesStatus = statusFilter == 0 || device.status.value.ordinal == statusFilter - 1
            
            matchesSearch && matchesType && matchesStatus
        }
        
        // 排序
        val sorted = when (state.sortOrder) {
            DeviceSortOrder.BY_NAME -> filtered.sortedBy { it.info.name }
            DeviceSortOrder.BY_TYPE -> filtered.sortedBy { it.deviceType.ordinal }
            DeviceSortOrder.BY_STATUS -> filtered.sortedBy { it.status.value.ordinal }
            DeviceSortOrder.BY_LAST_SEEN -> filtered // TODO: 按最后连接时间排序
        }
        
        deviceListModel.clear()
        sorted.forEach { deviceListModel.addElement(it) }
    }
    
    private fun updateStatistics() {
        val total = allDevices.size
        val online = allDevices.count { it.status.value == DeviceStatus.ONLINE }
        val offline = total - online
        
        totalCountLabel.text = "总计: $total"
        onlineCountLabel.text = "在线: $online"
        offlineCountLabel.text = "离线: $offline"
    }
    
    private fun updateConnectionStatus(connected: Boolean) {
        if (connected) {
            statusLabel.text = "已连接 (${state.sidecarHost}:${state.sidecarPort})"
            statusLabel.foreground = JBColor.GREEN
            connectButton.text = "断开"
            discoverButton.isEnabled = true
            refreshButton.isEnabled = true
        } else {
            statusLabel.text = "未连接"
            statusLabel.foreground = JBColor.GRAY
            connectButton.text = "连接"
            discoverButton.isEnabled = false
            refreshButton.isEnabled = false
        }
    }
    
    private fun showConnectDialog() {
        ConnectDialog(project) { config ->
            scope.launch {
                val zenohMode = when (config.zenohMode) {
                    ZenohModeOption.PEER -> ZenohMode.ZENOH_MODE_PEER
                    ZenohModeOption.CLIENT -> ZenohMode.ZENOH_MODE_CLIENT
                    ZenohModeOption.ROUTER -> ZenohMode.ZENOH_MODE_ROUTER
                }
                
                val result = service.connect(config.host, config.port, zenohMode)
                
                SwingUtilities.invokeLater {
                    if (result.isSuccess) {
                        updateConnectionStatus(true)
                        // 自动开始设备发现
                        scope.launch {
                            service.startDiscovery()
                        }
                    } else {
                        JOptionPane.showMessageDialog(
                            this@DeviceHubPanel,
                            "连接失败: ${result.exceptionOrNull()?.message}",
                            "连接错误",
                            JOptionPane.ERROR_MESSAGE
                        )
                    }
                }
            }
        }.show()
    }
    
    private fun checkAutoConnect() {
        if (state.autoConnectOnStartup) {
            scope.launch {
                delay(1000) // 等待 IDE 初始化
                
                val zenohMode = when (state.zenohMode) {
                    ZenohModeOption.PEER -> ZenohMode.ZENOH_MODE_PEER
                    ZenohModeOption.CLIENT -> ZenohMode.ZENOH_MODE_CLIENT
                    ZenohModeOption.ROUTER -> ZenohMode.ZENOH_MODE_ROUTER
                }
                
                service.connect(state.sidecarHost, state.sidecarPort, zenohMode)
            }
        }
    }
    
    override fun dispose() {
        scope.cancel()
        detailPanel.dispose()
    }
}

/**
 * 设备列表单元格渲染器
 */
class DeviceListCellRenderer : ListCellRenderer<Device> {
    
    private val panel = JPanel(BorderLayout())
    private val iconLabel = JBLabel()
    private val nameLabel = JBLabel()
    private val statusLabel = JBLabel()
    private val typeLabel = JBLabel()
    
    init {
        panel.border = JBUI.Borders.empty(4, 8)
        
        val leftPanel = JPanel(BorderLayout()).apply {
            add(iconLabel, BorderLayout.WEST)
            add(nameLabel, BorderLayout.CENTER)
        }
        
        val rightPanel = JPanel(FlowLayout(FlowLayout.RIGHT)).apply {
            add(typeLabel)
            add(statusLabel)
        }
        
        panel.add(leftPanel, BorderLayout.WEST)
        panel.add(rightPanel, BorderLayout.EAST)
    }
    
    override fun getListCellRendererComponent(
        list: JList<out Device>,
        value: Device,
        index: Int,
        isSelected: Boolean,
        cellHasFocus: Boolean
    ): Component {
        nameLabel.text = value.info.name
        typeLabel.text = getTypeDisplayName(value.deviceType)
        statusLabel.text = getStatusIcon(value.status.value)
        statusLabel.foreground = getStatusColor(value.status.value)
        
        if (isSelected) {
            panel.background = list.selectionBackground
            panel.foreground = list.selectionForeground
        } else {
            panel.background = list.background
            panel.foreground = list.foreground
        }
        
        return panel
    }
    
    private fun getTypeDisplayName(type: DeviceType): String = when (type) {
        DeviceType.XR_HEADSET -> "XR"
        DeviceType.DRONE_UAV -> "无人机"
        DeviceType.ROBOT_ROS2 -> "机器人"
        DeviceType.MCU_SENSOR -> "传感器"
        DeviceType.ANDROID_DEVICE -> "Android"
        DeviceType.UNKNOWN -> "未知"
    }
    
    private fun getStatusIcon(status: DeviceStatus): String = when (status) {
        DeviceStatus.ONLINE -> "●"
        DeviceStatus.OFFLINE -> "○"
        DeviceStatus.CONNECTING -> "◐"
        DeviceStatus.BUSY -> "●"
        DeviceStatus.ERROR -> "●"
    }
    
    private fun getStatusColor(status: DeviceStatus): JBColor = when (status) {
        DeviceStatus.ONLINE -> JBColor.GREEN
        DeviceStatus.OFFLINE -> JBColor.GRAY
        DeviceStatus.CONNECTING -> JBColor.YELLOW
        DeviceStatus.BUSY -> JBColor.ORANGE
        DeviceStatus.ERROR -> JBColor.RED
    }
}
