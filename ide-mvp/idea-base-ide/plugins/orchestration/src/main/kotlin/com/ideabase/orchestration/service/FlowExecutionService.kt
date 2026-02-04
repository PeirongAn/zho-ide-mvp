package com.ideabase.orchestration.service

import com.ideabase.orchestration.engine.ExecutionContext
import com.ideabase.orchestration.engine.ExecutionEvent
import com.ideabase.orchestration.engine.ExecutionStatus
import com.ideabase.orchestration.engine.FlowExecution
import com.ideabase.orchestration.model.Flow as OrchestrationFlow
import com.intellij.openapi.Disposable
import com.intellij.openapi.components.Service
import com.intellij.openapi.project.Project
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update

/**
 * 项目级流程执行服务
 */
@Service(Service.Level.PROJECT)
class FlowExecutionService(private val project: Project) : Disposable {
    
    private val scope = CoroutineScope(Dispatchers.Default + SupervisorJob())
    private val orchestrationService = OrchestrationService.getInstance()
    
    private val _currentExecution = MutableStateFlow<FlowExecution?>(null)
    val currentExecution: StateFlow<FlowExecution?> = _currentExecution.asStateFlow()
    
    private val _executionHistory = MutableStateFlow<List<FlowExecution>>(emptyList())
    val executionHistory: StateFlow<List<FlowExecution>> = _executionHistory.asStateFlow()
    
    private val _nodeStates = MutableStateFlow<Map<String, NodeState>>(emptyMap())
    val nodeStates: StateFlow<Map<String, NodeState>> = _nodeStates.asStateFlow()
    
    init {
        // 监听执行事件
        scope.launch {
            orchestrationService.executionEvents.collect { event ->
                handleExecutionEvent(event)
            }
        }
    }
    
    /**
     * 执行流程
     */
    suspend fun execute(flow: OrchestrationFlow, variables: Map<String, Any> = emptyMap()): FlowExecution {
        val context = ExecutionContext()
        variables.forEach { (key, value) ->
            context.setVariable(key, value)
        }
        
        // 重置节点状态
        _nodeStates.value = flow.nodes.associate { 
            it.id to NodeState(it.id, it.name, NodeExecutionStatus.PENDING)
        }
        
        val execution = orchestrationService.executeFlow(flow, context)
        _currentExecution.value = execution
        
        return execution
    }
    
    /**
     * 停止当前执行
     */
    fun stopCurrent() {
        _currentExecution.value?.let { execution ->
            orchestrationService.stopExecution(execution.id)
        }
    }
    
    /**
     * 获取节点状态
     */
    fun getNodeState(nodeId: String): NodeState? = _nodeStates.value[nodeId]
    
    private fun handleExecutionEvent(event: ExecutionEvent) {
        when (event) {
            is ExecutionEvent.FlowStarted -> {
                // 更新所有节点为等待状态
            }
            
            is ExecutionEvent.FlowCompleted -> {
                updateExecutionInHistory(event.executionId, event.status)
                if (_currentExecution.value?.id == event.executionId) {
                    _currentExecution.value = _currentExecution.value?.copy(
                        status = event.status,
                        endTime = System.currentTimeMillis()
                    )
                }
            }
            
            is ExecutionEvent.FlowFailed -> {
                updateExecutionInHistory(event.executionId, ExecutionStatus.FAILED)
            }
            
            is ExecutionEvent.FlowCancelled -> {
                updateExecutionInHistory(event.executionId, ExecutionStatus.CANCELLED)
            }
            
            is ExecutionEvent.NodeStarted -> {
                updateNodeState(event.nodeId) { 
                    it.copy(status = NodeExecutionStatus.RUNNING, startTime = System.currentTimeMillis())
                }
            }
            
            is ExecutionEvent.NodeCompleted -> {
                updateNodeState(event.nodeId) { 
                    it.copy(status = NodeExecutionStatus.COMPLETED, endTime = System.currentTimeMillis())
                }
            }
            
            is ExecutionEvent.NodeFailed -> {
                updateNodeState(event.nodeId) { 
                    it.copy(
                        status = NodeExecutionStatus.FAILED, 
                        endTime = System.currentTimeMillis(),
                        error = event.error
                    )
                }
            }
            
            is ExecutionEvent.NodeSkipped -> {
                updateNodeState(event.nodeId) { 
                    it.copy(status = NodeExecutionStatus.SKIPPED)
                }
            }
        }
    }
    
    private fun updateNodeState(nodeId: String, update: (NodeState) -> NodeState) {
        _nodeStates.update { states ->
            states[nodeId]?.let { current ->
                states + (nodeId to update(current))
            } ?: states
        }
    }
    
    private fun updateExecutionInHistory(executionId: String, status: ExecutionStatus) {
        _currentExecution.value?.let { execution ->
            if (execution.id == executionId) {
                val updatedExecution = execution.copy(
                    status = status,
                    endTime = System.currentTimeMillis()
                )
                
                _executionHistory.update { history ->
                    listOf(updatedExecution) + history.take(99)
                }
            }
        }
    }
    
    override fun dispose() {
        scope.cancel()
    }
    
    companion object {
        fun getInstance(project: Project): FlowExecutionService =
            project.getService(FlowExecutionService::class.java)
    }
}

/**
 * 节点状态
 */
data class NodeState(
    val nodeId: String,
    val nodeName: String,
    val status: NodeExecutionStatus,
    val startTime: Long? = null,
    val endTime: Long? = null,
    val error: String? = null
) {
    val duration: Long?
        get() = if (startTime != null && endTime != null) endTime - startTime else null
}

/**
 * 节点执行状态
 */
enum class NodeExecutionStatus {
    PENDING,
    RUNNING,
    COMPLETED,
    FAILED,
    SKIPPED
}
