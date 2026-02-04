package com.ideabase.topology.ui

import com.ideabase.topology.model.NodeType
import com.ideabase.topology.model.TopologyNode
import com.intellij.openapi.ui.ComboBox
import com.intellij.ui.components.JBLabel
import com.intellij.ui.components.JBScrollPane
import com.intellij.ui.components.JBTextArea
import com.intellij.ui.components.JBTextField
import com.intellij.util.ui.JBUI
import java.awt.BorderLayout
import java.awt.GridBagConstraints
import java.awt.GridBagLayout
import javax.swing.*

/**
 * 节点属性面板 - 用于查看和编辑拓扑节点属性
 */
class NodePropertiesPanel : JPanel(BorderLayout()) {
    
    private var currentNode: TopologyNode? = null
    
    // 基本信息
    private val idField = JBTextField().apply { isEditable = false }
    private val nameField = JBTextField()
    private val typeCombo = ComboBox(NodeType.values())
    
    // 设备信息
    private val deviceIdField = JBTextField()
    private val deviceTypeField = JBTextField()
    
    // 位置信息
    private val posXField = JBTextField()
    private val posYField = JBTextField()
    
    // 元数据
    private val metadataArea = JBTextArea(5, 20)
    
    // 变更监听器
    private val changeListeners = mutableListOf<(TopologyNode) -> Unit>()
    
    init {
        border = JBUI.Borders.empty(10)
        
        val formPanel = createFormPanel()
        add(JBScrollPane(formPanel), BorderLayout.CENTER)
        
        // 添加字段监听器
        setupListeners()
        
        // 初始状态
        setEnabled(false)
    }
    
    private fun createFormPanel(): JPanel {
        val panel = JPanel(GridBagLayout())
        val gbc = GridBagConstraints().apply {
            fill = GridBagConstraints.HORIZONTAL
            insets = JBUI.insets(4)
            anchor = GridBagConstraints.WEST
        }
        
        var row = 0
        
        // 标题
        gbc.gridx = 0
        gbc.gridy = row
        gbc.gridwidth = 2
        gbc.weightx = 1.0
        panel.add(JBLabel("节点属性").apply {
            font = font.deriveFont(14f)
            border = JBUI.Borders.emptyBottom(10)
        }, gbc)
        row++
        
        // ID
        gbc.gridwidth = 1
        gbc.weightx = 0.0
        gbc.gridx = 0
        gbc.gridy = row
        panel.add(JBLabel("ID:"), gbc)
        gbc.gridx = 1
        gbc.weightx = 1.0
        panel.add(idField, gbc)
        row++
        
        // 名称
        gbc.gridx = 0
        gbc.gridy = row
        gbc.weightx = 0.0
        panel.add(JBLabel("名称:"), gbc)
        gbc.gridx = 1
        gbc.weightx = 1.0
        panel.add(nameField, gbc)
        row++
        
        // 类型
        gbc.gridx = 0
        gbc.gridy = row
        gbc.weightx = 0.0
        panel.add(JBLabel("类型:"), gbc)
        gbc.gridx = 1
        gbc.weightx = 1.0
        panel.add(typeCombo, gbc)
        row++
        
        // 分隔符
        gbc.gridx = 0
        gbc.gridy = row
        gbc.gridwidth = 2
        panel.add(JSeparator(), gbc)
        row++
        
        // 设备 ID
        gbc.gridwidth = 1
        gbc.gridx = 0
        gbc.gridy = row
        gbc.weightx = 0.0
        panel.add(JBLabel("设备 ID:"), gbc)
        gbc.gridx = 1
        gbc.weightx = 1.0
        panel.add(deviceIdField, gbc)
        row++
        
        // 设备类型
        gbc.gridx = 0
        gbc.gridy = row
        gbc.weightx = 0.0
        panel.add(JBLabel("设备类型:"), gbc)
        gbc.gridx = 1
        gbc.weightx = 1.0
        panel.add(deviceTypeField, gbc)
        row++
        
        // 分隔符
        gbc.gridx = 0
        gbc.gridy = row
        gbc.gridwidth = 2
        panel.add(JSeparator(), gbc)
        row++
        
        // 位置 X
        gbc.gridwidth = 1
        gbc.gridx = 0
        gbc.gridy = row
        gbc.weightx = 0.0
        panel.add(JBLabel("X:"), gbc)
        gbc.gridx = 1
        gbc.weightx = 1.0
        panel.add(posXField, gbc)
        row++
        
        // 位置 Y
        gbc.gridx = 0
        gbc.gridy = row
        gbc.weightx = 0.0
        panel.add(JBLabel("Y:"), gbc)
        gbc.gridx = 1
        gbc.weightx = 1.0
        panel.add(posYField, gbc)
        row++
        
        // 分隔符
        gbc.gridx = 0
        gbc.gridy = row
        gbc.gridwidth = 2
        panel.add(JSeparator(), gbc)
        row++
        
        // 元数据
        gbc.gridx = 0
        gbc.gridy = row
        gbc.gridwidth = 2
        gbc.weightx = 0.0
        panel.add(JBLabel("元数据 (JSON):"), gbc)
        row++
        
        gbc.gridy = row
        gbc.weighty = 1.0
        gbc.fill = GridBagConstraints.BOTH
        panel.add(JBScrollPane(metadataArea), gbc)
        row++
        
        // 按钮面板
        gbc.gridy = row
        gbc.weighty = 0.0
        gbc.fill = GridBagConstraints.HORIZONTAL
        val buttonPanel = JPanel().apply {
            add(JButton("应用").apply {
                addActionListener { applyChanges() }
            })
            add(JButton("重置").apply {
                addActionListener { resetFields() }
            })
        }
        panel.add(buttonPanel, gbc)
        
        return panel
    }
    
