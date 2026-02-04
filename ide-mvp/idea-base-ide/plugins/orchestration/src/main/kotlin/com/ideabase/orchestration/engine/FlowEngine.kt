package com.ideabase.orchestration.engine

import com.ideabase.orchestration.model.Connection
import com.ideabase.orchestration.model.FlowNode
import com.ideabase.orchestration.model.NodeConfig
import com.ideabase.orchestration.model.NodeType
import com.ideabase.orchestration.model.Flow as OrchestrationFlow
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.asSharedFlow
import java.util.concurrent.ConcurrentHashMap

/**
 * 流程执行引擎
 */
class FlowEngine {
    
    private val scope = CoroutineScope(Dispatchers.Default + SupervisorJob())
    private val nodeHandlers = mutableMapOf<NodeType, NodeHandler>()
    private val runningFlows = ConcurrentHashMap<String, FlowExecution>()
    
    private val _executionEvents = MutableSharedFlow<ExecutionEvent>()
    val executionEvents: SharedFlow<ExecutionEvent> = _executionEvents.asSharedFlow()
    
    init {
        // 注册默认节点处理器
        registerHandler(NodeType.TRIGGER, TriggerHandler())
        registerHandler(NodeType.ACTION, ActionHandler())
        registerHandler(NodeType.CONDITION, ConditionHandler())
        registerHandler(NodeType.PARALLEL, ParallelHandler())
        registerHandler(NodeType.SEQUENCE, SequenceHandler())
        registerHandler(NodeType.LOOP, LoopHandler())
        registerHandler(NodeType.DELAY, DelayHandler())
        registerHandler(NodeType.VARIABLE, VariableHandler())
        registerHandler(NodeType.SCRIPT, ScriptHandler())
    }
    
    /**
     * 注册节点处理器
     */
    fun registerHandler(type: NodeType, handler: NodeHandler) {
        nodeHandlers[type] = handler
    }
    
    /**
     * 执行流程
     */
    suspend fun execute(flow: OrchestrationFlow, context: ExecutionContext = ExecutionContext()): FlowExecution {
        val execution = FlowExecution(
            flowId = flow.id,
            flowName = flow.name,
            status = ExecutionStatus.RUNNING,
            startTime = System.currentTimeMillis()
        )
        
        runningFlows[execution.id] = execution
        
        emitEvent(ExecutionEvent.FlowStarted(execution.id, flow.id, flow.name))
        
        scope.launch {
            try {
                // 获取起始节点
                val startNodes = flow.getStartNodes()
                
                if (startNodes.isEmpty()) {
                    throw ExecutionException("流程没有起始节点")
                }
                
                // 并行执行所有起始节点
                val results = startNodes.map { node ->
                    async {
                        executeNode(flow, node, context, execution)
                    }
                }.awaitAll()
                
                // 检查执行结果
                val failed = results.any { it is NodeResult.Failure }
                
                execution.status = if (failed) ExecutionStatus.FAILED else ExecutionStatus.COMPLETED
                execution.endTime = System.currentTimeMillis()
                
                emitEvent(ExecutionEvent.FlowCompleted(execution.id, execution.status))
                
            } catch (e: CancellationException) {
                execution.status = ExecutionStatus.CANCELLED
                execution.endTime = System.currentTimeMillis()
                emitEvent(ExecutionEvent.FlowCancelled(execution.id))
                
            } catch (e: Exception) {
                execution.status = ExecutionStatus.FAILED
                execution.error = e.message
                execution.endTime = System.currentTimeMillis()
                emitEvent(ExecutionEvent.FlowFailed(execution.id, e.message ?: "Unknown error"))
                
            } finally {
                runningFlows.remove(execution.id)
            }
        }
        
        return execution
    }
    
