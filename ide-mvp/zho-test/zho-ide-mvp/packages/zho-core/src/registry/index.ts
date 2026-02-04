/**
 * Registry 模块导出
 */

// 类型定义
export * from './types';

// 节点注册表 (原有)
export { NodeRegistry, NodeInfo, NodeEvent } from './node-registry';

// 中央资源注册表 (新增)
export { CentralRegistry } from './central-registry';
