package com.ideabase.webview.extension

import com.intellij.openapi.extensions.ExtensionPointName
import javax.swing.Icon

/**
 * WebView 面板提供者扩展点
 * 
 * 允许其他插件注册自定义的 WebView 面板
 */
interface WebViewPanelProvider {
    
    /**
     * 面板唯一标识
     */
    val id: String
    
    /**
     * 面板显示名称
     */
    val displayName: String
    
    /**
     * 面板图标
     */
    val icon: Icon?
    
    /**
     * 默认 URL
     */
    val defaultUrl: String
    
    /**
     * 面板描述
     */
    val description: String
    
    /**
     * 是否在工具窗口中显示
     */
    val showInToolWindow: Boolean
        get() = true
    
    /**
     * 初始化 WebView（可选的自定义初始化逻辑）
     */
    fun onWebViewCreated(webViewContext: WebViewContext) {}
    
    /**
     * 页面加载完成回调
     */
    fun onPageLoaded(webViewContext: WebViewContext, url: String) {}
    
    companion object {
        val EP_NAME: ExtensionPointName<WebViewPanelProvider> =
            ExtensionPointName.create("com.ideabase.coze-webview.webViewPanelProvider")
        
        fun getProviders(): List<WebViewPanelProvider> = EP_NAME.extensionList
        
        fun getProvider(id: String): WebViewPanelProvider? = 
            EP_NAME.extensionList.find { it.id == id }
    }
}

/**
 * WebView 上下文
 */
interface WebViewContext {
    /**
     * 加载 URL
     */
    fun loadUrl(url: String)
    
    /**
     * 执行 JavaScript
     */
    fun executeJavaScript(script: String)
    
    /**
     * 注册 JavaScript 函数
     */
    fun registerJsFunction(name: String, handler: (String) -> String?)
    
    /**
     * 刷新页面
     */
    fun refresh()
    
    /**
     * 获取当前 URL
     */
    val currentUrl: String?
}
