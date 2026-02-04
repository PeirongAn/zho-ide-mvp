package com.ideabase.webview.ui

import com.ideabase.webview.service.WebViewService
import com.intellij.openapi.project.DumbAware
import com.intellij.openapi.project.Project
import com.intellij.openapi.wm.ToolWindow
import com.intellij.openapi.wm.ToolWindowFactory
import com.intellij.ui.components.JBLabel
import com.intellij.ui.content.ContentFactory
import com.intellij.ui.jcef.JBCefApp
import com.intellij.ui.jcef.JBCefBrowser
import com.intellij.util.ui.JBUI
import java.awt.BorderLayout
import javax.swing.JButton
import javax.swing.JPanel
import javax.swing.JTextField
import javax.swing.SwingConstants

/**
 * Coze Agent 工具窗口工厂
 */
class CozeAgentToolWindowFactory : ToolWindowFactory, DumbAware {
    
    companion object {
        // Coze Agent 默认 URL（可配置）
        private const val DEFAULT_COZE_URL = "https://www.coze.cn"
        private const val BROWSER_NAME = "coze-agent"
    }
    
    override fun createToolWindowContent(project: Project, toolWindow: ToolWindow) {
        val panel = if (JBCefApp.isSupported()) {
            CozeAgentPanel(project)
        } else {
            JcefNotSupportedPanel()
        }
        
        val content = ContentFactory.getInstance().createContent(panel, "", false)
        toolWindow.contentManager.addContent(content)
    }
    
    override fun shouldBeAvailable(project: Project): Boolean = true
}

/**
 * Coze Agent 主面板
 */
class CozeAgentPanel(private val project: Project) : JPanel(BorderLayout()) {
    
    private val webViewService = WebViewService.getInstance()
    private var browser: JBCefBrowser? = null
    
    private val urlField = JTextField("https://www.coze.cn")
    private val goButton = JButton("前往")
    private val refreshButton = JButton("刷新")
    private val backButton = JButton("←")
    private val forwardButton = JButton("→")
    
    init {
        setupUI()
        loadCozeAgent()
    }
    
    private fun setupUI() {
        // 顶部导航栏
        val toolbar = JPanel(BorderLayout()).apply {
            border = JBUI.Borders.empty(4)
            
            val navPanel = JPanel().apply {
                add(backButton)
                add(forwardButton)
                add(refreshButton)
            }
            add(navPanel, BorderLayout.WEST)
            
            val urlPanel = JPanel(BorderLayout()).apply {
                border = JBUI.Borders.emptyLeft(8)
                add(urlField, BorderLayout.CENTER)
                add(goButton, BorderLayout.EAST)
            }
            add(urlPanel, BorderLayout.CENTER)
        }
        add(toolbar, BorderLayout.NORTH)
        
        // 设置按钮事件
        goButton.addActionListener { navigateTo(urlField.text) }
        urlField.addActionListener { navigateTo(urlField.text) }
        refreshButton.addActionListener { browser?.cefBrowser?.reload() }
        backButton.addActionListener { browser?.cefBrowser?.goBack() }
        forwardButton.addActionListener { browser?.cefBrowser?.goForward() }
    }
    
    private fun loadCozeAgent() {
        browser = webViewService.getOrCreateBrowser("coze-agent", urlField.text)
        browser?.let { b ->
            add(b.component, BorderLayout.CENTER)
            
            // 监听 URL 变化
            b.jbCefClient.addDisplayHandler(object : org.cef.handler.CefDisplayHandlerAdapter() {
                override fun onAddressChange(cefBrowser: org.cef.browser.CefBrowser?, frame: org.cef.browser.CefFrame?, url: String?) {
                    url?.let { urlField.text = it }
                }
            }, b.cefBrowser)
            
            // 注册 JS 桥接
            registerJsBridge(b)
        }
    }
    
    private fun navigateTo(url: String) {
        var finalUrl = url.trim()
        if (!finalUrl.startsWith("http://") && !finalUrl.startsWith("https://")) {
            finalUrl = "https://$finalUrl"
        }
        browser?.loadURL(finalUrl)
    }
    
    private fun registerJsBridge(browser: JBCefBrowser) {
        // 注册 IdeaBase 桥接对象
        // JavaScript 可以通过 window.ideabase.xxx() 调用
        val bridgeScript = """
            window.ideabase = {
                // 获取 IDE 信息
                getIdeInfo: function() {
                    return {
                        name: 'IdeaBase IDE',
                        version: '0.1.0',
                        platform: 'IntelliJ'
                    };
                },
                
                // 发送消息到 IDE
                sendMessage: function(type, data) {
                    console.log('[IdeaBase] Message:', type, data);
                    // TODO: 通过 CefMessageRouter 发送到 Kotlin
                },
                
                // 订阅设备状态
                subscribeDeviceStatus: function(callback) {
                    window._ideabaseDeviceCallback = callback;
                }
            };
            
            console.log('[IdeaBase] Bridge initialized');
        """.trimIndent()
        
        browser.jbCefClient.addLoadHandler(object : org.cef.handler.CefLoadHandlerAdapter() {
            override fun onLoadEnd(cefBrowser: org.cef.browser.CefBrowser?, frame: org.cef.browser.CefFrame?, httpStatusCode: Int) {
                if (frame?.isMain == true) {
                    cefBrowser?.executeJavaScript(bridgeScript, "", 0)
                }
            }
        }, browser.cefBrowser)
    }
}

/**
 * JCEF 不支持时显示的面板
 */
class JcefNotSupportedPanel : JPanel(BorderLayout()) {
    init {
        val label = JBLabel(
            """
            <html>
            <center>
            <h2>WebView 不可用</h2>
            <p>当前 JDK 不支持 JCEF (Java Chromium Embedded Framework)</p>
            <p>请确保使用 <b>JetBrains Runtime (JBR) with JCEF</b></p>
            <br/>
            <p>解决方案：</p>
            <ol style="text-align:left">
            <li>打开 Help → Find Action → "Choose Boot Java Runtime for the IDE"</li>
            <li>选择带有 JCEF 的 JetBrains Runtime</li>
            <li>重启 IDE</li>
            </ol>
            </center>
            </html>
            """.trimIndent(),
            SwingConstants.CENTER
        )
        label.border = JBUI.Borders.empty(20)
        add(label, BorderLayout.CENTER)
    }
}