    /**
     * 执行单个节点
     */
    private suspend fun executeNode(
        flow: OrchestrationFlow,
        node: FlowNode,
        context: ExecutionContext,
        execution: FlowExecution
    ): NodeResult {
        val handler = nodeHandlers[node.type]
            ?: return NodeResult.Failure("未知节点类型: ${node.type}")
        
        emitEvent(ExecutionEvent.NodeStarted(execution.id, node.id, node.name))
        
        return try {
            val result = handler.execute(node, context)
            
            when (result) {
                is NodeResult.Success -> {
                    emitEvent(ExecutionEvent.NodeCompleted(execution.id, node.id))
                    
                    // 执行下游节点
                    val downstreamNodes = flow.getDownstreamNodes(node.id)
                    for (downstream in downstreamNodes) {
                        // 对于条件节点，根据结果选择分支
                        if (node.type == NodeType.CONDITION) {
                            val branchPort = result.data["branch"] as? String ?: "true"
                            val connection = flow.connections.find { 
                                it.fromNodeId == node.id && 
                                it.toNodeId == downstream.id &&
                                it.fromPort == branchPort
                            }
                            if (connection != null) {
                                executeNode(flow, downstream, context, execution)
                            }
                        } else {
                            executeNode(flow, downstream, context, execution)
                        }
                    }
                }
                is NodeResult.Failure -> {
                    emitEvent(ExecutionEvent.NodeFailed(execution.id, node.id, result.error))
                }
                is NodeResult.Skipped -> {
                    emitEvent(ExecutionEvent.NodeSkipped(execution.id, node.id))
                }
            }
            
            result
            
        } catch (e: Exception) {
            val error = e.message ?: "Unknown error"
            emitEvent(ExecutionEvent.NodeFailed(execution.id, node.id, error))
            NodeResult.Failure(error)
        }
    }
    
    /**
     * 停止流程执行
     */
    fun stop(executionId: String) {
        runningFlows[executionId]?.let { execution ->
            execution.status = ExecutionStatus.CANCELLED
            scope.coroutineContext.cancelChildren()
        }
    }
    
    /**
     * 停止所有流程
     */
    fun stopAll() {
        scope.coroutineContext.cancelChildren()
        runningFlows.values.forEach { it.status = ExecutionStatus.CANCELLED }
        runningFlows.clear()
    }
    
    /**
     * 获取运行中的流程
     */
    fun getRunningFlows(): List<FlowExecution> = runningFlows.values.toList()
    
    /**
     * 检查流程是否在运行
     */
    fun isRunning(flowId: String): Boolean =
        runningFlows.values.any { it.flowId == flowId && it.status == ExecutionStatus.RUNNING }
    
    private suspend fun emitEvent(event: ExecutionEvent) {
        _executionEvents.emit(event)
    }
    
    fun dispose() {
        scope.cancel()
    }
}

/**
 * 流程执行实例
 */
data class FlowExecution(
    val id: String = java.util.UUID.randomUUID().toString(),
    val flowId: String,
    val flowName: String,
    var status: ExecutionStatus = ExecutionStatus.PENDING,
    val startTime: Long = System.currentTimeMillis(),
    var endTime: Long? = null,
    var error: String? = null
) {
    val duration: Long?
        get() = endTime?.let { it - startTime }
}

/**
 * 执行状态
 */
enum class ExecutionStatus {
    PENDING,
    RUNNING,
    COMPLETED,
    FAILED,
    CANCELLED
}

/**
 * 执行上下文
 */
class ExecutionContext {
    private val variables = mutableMapOf<String, Any>()
    private val nodeOutputs = mutableMapOf<String, Map<String, Any>>()
    
    fun setVariable(name: String, value: Any) {
        variables[name] = value
    }
    
    fun getVariable(name: String): Any? = variables[name]
    
    fun getVariableAsString(name: String): String? = variables[name]?.toString()
    
    fun setNodeOutput(nodeId: String, output: Map<String, Any>) {
        nodeOutputs[nodeId] = output
    }
    
    fun getNodeOutput(nodeId: String): Map<String, Any>? = nodeOutputs[nodeId]
    
    fun getAllVariables(): Map<String, Any> = variables.toMap()
}

/**
 * 节点执行结果
 */
sealed class NodeResult {
    data class Success(val data: Map<String, Any> = emptyMap()) : NodeResult()
    data class Failure(val error: String) : NodeResult()
    data object Skipped : NodeResult()
}

/**
 * 执行事件
 */
sealed class ExecutionEvent {
    abstract val executionId: String
    
    data class FlowStarted(override val executionId: String, val flowId: String, val flowName: String) : ExecutionEvent()
    data class FlowCompleted(override val executionId: String, val status: ExecutionStatus) : ExecutionEvent()
    data class FlowFailed(override val executionId: String, val error: String) : ExecutionEvent()
    data class FlowCancelled(override val executionId: String) : ExecutionEvent()
    
    data class NodeStarted(override val executionId: String, val nodeId: String, val nodeName: String) : ExecutionEvent()
    data class NodeCompleted(override val executionId: String, val nodeId: String) : ExecutionEvent()
    data class NodeFailed(override val executionId: String, val nodeId: String, val error: String) : ExecutionEvent()
    data class NodeSkipped(override val executionId: String, val nodeId: String) : ExecutionEvent()
}

/**
 * 执行异常
 */
class ExecutionException(message: String) : Exception(message)
