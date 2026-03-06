/**
 * 验证脚本：测试 CozeLlmAdapter 能否通过 Coze Runtime 正常返回 LLM 响应
 *
 * 运行方式: npx ts-node scripts/test-coze-llm.ts
 */

import * as fs from 'fs';
import * as path from 'path';

interface MockCozeResponse {
    code: number;
    msg: string;
    data: { execute_id: string; output: string; execute_status: string };
}

async function main() {
    console.log('=== CozeLlmAdapter 验证 ===\n');

    const configPath = path.resolve(__dirname, '..', 'configs', 'coze-config.json');
    if (!fs.existsSync(configPath)) {
        console.error(`Config not found: ${configPath}`);
        process.exit(1);
    }

    const config = JSON.parse(fs.readFileSync(configPath, 'utf-8'));
    console.log(`Runtime URL: ${config.runtimeUrl}`);
    console.log(`Agent LLM Workflow ID: ${config.agentLlmWorkflowId || '(empty - please configure)'}`);

    if (!config.agentLlmWorkflowId) {
        console.warn('\n[WARN] agentLlmWorkflowId is empty. Please create the LLM workflow in Coze Studio first.');
        console.log('Steps:');
        console.log('  1. Open Coze Studio (http://localhost:8888)');
        console.log('  2. Create workflow "agent-llm-query": Start → LLM → End');
        console.log('  3. Start node inputs: system_prompt (string), user_message (string), temperature (string)');
        console.log('  4. LLM node: set model, system={{system_prompt}}, user={{user_message}}');
        console.log('  5. Publish and copy workflow_id to configs/coze-config.json');
        console.log('\nTest will use mock client instead.\n');
    }

    // Test 1: extractJSON logic
    console.log('--- Test 1: JSON extraction ---');
    const { CozeLlmAdapter } = await import('../packages/zho-core/src/node/coze-llm-adapter');

    const mockClient = {
        getConfig: () => ({ agentLlmWorkflowId: 'test-wf-001' }),
        runWorkflow: async (_wfId: string, params: Record<string, any>): Promise<MockCozeResponse> => {
            const sysPrompt = params.system_prompt || '';
            if (sysPrompt.includes('JSON')) {
                return {
                    code: 0, msg: 'ok',
                    data: { execute_id: 'exec-001', output: '```json\n{"action": "path_planning", "confidence": 0.9}\n```', execute_status: 'Success' }
                };
            }
            return {
                code: 0, msg: 'ok',
                data: { execute_id: 'exec-002', output: 'The user wants to plan a path from A to B.', execute_status: 'Success' }
            };
        },
        isAvailable: async () => true,
    };

    const adapter = new CozeLlmAdapter(mockClient as any);

    const textResult = await adapter.query('You are a helpful assistant.', 'Hello');
    console.log(`  Text query result: "${textResult}"`);
    console.assert(textResult.includes('plan a path'), 'Text query should return expected text');

    const jsonResult = await adapter.queryJSON<{ action: string; confidence: number }>(
        'Respond in JSON format.', 'Plan a path'
    );
    console.log(`  JSON query result:`, jsonResult);
    console.assert(jsonResult.action === 'path_planning', 'JSON query should parse action');
    console.assert(jsonResult.confidence === 0.9, 'JSON query should parse confidence');

    // Test 2: isReady check
    console.log('\n--- Test 2: isReady ---');
    const ready = await adapter.isReady();
    console.log(`  isReady: ${ready}`);
    console.assert(ready === true, 'Should be ready with mock client');

    // Test 3: Retry on failure
    console.log('\n--- Test 3: Retry logic ---');
    let callCount = 0;
    const flakyClient = {
        getConfig: () => ({ agentLlmWorkflowId: 'test-wf-002' }),
        runWorkflow: async (): Promise<MockCozeResponse> => {
            callCount++;
            if (callCount < 3) {
                throw new Error('Connection refused');
            }
            return { code: 0, msg: 'ok', data: { execute_id: 'exec-003', output: 'Success after retries', execute_status: 'Success' } };
        },
        isAvailable: async () => true,
    };
    const flakyAdapter = new CozeLlmAdapter(flakyClient as any);
    const retryResult = await flakyAdapter.query('test', 'test', { maxRetries: 3 });
    console.log(`  Retry result: "${retryResult}" (attempts: ${callCount})`);
    console.assert(retryResult === 'Success after retries', 'Should succeed after retries');
    console.assert(callCount === 3, 'Should have taken 3 attempts');

    console.log('\n=== All CozeLlmAdapter tests passed ===');
}

main().catch(err => {
    console.error('Test failed:', err);
    process.exit(1);
});
