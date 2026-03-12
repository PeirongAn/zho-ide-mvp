/**
 * Registry 模块导出
 */

// 类型定义
export * from './types';

// 节点注册表 (原有)
export { NodeRegistry, NodeInfo, NodeEvent } from './node-registry';

// 中央资源注册表
export { CentralRegistry } from './central-registry';

// Schema Registry (Plan 01)
export { SchemaRegistry } from './schema-registry';
export type { SchemaRegistryEvent } from './schema-registry';

// Capability Registry (Plan 01)
export { CapabilityRegistry, CAPABILITY_NAMESPACES } from './capability-registry';
export type { CapabilityDefinition, CapabilityRegistryEvent } from './capability-registry';

// Proto Adapter (Plan 02)
export { ProtoAdapter } from './proto-adapter';
