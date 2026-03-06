/**
 * 测试 Coze Cloud LLM 连通性
 *
 * 用法: npx ts-node scripts/test-cloud-llm.ts
 *       npx ts-node scripts/test-cloud-llm.ts <workflow_id>  (临时覆盖配置)
 */

import * as fs from 'fs';
import * as path from 'path';

const CONFIG_PATH = path.resolve(__dirname, '..', 'configs', 'coze-config.json');

async function main() {
    console.log('=== Coze Cloud LLM 连通性测试 ===\n');

    const raw = fs.readFileSync(CONFIG_PATH, 'utf-8');
    const config = JSON.parse(raw);
    const cloud = config.cloud;

    if (!cloud?.apiKey) {
        console.error('❌ 未找到 cloud.apiKey，请检查 configs/coze-config.json');
        process.exit(1);
    }

    const workflowId = process.argv[2] || cloud.agentLlmWorkflowId;
    if (!workflowId) {
        console.error('❌ 未配置 cloud.agentLlmWorkflowId');
        console.log('  请在 configs/coze-config.json 中设置 cloud.agentLlmWorkflowId');
        console.log('  或使用: npx ts-node scripts/test-cloud-llm.ts <workflow_id>');
        process.exit(1);
    }

    console.log(`Cloud API Key: ${cloud.apiKey.slice(0, 8)}...`);
    console.log(`Cloud Base URL: ${cloud.baseUrl}`);
    console.log(`Workflow ID: ${workflowId}`);
    console.log(`Bot ID: ${cloud.botId || '(none)'}\n`);

    // --- Test 1: API 连通 ---
    console.log('--- Test 1: API 连通性检查 ---');
    const baseUrl = (cloud.baseUrl || 'https://api.coze.cn/v3').replace(/\/v3\/?$/, '');
    const url = `${baseUrl}/v1/workflow/run`;

    const body: Record<string, any> = {
        workflow_id: workflowId,
        parameters: {
            system_prompt: '你是一个测试助手，请简短回复。',
            user_message: '你好，请回复"连接成功"四个字。',
            temperature: '0.1',
        },
        is_async: false,
    };
    if (cloud.botId) {
        body.bot_id = cloud.botId;
    }

    console.log(`POST ${url}`);
    console.log(`Body: ${JSON.stringify(body, null, 2)}\n`);

    try {
        const resp = await fetch(url, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${cloud.apiKey}`,
            },
            body: JSON.stringify(body),
        });

        const text = await resp.text();
        console.log(`Status: ${resp.status} ${resp.statusText}`);

        if (!resp.ok) {
            console.error(`❌ HTTP 错误: ${text.slice(0, 500)}`);
            process.exit(1);
        }

        const result = JSON.parse(text);
        console.log(`Response code: ${result.code}`);
        console.log(`Response msg: ${result.msg}`);

        if (result.code !== 0) {
            console.error(`❌ 工作流执行失败: code=${result.code}, msg=${result.msg}`);
            if (result.msg?.includes('workflow_id')) {
                console.log('\n💡 提示：workflow_id 可能不正确。');
                console.log('  请在 Coze 平台中找到工作流的实际 ID，通常是一串数字。');
            }
            process.exit(1);
        }

        console.log(`\n✅ 工作流执行成功！`);
        console.log(`Execute ID: ${result.data?.execute_id}`);
        console.log(`Execute Status: ${result.data?.execute_status}`);
        console.log(`Output: ${result.data?.output}\n`);

    } catch (err: any) {
        console.error(`❌ 请求失败:`, err.message);
        if (err.message?.includes('fetch')) {
            console.log('💡 提示：可能需要 Node.js >= 18 以支持原生 fetch，或安装 node-fetch');
        }
        process.exit(1);
    }

    // --- Test 2: JSON 格式输出 ---
    console.log('--- Test 2: JSON 格式输出测试 ---');
    try {
        const jsonBody: Record<string, any> = {
            workflow_id: workflowId,
            parameters: {
                system_prompt: '你是一个 JSON 生成器。始终返回有效的 JSON 对象。',
                user_message: '返回一个包含 name 和 age 字段的 JSON 对象，name="test", age=25',
                temperature: '0.1',
            },
            is_async: false,
        };
        if (cloud.botId) {
            jsonBody.bot_id = cloud.botId;
        }

        const resp2 = await fetch(url, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${cloud.apiKey}`,
            },
            body: JSON.stringify(jsonBody),
        });

        const text2 = await resp2.text();
        const result2 = JSON.parse(text2);

        if (result2.code === 0) {
            const output = result2.data?.output || '';
            console.log(`LLM 原始输出: ${output}`);

            const trimmed = output.trim();
            const fenceMatch = trimmed.match(/```(?:json)?\s*\n?([\s\S]*?)\n?```/);
            const jsonStr = fenceMatch ? fenceMatch[1].trim() : trimmed;

            try {
                const parsed = JSON.parse(jsonStr);
                console.log(`✅ JSON 解析成功:`, parsed);
            } catch {
                console.warn(`⚠️ JSON 解析失败，LLM 可能返回了非标准格式`);
                console.log(`  提取后: ${jsonStr.slice(0, 200)}`);
            }
        } else {
            console.warn(`⚠️ 第二次调用失败: ${result2.msg}`);
        }
    } catch (err: any) {
        console.warn(`⚠️ JSON 测试失败:`, err.message);
    }

    console.log('\n=== 测试完成 ===');
}

main().catch(err => {
    console.error('Fatal error:', err);
    process.exit(1);
});
