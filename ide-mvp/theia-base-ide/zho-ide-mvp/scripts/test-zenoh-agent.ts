/**
 * 验证脚本：Zenoh path_planning 指令通过 AgentCore 处理
 *
 * 模拟 Zenoh 消息 → AgentRequest → AgentCore.process() → 验证结果
 *
 * 运行方式: npx ts-node scripts/test-zenoh-agent.ts
 */

async function main() {
    console.log('=== Zenoh → AgentCore 验证 ===\n');

    const { AgentCore } = await import('../packages/zho-core/src/node/agent-core');
    const { CozeLlmAdapter } = await import('../packages/zho-core/src/node/coze-llm-adapter');
    const { ToolRegistry } = await import('../packages/zho-core/src/node/tool-registry');
    const { DAGExecutor } = await import('../packages/zho-core/src/node/dag-executor');
    const { WorkflowGenerator } = await import('../packages/zho-core/src/node/workflow-generator');
    const { createAgentRequest } = await import('../packages/zho-core/src/common/agent-protocol');

    const mockCozeClient = {
        getConfig: () => ({ agentLlmWorkflowId: '', pathPlanningWorkflowId: '7610608537433014272' }),
        runWorkflow: async () => ({ code: 0, msg: 'ok', data: { execute_id: '', output: '{}', execute_status: 'Success' } }),
        isAvailable: async () => false,
    };

    const llm = new CozeLlmAdapter(mockCozeClient as any);
    const toolRegistry = new ToolRegistry();
    toolRegistry.registerBuiltins();

    let pathPlanCalled = false;
    toolRegistry.get('path_plan')!.execute = async (params) => {
        pathPlanCalled = true;
        console.log(`  [Tool] path_plan called with entityId=${params.entityId}`);
        return { status: 'success', waypoints: [{ x: 0, y: 0, z: 0 }, { x: 100, y: 0, z: 200 }] };
    };

    const dagExecutor = new DAGExecutor(llm, toolRegistry);
    const workflowGenerator = new WorkflowGenerator(llm, toolRegistry);

    const agent = new AgentCore({
        llm,
        toolRegistry,
        dagExecutor,
        workflowGenerator,
    });

    agent.registerWorkflow({
        id: 'wf_path_planning',
        name: '路径规划',
        description: '路径规划工作流',
        actions: ['path_plan', 'path_planning'],
        keywords: ['路径', '规划'],
        cozeWorkflowId: '7610608537433014272',
    });

    // Simulate Zenoh path_planning message arriving
    console.log('--- Simulating Zenoh path_planning message ---');

    const zenohData = {
        entityId: 'robot-001',
        startPos: { x: 0, y: 0, z: 0 },
        endPos: { x: 500, y: 0, z: 800 },
        entityType: 'robot',
    };

    const request = createAgentRequest('zenoh', {
        structuredIntent: {
            action: 'path_planning',
            params: zenohData,
            entityId: zenohData.entityId,
        },
    });

    console.log(`  AgentRequest: id=${request.id}, source=${request.source}`);
    console.log(`  Intent: action=${request.structuredIntent?.action}`);

    const events: string[] = [];
    agent.onAgentEvent(e => {
        events.push(e.eventType);
        console.log(`  AgentEvent: [${e.eventType}] ${e.message}`);
    });

    const action = await agent.process(request);

    console.log(`\n  Result: type=${action.type}`);
    console.log(`  WorkflowId: ${action.workflowId}`);
    console.log(`  Message: ${action.message}`);

    console.assert(action.type === 'use_workflow', 'Should select path_planning workflow');
    console.assert(action.workflowId === '7610608537433014272', 'Should use correct Coze workflow ID');
    console.assert(events.includes('thinking'), 'Should have emitted thinking event');
    console.assert(events.includes('workflow_selected'), 'Should have emitted workflow_selected event');

    // Simulate WebSocket-originated request
    console.log('\n--- Simulating WebSocket request ---');
    const wsRequest = createAgentRequest('websocket', {
        structuredIntent: {
            action: 'teleport',
            params: { entityId: 'uav-001', pose: { x: 200, y: 100, z: 300 } },
        },
    });

    let teleportExecuted = false;
    toolRegistry.get('teleport')!.execute = async (params) => {
        teleportExecuted = true;
        return { status: 'ok', entityId: params.entityId };
    };

    const wsAction = await agent.process(wsRequest);
    console.log(`  Result: type=${wsAction.type}`);
    console.assert(wsAction.type === 'direct_tool', 'Should do direct tool call for teleport');
    console.assert(teleportExecuted, 'Teleport should have been executed');

    console.log('\n=== All Zenoh → AgentCore tests passed ===');
}

main().catch(err => {
    console.error('Test failed:', err);
    process.exit(1);
});