    private fun setupListeners() {
        // 名称变更时实时更新
        nameField.document.addDocumentListener(object : javax.swing.event.DocumentListener {
            override fun insertUpdate(e: javax.swing.event.DocumentEvent?) = onFieldChanged()
            override fun removeUpdate(e: javax.swing.event.DocumentEvent?) = onFieldChanged()
            override fun changedUpdate(e: javax.swing.event.DocumentEvent?) = onFieldChanged()
        })
    }
    
    private fun onFieldChanged() {
        // 可以在这里添加实时验证逻辑
    }
    
    /**
     * 设置当前节点
     */
    fun setNode(node: TopologyNode?) {
        currentNode = node
        
        if (node != null) {
            idField.text = node.id
            nameField.text = node.name
            typeCombo.selectedItem = node.type
            deviceIdField.text = node.deviceId ?: ""
            deviceTypeField.text = node.deviceTypeStr ?: ""
            posXField.text = node.position.x.toString()
            posYField.text = node.position.y.toString()
            
            // 元数据转 JSON
            val metadataJson = node.metadata.entries.joinToString(",\n") { (k, v) ->
                "  \"$k\": \"$v\""
            }
            metadataArea.text = if (metadataJson.isNotEmpty()) "{\n$metadataJson\n}" else "{}"
            
            setEnabled(true)
        } else {
            clearFields()
            setEnabled(false)
        }
    }
    
    private fun clearFields() {
        idField.text = ""
        nameField.text = ""
        typeCombo.selectedIndex = 0
        deviceIdField.text = ""
        deviceTypeField.text = ""
        posXField.text = ""
        posYField.text = ""
        metadataArea.text = ""
    }
    
    private fun resetFields() {
        setNode(currentNode)
    }
    
    private fun applyChanges() {
        val node = currentNode ?: return
        
        // 更新节点属性（注意：由于 data class 的不可变性，这里需要通过特殊方式更新）
        // 这里我们通过监听器通知外部进行更新
        
        // 解析位置
        val x = posXField.text.toDoubleOrNull() ?: node.position.x
        val y = posYField.text.toDoubleOrNull() ?: node.position.y
        node.position = java.awt.geom.Point2D.Double(x, y)
        
        // 创建更新后的节点
        val updatedNode = node.copy(
            name = nameField.text,
            type = typeCombo.selectedItem as NodeType,
            deviceId = deviceIdField.text.takeIf { it.isNotEmpty() },
            deviceTypeStr = deviceTypeField.text.takeIf { it.isNotEmpty() }
        )
        
        // 通知监听器
        changeListeners.forEach { it(updatedNode) }
    }
    
    override fun setEnabled(enabled: Boolean) {
        super.setEnabled(enabled)
        nameField.isEnabled = enabled
        typeCombo.isEnabled = enabled
        deviceIdField.isEnabled = enabled
        deviceTypeField.isEnabled = enabled
        posXField.isEnabled = enabled
        posYField.isEnabled = enabled
        metadataArea.isEnabled = enabled
    }
    
    /**
     * 添加变更监听器
     */
    fun addChangeListener(listener: (TopologyNode) -> Unit) {
        changeListeners.add(listener)
    }
}
