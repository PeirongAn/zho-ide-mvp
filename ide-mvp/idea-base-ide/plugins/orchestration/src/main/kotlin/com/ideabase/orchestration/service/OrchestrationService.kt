package com.ideabase.orchestration.service

import com.ideabase.orchestration.engine.FlowEngine
import com.ideabase.orchestration.engine.FlowExecution
import com.ideabase.orchestration.engine.ExecutionContext
import com.ideabase.orchestration.engine.ExecutionEvent
import com.ideabase.orchestration.model.Flow as OrchestrationFlow
import com.intellij.openapi.Disposable
import com.intellij.openapi.application.ApplicationManager
import com.intellij.openapi.components.Service
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import java.io.File

/**
 * 编排服务
 */
@Service(Service.Level.APP)
class OrchestrationService : Disposable {
    
    private val engine = FlowEngine()
    private val flows = mutableMapOf<String, OrchestrationFlow>()
    
    private val json = Json {
        prettyPrint = true
        ignoreUnknownKeys = true
        encodeDefaults = true
    }
    
    /**
     * 执行事件流
     */
    val executionEvents: SharedFlow<ExecutionEvent> = engine.executionEvents
    
    /**
     * 注册流程
     */
    fun registerFlow(flow: OrchestrationFlow) {
        flows[flow.id] = flow
    }
    
    /**
     * 获取流程
     */
    fun getFlow(flowId: String): OrchestrationFlow? = flows[flowId]
    
    /**
     * 获取所有流程
     */
    fun getAllFlows(): List<OrchestrationFlow> = flows.values.toList()
    
    /**
     * 移除流程
     */
    fun removeFlow(flowId: String) {
        flows.remove(flowId)
    }
    
    /**
     * 执行流程
     */
    suspend fun executeFlow(flowId: String, context: ExecutionContext = ExecutionContext()): FlowExecution? {
        val flow = flows[flowId] ?: return null
        return engine.execute(flow, context)
    }
    
    /**
     * 执行流程
     */
    suspend fun executeFlow(flow: OrchestrationFlow, context: ExecutionContext = ExecutionContext()): FlowExecution {
        return engine.execute(flow, context)
    }
    
    /**
     * 停止流程执行
     */
    fun stopExecution(executionId: String) {
        engine.stop(executionId)
    }
    
    /**
     * 停止所有流程
     */
    fun stopAll() {
        engine.stopAll()
    }
    
    /**
     * 获取运行中的流程
     */
    fun getRunningExecutions(): List<FlowExecution> = engine.getRunningFlows()
    
    /**
     * 检查流程是否在运行
     */
    fun isFlowRunning(flowId: String): Boolean = engine.isRunning(flowId)
    
    /**
     * 保存流程到文件
     */
    fun saveFlow(flow: OrchestrationFlow, file: File) {
        val content = json.encodeToString(flow)
        file.writeText(content)
    }
    
    /**
     * 从文件加载流程
     */
    fun loadFlow(file: File): OrchestrationFlow? {
        return try {
            val content = file.readText()
            val flow = json.decodeFromString<OrchestrationFlow>(content)
            registerFlow(flow)
            flow
        } catch (e: Exception) {
            null
        }
    }
    
    /**
     * 验证流程
     */
    fun validateFlow(flow: OrchestrationFlow): List<String> {
        val errors = mutableListOf<String>()
        
        if (flow.name.isBlank()) {
            errors.add("流程名称不能为空")
        }
        
        if (flow.nodes.isEmpty()) {
            errors.add("流程至少需要一个节点")
        }
        
        val startNodes = flow.getStartNodes()
        if (startNodes.isEmpty()) {
            errors.add("流程需要至少一个触发器节点")
        }
        
        // 检查孤立节点
        val connectedNodeIds = mutableSetOf<String>()
        flow.connections.forEach { conn ->
            connectedNodeIds.add(conn.fromNodeId)
            connectedNodeIds.add(conn.toNodeId)
        }
        
        val orphanNodes = flow.nodes.filter { node ->
            node.id !in connectedNodeIds && flow.nodes.size > 1 
        }
        
        if (orphanNodes.isNotEmpty()) {
            errors.add("存在孤立节点: ${orphanNodes.map { it.name }}")
        }
        
        return errors
    }
    
    override fun dispose() {
        engine.dispose()
    }
    
    companion object {
        fun getInstance(): OrchestrationService =
            ApplicationManager.getApplication().getService(OrchestrationService::class.java)
    }
}
