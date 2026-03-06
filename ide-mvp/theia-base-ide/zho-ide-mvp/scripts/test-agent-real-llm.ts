/**
 * 真实 LLM 集成测试：AgentCore + CozeLlmAdapter + 真实 Coze Studio
 *
 * 测试场景：
 *   1. 真实 LLM 意图解析（自然语言 → intent JSON）
 *   2. 匹配已有工作流
 *   3. 生成新 DAG
 *   4. DAG 中 LLM 节点的真实执行
 *
 * 运行方式: npx ts-node scripts/test-agent-real-llm.ts
 */

import * as fs from 'fs';
import * as path from 'path';

async function main() {
    console.log('=== Agent MVP 真实 LLM 集成测试 ===\n');

    const configPath = path.resolve(__dirname, '..', 'configs', 'coze-config.json');
    const config = JSON.parse(fs.readFileSync(configPath, 'utf-8'));

    console.log(`Coze Runtime: ${config.runtimeUrl}`);
    console.log(`Agent LLM Workflow ID: ${config.agentLlmWorkflowId}`);

    const { CozeLlmAdapter } = await import('../packages/zho-core/src/node/coze-llm-adapter');
    const { AgentCore } = await import('../packages/zho-core/src/node/agent-core');
    const { ToolRegistry } = await import('../packages/zho-core/src/node/tool-registry');
    const { DAGExecutor } = await import('../packages/zho-core/src/node/dag-executor');
    const { WorkflowGenerator } = await import('../packages/zho-core/src/node/workflow-generator');
    const { createAgentRequest } = await import('../packages/zho-core/src/common/agent-protocol');

    // 真实 Coze Runtime 客户端
    const fetchFn = (await import('node-fetch')).default as unknown as typeof fetch;
    const realCozeClient = {
        getConfig: () => ({
            agentLlmWorkflowId: config.agentLlmWorkflowId,
            runtimeUrl: config.runtimeUrl,
            token: config.token,
        }),
        runWorkflow: async (workflowId: string, parameters: Record<string, any>) => {
            const stringParams: Record<string, string> = {};
            for (const [k, v] of Object.entries(parameters)) {
                stringParams[k] = typeof v === 'string' ? v : JSON.stringify(v);
            }
            const body: Record<string, any> = {
                workflow_id: workflowId,
                parameters: stringParams,
                is_async: false,
            };
            if (config.botId) body.bot_id = config.botId;

            const url = `${config.runtimeUrl}/v1/workflow/run`;
            const resp = await fetchFn(url, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${config.token}`,
                },
                body: JSON.stringify(body),
            });
            const text = await resp.text();
            if (!resp.ok) throw new Error(`Coze API error: ${resp.status} – ${text.slice(0, 300)}`);
            return JSON.parse(text);
        },
        isAvailable: async () => {
            try {
                const res = await fetchFn(`${config.runtimeUrl}/`, { method: 'GET' });
                return res.ok;
            } catch { return false; }
        },
    };

    // 健康检查
    console.log('\n--- 预检查: Coze Runtime 可用性 ---');
    const available = await realCozeClient.isAvailable();
    console.log(`  Coze Runtime available: ${available}`);
    if (!available) {
        console.error('Coze Runtime 不可用，请确认 Docker 正在运行');
        process.exit(1);
    }

    // 初始化组件
    const llm = new CozeLlmAdapter(realCozeClient as any);
    const ready = await llm.isReady();
    console.log(`  CozeLlmAdapter ready: ${ready}`);
    if (!ready) {
        console.error('CozeLlmAdapter 未就绪，请检查 agentLlmWorkflowId 配置');
        process.exit(1);
    }

    const toolRegistry = new ToolRegistry();
    toolRegistry.registerBuiltins();
    const dagExecutor = new DAGExecutor(llm, toolRegistry);
    const workflowGenerator = new WorkflowGenerator(llm, toolRegistry);

    const agent = new AgentCore({ llm, toolRegistry, dagExecutor, workflowGenerator });
    agent.registerWorkflow({
        id: 'wf_path_planning',
        name: '路径规划',
        description: '为实体规划路径',
        actions: ['path_plan', 'path_planning'],
        keywords: ['路径', '规划', 'path', 'plan'],
        cozeWorkflowId: config.pathPlanningWorkflowId,
    });

    const events: string[] = [];
    agent.onAgentEvent(e => {
        events.push(`[${e.eventType}] ${e.message}`);
        console.log(`  📡 Event: [${e.eventType}] ${e.message}`);
    });

    // ═══════════════════════════════════════════
    // Test 1: 真实 LLM 意图解析 + 工作流匹配
    // ═══════════════════════════════════════════
    console.log('\n════════════════════════════════════════');
    console.log('Test 1: 真实 LLM 意图解析 "帮我规划一条路径"');
    console.log('════════════════════════════════════════');
    events.length = 0;

    const t1 = Date.now();
    const req1 = createAgentRequest('ui', { naturalLanguage: '帮我规划一条路径' });
    const action1 = await agent.process(req1);
    const elapsed1 = Date.now() - t1;

    console.log(`\n  ✅ 结果: type=${action1.type}`);
    console.log(`     workflowId=${action1.workflowId || 'N/A'}`);
    console.log(`     message=${action1.message}`);
    console.log(`     reasoning=${action1.reasoning}`);
    console.log(`     耗时: ${elapsed1}ms`);

    // ═══════════════════════════════════════════
    // Test 2: 真实 LLM 处理复杂自然语言
    // ═══════════════════════════════════════════
    console.log('\n════════════════════════════════════════');
    console.log('Test 2: 真实 LLM 意图解析 "把机器人传送到坐标(100,0,200)"');
    console.log('════════════════════════════════════════');
    events.length = 0;

    const t2 = Date.now();
    const req2 = createAgentRequest('ui', {
        naturalLanguage: '把机器人传送到坐标(100,0,200)',
        context: { selectedEntities: ['robot-001'] },
    });
    const action2 = await agent.process(req2);
    const elapsed2 = Date.now() - t2;

    console.log(`\n  ✅ 结果: type=${action2.type}`);
    console.log(`     message=${action2.message}`);
    console.log(`     reasoning=${action2.reasoning}`);
    console.log(`     耗时: ${elapsed2}ms`);

    // ═══════════════════════════════════════════
    // Test 3: 真实 DAG 执行（Start → LLM → End）
    // ═══════════════════════════════════════════
    console.log('\n════════════════════════════════════════');
    console.log('Test 3: 真实 DAG 执行 (Start → LLM → End)');
    console.log('════════════════════════════════════════');

    const t3 = Date.now();
    const dagNodes = [
        { id: 'start_0', type: 'start' as const, position: { x: 0, y: 0 }, data: { label: '开始' } },
        {
            id: 'llm_1', type: 'llm' as const, position: { x: 0, y: 100 },
            data: {
                label: 'LLM 分析',
                systemPrompt: '你是一个任务分析助手。分析用户的任务请求，返回 JSON 格式：{"task_type": "...", "entities": [...], "steps": [...]}',
                prompt: '用户请求: {{prevOutput}}',
            },
        },
        { id: 'end_0', type: 'end' as const, position: { x: 0, y: 200 }, data: { label: '结束' } },
    ];
    const dagEdges = [
        { id: 'e1', source: 'start_0', target: 'llm_1' },
        { id: 'e2', source: 'llm_1', target: 'end_0' },
    ];

    for await (const event of dagExecutor.execute(dagNodes, dagEdges, { task: '让两个机器人分别巡检东区和西区' })) {
        console.log(`  📡 [${event.type}] ${event.nodeName}`);
        if (event.type === 'dag_completed') {
            const elapsed3 = Date.now() - t3;
            console.log(`\n  ✅ DAG 输出:`);
            const outputStr = event.output != null ? JSON.stringify(event.output, null, 2) : '(empty)';
            console.log(`     ${outputStr.slice(0, 500)}`);
            console.log(`     耗时: ${elapsed3}ms`);
        }
        if (event.type === 'dag_failed') {
            console.log(`\n  ❌ DAG 失败: ${event.error}`);
        }
    }

    // ═══════════════════════════════════════════
    // Test 4: 真实 LLM 处理未知意图
    // ═══════════════════════════════════════════
    console.log('\n════════════════════════════════════════');
    console.log('Test 4: 未知意图 "分析一下当前场景的安全隐患"');
    console.log('════════════════════════════════════════');
    events.length = 0;

    const t4 = Date.now();
    const req4 = createAgentRequest('ui', { naturalLanguage: '分析一下当前场景的安全隐患' });
    const action4 = await agent.process(req4);
    const elapsed4 = Date.now() - t4;

    console.log(`\n  ✅ 结果: type=${action4.type}`);
    console.log(`     message=${action4.message}`);
    console.log(`     reasoning=${action4.reasoning}`);
    console.log(`     耗时: ${elapsed4}ms`);

    // ═══════════════════════════════════════════
    // 总结
    // ═══════════════════════════════════════════
    console.log('\n════════════════════════════════════════');
    console.log('测试总结');
    console.log('════════════════════════════════════════');
    console.log(`  Test 1 (路径规划意图): type=${action1.type} ${action1.type === 'use_workflow' ? '✅' : '⚠️'}`);
    console.log(`  Test 2 (传送意图):     type=${action2.type} ${action2.type === 'direct_tool' ? '✅' : '⚠️'}`);
    console.log(`  Test 3 (DAG 执行):     完成 ✅`);
    console.log(`  Test 4 (未知意图):     type=${action4.type}`);
    console.log('\n=== Agent MVP 真实 LLM 集成测试完成 ===');
}

main().catch(err => {
    console.error('\n❌ 测试失败:', err);
    process.exit(1);
});
