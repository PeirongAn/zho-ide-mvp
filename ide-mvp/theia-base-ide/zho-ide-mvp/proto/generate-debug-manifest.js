/**
 * 从 .proto 文件中提取 Zenoh topic 注释和 message schema，
 * 生成 zenoh-debug-manifest.json 供调试面板使用。
 *
 * 用法: node generate-debug-manifest.js
 * 需在 proto/ 目录下执行
 */

const fs = require('fs');
const path = require('path');
const protobuf = require('protobufjs');

const PROTO_DIR = __dirname;
const SCHEMA_ENTRY = path.join(PROTO_DIR, 'schema.proto');
const OUTPUT_DIR = path.join(PROTO_DIR, '..', 'packages', 'zho-zenoh-debugger', 'src', 'generated');
const OUTPUT_FILE = path.join(OUTPUT_DIR, 'zenoh-debug-manifest.json');

// ── Step 1: 文本解析，提取 // Zenoh: topic 注释 ────────────

function extractZenohAnnotations(protoDir) {
    const annotations = []; // { topic, messageName, source, description }
    const subDir = path.join(protoDir, 'sub');
    if (!fs.existsSync(subDir)) return annotations;

    const files = fs.readdirSync(subDir).filter(f => f.endsWith('.proto'));

    for (const file of files) {
        const filePath = path.join(subDir, file);
        const content = fs.readFileSync(filePath, 'utf-8');
        const lines = content.split('\n');

        for (let i = 0; i < lines.length; i++) {
            const line = lines[i].trim();
            const match = line.match(/^\/\/\s*Zenoh:\s*(.+)/);
            if (!match) continue;

            const raw = match[1].trim();
            // 分离 topic 和描述: "zho/entity/registry — 人类实体注册"
            const dashIdx = raw.indexOf('—');
            const topic = (dashIdx >= 0 ? raw.substring(0, dashIdx) : raw).trim();
            const description = dashIdx >= 0 ? raw.substring(dashIdx + 1).trim() : '';

            // 往下找紧邻的 message 定义
            for (let j = i + 1; j < lines.length && j <= i + 3; j++) {
                const msgMatch = lines[j].trim().match(/^message\s+(\w+)\s*\{/);
                if (msgMatch) {
                    const topicParams = [];
                    const paramRe = /\{(\w+)\}/g;
                    let pm;
                    while ((pm = paramRe.exec(topic)) !== null) {
                        topicParams.push(pm[1]);
                    }
                    annotations.push({
                        topic,
                        topicParams,
                        messageName: msgMatch[1],
                        source: file,
                        description,
                    });
                    break;
                }
            }
        }
    }
    return annotations;
}

// ── Step 2: protobufjs 反射，提取字段 schema ────────────

function fieldToSchema(field, root) {
    const entry = {
        name: field.name,
        id: field.id,
        type: field.type,
        repeated: field.repeated || false,
    };

    if (field.resolvedType) {
        if (field.resolvedType.constructor.name === 'Enum') {
            entry.type = 'enum';
            entry.enumValues = {};
            for (const [k, v] of Object.entries(field.resolvedType.values)) {
                entry.enumValues[k] = v;
            }
        } else if (field.resolvedType.constructor.name === 'Type') {
            entry.type = 'message';
            entry.messageType = field.resolvedType.fullName.replace(/^\./, '');
            entry.fields = messageToSchema(field.resolvedType, root);
        }
    }

    return entry;
}

function messageToSchema(msgType, root) {
    const fields = [];

    if (msgType.fieldsArray) {
        for (const field of msgType.fieldsArray) {
            if (field.map) {
                fields.push({
                    name: field.name,
                    id: field.id,
                    type: 'map',
                    keyType: field.keyType,
                    valueType: field.type,
                    repeated: false,
                });
            } else {
                fields.push(fieldToSchema(field, root));
            }
        }
    }

    return fields;
}

// ── Step 3: 生成 manifest ────────────

async function main() {
    console.log('[Manifest] Parsing proto annotations...');
    const annotations = extractZenohAnnotations(PROTO_DIR);
    console.log(`[Manifest] Found ${annotations.length} Zenoh-annotated messages`);

    console.log('[Manifest] Loading protobuf schema...');
    const root = new protobuf.Root();
    root.resolvePath = function (origin, target) {
        // All imports are resolved relative to the proto/ directory
        return path.resolve(PROTO_DIR, target);
    };
    await root.load(SCHEMA_ENTRY);
    root.resolveAll();

    const nodes = [];

    for (const ann of annotations) {
        const protoType = `zho.${ann.messageName}`;
        try {
            const msgType = root.lookupType(protoType);
            const fields = messageToSchema(msgType, root);

            nodes.push({
                messageName: ann.messageName,
                protoType,
                zenohTopic: ann.topic,
                topicParams: ann.topicParams,
                source: ann.source,
                description: ann.description,
                fields,
            });

            console.log(`  + ${ann.messageName} -> ${ann.topic}`);
        } catch (err) {
            console.warn(`  ! Skipped ${protoType}: ${err.message}`);
        }
    }

    const manifest = {
        generatedAt: new Date().toISOString(),
        protoVersion: 'proto3',
        nodeCount: nodes.length,
        nodes,
    };

    if (!fs.existsSync(OUTPUT_DIR)) {
        fs.mkdirSync(OUTPUT_DIR, { recursive: true });
    }

    fs.writeFileSync(OUTPUT_FILE, JSON.stringify(manifest, null, 2), 'utf-8');
    console.log(`[Manifest] Written ${nodes.length} nodes to ${OUTPUT_FILE}`);
}

main().catch(err => {
    console.error('[Manifest] Fatal error:', err);
    process.exit(1);
});
