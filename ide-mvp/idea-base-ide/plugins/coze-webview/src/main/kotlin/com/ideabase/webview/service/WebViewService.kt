package com.ideabase.webview.service

import com.intellij.openapi.Disposable
import com.intellij.openapi.application.ApplicationManager
import com.intellij.openapi.components.Service
import com.intellij.ui.jcef.JBCefApp
import com.intellij.ui.jcef.JBCefBrowser
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import java.util.concurrent.ConcurrentHashMap

/**
 * WebView 服务接口
 */
interface WebViewService : Disposable {
    
    /**
     * 检查 JCEF 是否可用
     */
    val isJcefSupported: Boolean
    
    /**
     * 创建 WebView 浏览器实例
     */
    fun createBrowser(url: String): JBCefBrowser?
    
    /**
     * 获取或创建命名的 WebView 实例
     */
    fun getOrCreateBrowser(name: String, url: String): JBCefBrowser?
    
    /**
     * 关闭指定的 WebView
     */
    fun closeBrowser(name: String)
    
    /**
     * 执行 JavaScript
     */
    fun executeJavaScript(browserName: String, script: String)
    
    /**
     * 注册 JavaScript 回调处理器
     */
    fun registerJsHandler(browserName: String, handlerName: String, handler: (String) -> String?)
    
    /**
     * 获取所有活跃的 WebView 名称
     */
    val activeBrowsers: StateFlow<Set<String>>
    
    companion object {
        fun getInstance(): WebViewService =
            ApplicationManager.getApplication().getService(WebViewService::class.java)
    }
}

/**
 * WebView 服务实现
 */
@Service(Service.Level.APP)
class WebViewServiceImpl : WebViewService {
    
    private val browsers = ConcurrentHashMap<String, JBCefBrowser>()
    private val _activeBrowsers = MutableStateFlow<Set<String>>(emptySet())
    override val activeBrowsers: StateFlow<Set<String>> = _activeBrowsers.asStateFlow()
    
    override val isJcefSupported: Boolean
        get() = JBCefApp.isSupported()
    
    override fun createBrowser(url: String): JBCefBrowser? {
        if (!isJcefSupported) {
            return null
        }
        return JBCefBrowser(url)
    }
    
    override fun getOrCreateBrowser(name: String, url: String): JBCefBrowser? {
        if (!isJcefSupported) {
            return null
        }
        
        return browsers.getOrPut(name) {
            val browser = JBCefBrowser(url)
            updateActiveBrowsers()
            browser
        }
    }
    
    override fun closeBrowser(name: String) {
        browsers.remove(name)?.dispose()
        updateActiveBrowsers()
    }
    
    override fun executeJavaScript(browserName: String, script: String) {
        browsers[browserName]?.cefBrowser?.executeJavaScript(script, "", 0)
    }
    
    override fun registerJsHandler(browserName: String, handlerName: String, handler: (String) -> String?) {
        val browser = browsers[browserName] ?: return
        
        // 使用 CefMessageRouter 注册 JS 回调
        // 这允许 JavaScript 调用: window.cefQuery({request: 'data', onSuccess: ..., onFailure: ...})
        browser.jbCefClient.addLoadHandler(object : org.cef.handler.CefLoadHandlerAdapter() {
            override fun onLoadEnd(cefBrowser: org.cef.browser.CefBrowser?, frame: org.cef.browser.CefFrame?, httpStatusCode: Int) {
                // 注入 JavaScript 桥接代码
                val bridgeScript = """
                    window.$handlerName = function(data) {
                        return new Promise((resolve, reject) => {
                            window.cefQuery({
                                request: JSON.stringify({handler: '$handlerName', data: data}),
                                onSuccess: function(response) { resolve(JSON.parse(response)); },
                                onFailure: function(errorCode, errorMessage) { reject(new Error(errorMessage)); }
                            });
                        });
                    };
                """.trimIndent()
                cefBrowser?.executeJavaScript(bridgeScript, "", 0)
            }
        }, browser.cefBrowser)
    }
    
    override fun dispose() {
        browsers.values.forEach { it.dispose() }
        browsers.clear()
        updateActiveBrowsers()
    }
    
    private fun updateActiveBrowsers() {
        _activeBrowsers.value = browsers.keys.toSet()
    }
}
