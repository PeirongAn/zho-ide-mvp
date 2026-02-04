package com.ideabase.orchestration.engine

import com.ideabase.orchestration.model.FlowNode
import kotlinx.coroutines.delay

/**
 * 节点处理器接口
 */
interface NodeHandler {
    /**
     * 执行节点
     */
    suspend fun execute(node: FlowNode, context: ExecutionContext): NodeResult
    
    /**
     * 验证节点配置
     */
    fun validate(node: FlowNode): List<String> = emptyList()
}

/**
 * 触发器节点处理器
 */
class TriggerHandler : NodeHandler {
    override suspend fun execute(node: FlowNode, context: ExecutionContext): NodeResult {
        val triggerType = node.config.getString("triggerType", "manual")
        
        return when (triggerType) {
            "manual" -> NodeResult.Success(mapOf("triggered" to true))
            "device_event" -> {
                // 等待设备事件
                val deviceId = node.config.getString("deviceId")
                val eventType = node.config.getString("eventType")
                // TODO: 订阅设备事件
                NodeResult.Success(mapOf("deviceId" to deviceId, "eventType" to eventType))
            }
            "schedule" -> {
                // 定时触发
                NodeResult.Success(mapOf("triggered" to true))
            }
            else -> NodeResult.Failure("未知触发器类型: $triggerType")
        }
    }
}

/**
 * 动作节点处理器
 */
class ActionHandler : NodeHandler {
    override suspend fun execute(node: FlowNode, context: ExecutionContext): NodeResult {
        val actionType = node.config.getString("actionType", "device_command")
        
        return when (actionType) {
            "device_command" -> {
                val deviceId = node.config.getString("deviceId")
                val command = node.config.getString("command")
                
                if (deviceId.isEmpty() || command.isEmpty()) {
                    return NodeResult.Failure("设备 ID 或命令不能为空")
                }
                
                // TODO: 通过 DeviceHubService 发送命令
                NodeResult.Success(mapOf(
                    "deviceId" to deviceId,
                    "command" to command,
                    "result" to "executed"
                ))
            }
            "http_request" -> {
                val url = node.config.getString("url")
                val method = node.config.getString("method", "GET")
                
                // TODO: 执行 HTTP 请求
                NodeResult.Success(mapOf("url" to url, "method" to method))
            }
            "log" -> {
                val message = node.config.getString("message")
                println("[Orchestration] $message")
                NodeResult.Success(mapOf("logged" to true))
            }
            else -> NodeResult.Failure("未知动作类型: $actionType")
        }
    }
}

/**
 * 条件节点处理器
 */
class ConditionHandler : NodeHandler {
    override suspend fun execute(node: FlowNode, context: ExecutionContext): NodeResult {
        val expression = node.config.getString("expression")
        val leftValue = node.config.getString("leftValue")
        val operator = node.config.getString("operator", "==")
        val rightValue = node.config.getString("rightValue")
        
        // 解析变量
        val left = resolveValue(leftValue, context)
        val right = resolveValue(rightValue, context)
        
        val result = when (operator) {
            "==" -> left == right
            "!=" -> left != right
            ">" -> compareValues(left, right) > 0
            ">=" -> compareValues(left, right) >= 0
            "<" -> compareValues(left, right) < 0
            "<=" -> compareValues(left, right) <= 0
            "contains" -> left.toString().contains(right.toString())
            "startsWith" -> left.toString().startsWith(right.toString())
            "endsWith" -> left.toString().endsWith(right.toString())
            else -> false
        }
        
        return NodeResult.Success(mapOf(
            "result" to result,
            "branch" to if (result) "true" else "false"
        ))
    }
    
    private fun resolveValue(value: String, context: ExecutionContext): Any {
        return if (value.startsWith("\${") && value.endsWith("}")) {
            val varName = value.substring(2, value.length - 1)
            context.getVariable(varName) ?: value
        } else {
            value
        }
    }
    
    private fun compareValues(left: Any, right: Any): Int {
        return when {
            left is Number && right is Number -> left.toDouble().compareTo(right.toDouble())
            else -> left.toString().compareTo(right.toString())
        }
    }
}

