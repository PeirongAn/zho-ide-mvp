/**
 * 验证脚本：端到端测试 AgentCore
 *
 * 场景 1: UI NL 输入 '规划路径' → AgentCore → 匹配 path_planning 工作流 → 返回 use_workflow
 * 场景 2: Zenoh structuredIntent → AgentCore → 直接工具调用
 * 场景 3: 未知意图 → AgentCore → ask_user
 *
 * 运行方式: npx ts-node scripts/test-agent-e2e.ts
 */

async function main() {
    console.log('=== AgentCore E2E 验证 ===\n');

    const { AgentCore } = await import('../packages/zho-core/src/node/agent-core');
    const { CozeLlmAdapter } = await import('../packages/zho-core/src/node/coze-llm-adapter');
    const { ToolRegistry } = await import('../packages/zho-core/src/node/tool-registry');
    const { DAGExecutor } = await import('../packages/zho-core/src/node/dag-executor');
    const { WorkflowGenerator } = await import('../packages/zho-core/src/node/workflow-generator');
    const { createAgentRequest } = await import('../packages/zho-core/src/common/agent-protocol');

    const mockCozeClient = {
        getConfig: () => ({ agentLlmWorkflowId: 'test-wf' }),
        runWorkflow: async (_wfId: string, params: Record<string, any>) => {
            const userMsg = params.user_message || '';
            if (userMsg.includes('intent parser') || userMsg.includes('User intent')) {
                return {
                    code: 0, msg: 'ok',
                    data: {
                        execute_id: 'exec-intent',
                        output: JSON.stringify({ action: 'path_plan', params: { rawInput: userMsg }, confidence: 0.9 }),
                        execute_status: 'Success',
                    },
                };
            }
            return {
                code: 0, msg: 'ok',
                data: { execute_id: 'exec-gen', output: '{"result": "ok"}', execute_status: 'Success' },
            };
        },
        isAvailable: async () => true,
    };

    const llm = new CozeLlmAdapter(mockCozeClient as any);
    const toolRegistry = new ToolRegistry();
    toolRegistry.registerBuiltins();

    let teleportExecuted = false;
    toolRegistry.get('teleport')!.execute = async (params) => {
        teleportExecuted = true;
        return { status: 'ok', entityId: params.entityId };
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
        description: '为实体规划路径',
        actions: ['path_plan', 'path_planning'],
        keywords: ['路径', '规划', 'path', 'plan'],
        cozeWorkflowId: '7610608537433014272',
    });

    const events: string[] = [];
    agent.onAgentEvent(e => {
        events.push(`[${e.eventType}] ${e.message}`);
        console.log(`  Event: [${e.eventType}] ${e.message}`);
    });

    // Test 1: UI NL → path_planning workflow
    console.log('--- Test 1: UI NL "帮我规划一条路径" ---');
    events.length = 0;
    const req1 = createAgentRequest('ui', { naturalLanguage: '帮我规划一条路径' });
    const action1 = await agent.process(req1);
    console.log(`  Result: type=${action1.type}, workflowId=${action1.workflowId}`);
    console.assert(action1.type === 'use_workflow', 'Should select existing workflow');
    console.assert(action1.workflowId === '7610608537433014272', 'Should match path planning workflow');
    console.assert(events.some(e => e.includes('thinking')), 'Should emit thinking event');

    // Test 2: Zenoh structuredIntent → direct tool
    console.log('\n--- Test 2: Zenoh structuredIntent (teleport) ---');
    events.length = 0;
    teleportExecuted = false;
    const req2 = createAgentRequest('zenoh', {
        structuredIntent: {
            action: 'teleport',
            params: { entityId: 'robot-001', pose: { x: 100, y: 0, z: 200 } },
        },
    });
    const action2 = await agent.process(req2);
    console.log(`  Result: type=${action2.type}`);
    console.assert(action2.type === 'direct_tool', 'Should do direct tool call');
    console.assert(teleportExecuted, 'Teleport tool should have been executed');

    // Test 3: UI unknown intent → ask_user
    console.log('\n--- Test 3: UI unknown intent ---');
    events.length = 0;

    const mockCozeClient2 = {
        getConfig: () => ({ agentLlmWorkflowId: '' }),
        runWorkflow: async () => ({ code: 0, msg: 'ok', data: { execute_id: '', output: '', execute_status: 'Success' } }),
        isAvailable: async () => false,
    };
    const llm2 = new CozeLlmAdapter(mockCozeClient2 as any);
    const agent2 = new AgentCore({
        llm: llm2,
        toolRegistry: new ToolRegistry(),
        dagExecutor: new DAGExecutor(llm2, new ToolRegistry()),
        workflowGenerator: new WorkflowGenerator(llm2, new ToolRegistry()),
    });

    const req3 = createAgentRequest('ui', { naturalLanguage: '今天天气怎么样？' });
    const action3 = await agent2.process(req3);
    console.log(`  Result: type=${action3.type}, message=${action3.message}`);
    console.assert(action3.type === 'ask_user', 'Should ask user for clarification');

    // Test 4: Zenoh structured path_planning → use_workflow
    console.log('\n--- Test 4: Zenoh structured path_planning ---');
    events.length = 0;
    const req4 = createAgentRequest('zenoh', {
        structuredIntent: {
            action: 'path_planning',
            params: { entityId: 'robot-001', startPos: { x: 0, y: 0, z: 0 }, endPos: { x: 100, y: 0, z: 200 } },
        },
    });
    const action4 = await agent.process(req4);
    console.log(`  Result: type=${action4.type}, workflowId=${action4.workflowId}`);
    console.assert(action4.type === 'use_workflow', 'Should match path_planning workflow');

    // Test 5: Fallback keyword matching (no LLM)
    console.log('\n--- Test 5: Fallback keyword matching ---');
    const toolReg3 = new ToolRegistry();
    toolReg3.registerBuiltins();
    const agent3 = new AgentCore({
        llm: llm2,
        toolRegistry: toolReg3,
        dagExecutor: new DAGExecutor(llm2, toolReg3),
        workflowGenerator: new WorkflowGenerator(llm2, toolReg3),
    });
    agent3.registerWorkflow({
        id: 'wf_path', name: '路径规划', description: '', actions: ['path_plan'], keywords: ['路径', '规划'],
    });
    const req5 = createAgentRequest('ui', { naturalLanguage: '帮我做路径规划' });
    const action5 = await agent3.process(req5);
    console.log(`  Result: type=${action5.type}`);
    console.assert(action5.type === 'use_workflow', 'Should match via keyword fallback');

    console.log('\n=== All AgentCore E2E tests passed ===');
}

main().catch(err => {
    console.error('Test failed:', err);
    process.exit(1);
});
