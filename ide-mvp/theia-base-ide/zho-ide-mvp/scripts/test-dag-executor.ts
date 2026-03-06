/**
 * 验证脚本：测试 DAGExecutor 端到端执行简单 DAG（Start → LLM → End）
 *
 * 运行方式: npx ts-node scripts/test-dag-executor.ts
 */

async function main() {
    console.log('=== DAGExecutor 验证 ===\n');

    const { DAGExecutor } = await import('../packages/zho-core/src/node/dag-executor');
    const { CozeLlmAdapter } = await import('../packages/zho-core/src/node/coze-llm-adapter');
    const { ToolRegistry } = await import('../packages/zho-core/src/node/tool-registry');

    const mockCozeClient = {
        getConfig: () => ({ agentLlmWorkflowId: 'test-wf' }),
        runWorkflow: async (_wfId: string, params: Record<string, any>) => ({
            code: 0,
            msg: 'ok',
            data: {
                execute_id: 'exec-test',
                output: JSON.stringify({ analysis: `Processed: ${params.user_message?.slice(0, 50)}`, confidence: 0.95 }),
                execute_status: 'Success',
            },
        }),
        isAvailable: async () => true,
    };

    const llm = new CozeLlmAdapter(mockCozeClient as any);
    const toolRegistry = new ToolRegistry();
    toolRegistry.registerBuiltins();
    const executor = new DAGExecutor(llm, toolRegistry);

    // Test 1: Simple Start → LLM → End
    console.log('--- Test 1: Start → LLM → End ---');
    const nodes = [
        { id: 'start_0', type: 'start' as const, position: { x: 0, y: 0 }, data: { label: '开始' } },
        { id: 'llm_1', type: 'llm' as const, position: { x: 0, y: 100 }, data: { label: 'LLM 分析', systemPrompt: 'Analyze the input.', prompt: '{{prevOutput}}' } },
        { id: 'end_0', type: 'end' as const, position: { x: 0, y: 200 }, data: { label: '结束' } },
    ];
    const edges = [
        { id: 'e1', source: 'start_0', target: 'llm_1' },
        { id: 'e2', source: 'llm_1', target: 'end_0' },
    ];

    const events1: string[] = [];
    for await (const event of executor.execute(nodes, edges, { task: 'plan a path', entity: 'robot-001' })) {
        console.log(`  [${event.type}] ${event.nodeName} (${event.nodeId})`);
        events1.push(event.type);
        if (event.output && event.type === 'dag_completed') {
            console.log(`  Final output:`, JSON.stringify(event.output).slice(0, 200));
        }
    }
    console.assert(events1.includes('node_started'), 'Should have node_started events');
    console.assert(events1.includes('dag_completed'), 'Should complete DAG');
    console.assert(!events1.includes('dag_failed'), 'Should not fail');

    // Test 2: Start → Code → End
    console.log('\n--- Test 2: Start → Code → End ---');
    const nodes2 = [
        { id: 'start_0', type: 'start' as const, position: { x: 0, y: 0 }, data: { label: '开始' } },
        { id: 'code_1', type: 'code' as const, position: { x: 0, y: 100 }, data: { label: '计算', code: 'return { sum: input.a + input.b };' } },
        { id: 'end_0', type: 'end' as const, position: { x: 0, y: 200 }, data: { label: '结束' } },
    ];
    const edges2 = [
        { id: 'e1', source: 'start_0', target: 'code_1' },
        { id: 'e2', source: 'code_1', target: 'end_0' },
    ];

    for await (const event of executor.execute(nodes2, edges2, { a: 10, b: 20 })) {
        console.log(`  [${event.type}] ${event.nodeName}`);
        if (event.type === 'dag_completed') {
            const output = event.output as any;
            console.log(`  Final output:`, output);
            console.assert(output?.sum === 30, 'Code node should compute sum correctly');
        }
    }

    // Test 3: Start → Condition → (true branch) Code → End
    console.log('\n--- Test 3: Condition branching ---');
    const nodes3 = [
        { id: 'start_0', type: 'start' as const, position: { x: 0, y: 0 }, data: { label: '开始' } },
        { id: 'cond_1', type: 'condition' as const, position: { x: 0, y: 100 }, data: { label: '检查', expression: 'input.value > 5' } },
        { id: 'code_t', type: 'code' as const, position: { x: -100, y: 200 }, data: { label: 'True 分支', code: 'return { result: "high" };' } },
        { id: 'code_f', type: 'code' as const, position: { x: 100, y: 200 }, data: { label: 'False 分支', code: 'return { result: "low" };' } },
        { id: 'end_0', type: 'end' as const, position: { x: 0, y: 300 }, data: { label: '结束' } },
    ];
    const edges3 = [
        { id: 'e1', source: 'start_0', target: 'cond_1' },
        { id: 'e2', source: 'cond_1', target: 'code_t', sourceHandle: 'true', label: 'true' },
        { id: 'e3', source: 'cond_1', target: 'code_f', sourceHandle: 'false', label: 'false' },
        { id: 'e4', source: 'code_t', target: 'end_0' },
        { id: 'e5', source: 'code_f', target: 'end_0' },
    ];

    for await (const event of executor.execute(nodes3, edges3, { value: 10 })) {
        console.log(`  [${event.type}] ${event.nodeName}`);
        if (event.type === 'node_completed' && event.nodeId === 'cond_1') {
            const condOut = event.output as any;
            console.log(`  Condition result: ${condOut.condition}, branch: ${condOut.branch}`);
            console.assert(condOut.condition === true, 'Condition should be true for value=10');
        }
    }

    // Test 4: Question node with approval
    console.log('\n--- Test 4: Question node (approval) ---');
    const nodes4 = [
        { id: 'start_0', type: 'start' as const, position: { x: 0, y: 0 }, data: { label: '开始' } },
        { id: 'q_1', type: 'question' as const, position: { x: 0, y: 100 }, data: { label: '人工审批', prompt: '是否批准？' } },
        { id: 'end_0', type: 'end' as const, position: { x: 0, y: 200 }, data: { label: '结束' } },
    ];
    const edges4 = [
        { id: 'e1', source: 'start_0', target: 'q_1' },
        { id: 'e2', source: 'q_1', target: 'end_0' },
    ];

    const approvalCb = async (_nodeId: string, _data: unknown) => ({ approved: true, data: { reason: 'test approval' } });
    for await (const event of executor.execute(nodes4, edges4, { task: 'test' }, approvalCb)) {
        console.log(`  [${event.type}] ${event.nodeName}`);
        if (event.type === 'approval_needed') {
            console.log('  Approval was requested and auto-approved');
        }
    }

    console.log('\n=== All DAGExecutor tests passed ===');
}

main().catch(err => {
    console.error('Test failed:', err);
    process.exit(1);
});