/**
 * 并行节点处理器
 */
class ParallelHandler : NodeHandler {
    override suspend fun execute(node: FlowNode, context: ExecutionContext): NodeResult {
        // 并行节点本身只是标记，实际并行执行由引擎处理
        return NodeResult.Success(mapOf("parallel" to true))
    }
}

/**
 * 顺序节点处理器
 */
class SequenceHandler : NodeHandler {
    override suspend fun execute(node: FlowNode, context: ExecutionContext): NodeResult {
        // 顺序节点本身只是标记，实际顺序执行由引擎处理
        return NodeResult.Success(mapOf("sequence" to true))
    }
}

/**
 * 循环节点处理器
 */
class LoopHandler : NodeHandler {
    override suspend fun execute(node: FlowNode, context: ExecutionContext): NodeResult {
        val loopType = node.config.getString("loopType", "count")
        
        return when (loopType) {
            "count" -> {
                val count = node.config.getInt("count", 1)
                val currentIteration = (context.getVariable("${node.id}_iteration") as? Int) ?: 0
                
                if (currentIteration < count) {
                    context.setVariable("${node.id}_iteration", currentIteration + 1)
                    context.setVariable("loopIndex", currentIteration)
                    NodeResult.Success(mapOf("continue" to true, "index" to currentIteration))
                } else {
                    context.setVariable("${node.id}_iteration", 0)
                    NodeResult.Success(mapOf("continue" to false))
                }
            }
            "while" -> {
                val condition = node.config.getString("condition")
                // TODO: 评估条件表达式
                NodeResult.Success(mapOf("continue" to true))
            }
            "forEach" -> {
                val collection = node.config.getString("collection")
                // TODO: 遍历集合
                NodeResult.Success(mapOf("continue" to true))
            }
            else -> NodeResult.Failure("未知循环类型: $loopType")
        }
    }
}

/**
 * 延时节点处理器
 */
class DelayHandler : NodeHandler {
    override suspend fun execute(node: FlowNode, context: ExecutionContext): NodeResult {
        val delayMs = node.config.getLong("delayMs", 1000)
        
        delay(delayMs)
        
        return NodeResult.Success(mapOf("delayed" to delayMs))
    }
}

/**
 * 变量节点处理器
 */
class VariableHandler : NodeHandler {
    override suspend fun execute(node: FlowNode, context: ExecutionContext): NodeResult {
        val operation = node.config.getString("operation", "set")
        val varName = node.config.getString("variableName")
        val value = node.config.getString("value")
        
        when (operation) {
            "set" -> {
                context.setVariable(varName, value)
            }
            "get" -> {
                val currentValue = context.getVariable(varName)
                return NodeResult.Success(mapOf("value" to (currentValue ?: "")))
            }
            "increment" -> {
                val current = (context.getVariable(varName) as? Number)?.toInt() ?: 0
                context.setVariable(varName, current + 1)
            }
            "decrement" -> {
                val current = (context.getVariable(varName) as? Number)?.toInt() ?: 0
                context.setVariable(varName, current - 1)
            }
            "append" -> {
                val current = context.getVariableAsString(varName) ?: ""
                context.setVariable(varName, current + value)
            }
        }
        
        return NodeResult.Success(mapOf(
            "variable" to varName,
            "operation" to operation
        ))
    }
}

/**
 * 脚本节点处理器
 */
class ScriptHandler : NodeHandler {
    override suspend fun execute(node: FlowNode, context: ExecutionContext): NodeResult {
        val scriptType = node.config.getString("scriptType", "kotlin")
        val script = node.config.getString("script")
        
        return when (scriptType) {
            "kotlin" -> {
                // TODO: 使用 Kotlin Scripting 执行脚本
                NodeResult.Success(mapOf("executed" to true))
            }
            "javascript" -> {
                // TODO: 使用 GraalJS 执行 JavaScript
                NodeResult.Success(mapOf("executed" to true))
            }
            else -> NodeResult.Failure("不支持的脚本类型: $scriptType")
        }
    }
}
