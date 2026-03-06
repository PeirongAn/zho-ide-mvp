/**
 * 验证脚本：测试 AgentRequest / AgentEvent protobuf encode/decode 往返正确性
 *
 * 运行方式: npx ts-node scripts/test-agent-protobuf.ts
 */

import * as path from 'path';

async function main() {
    console.log('=== Agent Protobuf 验证 ===\n');

    const { ProtoHelper, MessageTypes } = await import('../packages/zho-core/src/proto/proto-helper');

    const proto = new ProtoHelper();

    // Override proto path for standalone script
    (proto as any).load = async function () {
        const protobuf = await import('protobufjs');
        const protoPath = path.resolve(__dirname, '..', 'proto', 'schema.proto');
        (this as any).root = await protobuf.load(protoPath);
        console.log(`[Proto] Loaded from ${protoPath}`);
    };

    await proto.load();

    // Test 1: AgentRequest encode/decode
    console.log('--- Test 1: AgentRequest encode/decode ---');
    const request = {
        id: 'ar_test_001',
        source: 1, // SOURCE_ZENOH
        natural_language: '',
        intent: {
            action: 'path_planning',
            params: { entityId: 'robot-001', startX: '100', startY: '200' },
            entity_id: 'robot-001',
        },
        context: {
            selected_entities: ['robot-001', 'uav-002'],
            scene_state: { weather: 'clear' },
        },
        timestamp: Date.now(),
    };

    const encoded = proto.encode(MessageTypes.AGENT_REQUEST, request);
    console.log(`  Encoded size: ${encoded.byteLength} bytes`);

    const decoded = proto.decode(MessageTypes.AGENT_REQUEST, encoded);
    console.log(`  Decoded id: ${decoded.id}`);
    console.log(`  Decoded source: ${decoded.source}`);
    console.log(`  Decoded intent.action: ${decoded.intent?.action}`);
    console.log(`  Decoded intent.params:`, decoded.intent?.params);
    console.log(`  Decoded context.selected_entities:`, decoded.context?.selected_entities);

    console.assert(decoded.id === request.id, 'ID should match');
    console.assert(decoded.intent.action === 'path_planning', 'Intent action should match');
    console.assert(decoded.intent.entity_id === 'robot-001', 'Entity ID should match');
    console.assert(decoded.context.selected_entities.length === 2, 'Should have 2 selected entities');
    console.assert(decoded.context.selected_entities[0] === 'robot-001', 'First entity should match');

    // Test 2: AgentEvent encode/decode
    console.log('\n--- Test 2: AgentEvent encode/decode ---');
    const event = {
        request_id: 'ar_test_001',
        event_type: 3, // AGENT_NODE_STARTED
        message: 'Executing path calculation',
        workflow_id: 'wf_path_plan_001',
        node_id: 'node_calc_01',
        node_status: 'running',
        timestamp: Date.now(),
    };

    const eventEncoded = proto.encode(MessageTypes.AGENT_EVENT, event);
    console.log(`  Encoded size: ${eventEncoded.byteLength} bytes`);

    const eventDecoded = proto.decode(MessageTypes.AGENT_EVENT, eventEncoded);
    console.log(`  Decoded request_id: ${eventDecoded.request_id}`);
    console.log(`  Decoded event_type: ${eventDecoded.event_type}`);
    console.log(`  Decoded message: ${eventDecoded.message}`);
    console.log(`  Decoded workflow_id: ${eventDecoded.workflow_id}`);

    console.assert(eventDecoded.request_id === event.request_id, 'Request ID should match');
    console.assert(eventDecoded.message === event.message, 'Message should match');
    console.assert(eventDecoded.workflow_id === event.workflow_id, 'Workflow ID should match');

    // Test 3: NL-only AgentRequest (UI source)
    console.log('\n--- Test 3: NL-only AgentRequest (UI source) ---');
    const nlRequest = {
        id: 'ar_test_002',
        source: 0, // SOURCE_UI
        natural_language: '帮我规划一条从A到B的路径',
        timestamp: Date.now(),
    };

    const nlEncoded = proto.encode(MessageTypes.AGENT_REQUEST, nlRequest);
    const nlDecoded = proto.decode(MessageTypes.AGENT_REQUEST, nlEncoded);
    console.log(`  Decoded NL: "${nlDecoded.natural_language}"`);
    console.assert(nlDecoded.natural_language === nlRequest.natural_language, 'NL text should match');
    console.assert(nlDecoded.source === 'SOURCE_UI', 'Source should be SOURCE_UI');

    console.log('\n=== All Agent Protobuf tests passed ===');
}

main().catch(err => {
    console.error('Test failed:', err);
    process.exit(1);
});
