/**
 * EntitySourceAdaptor — 实体数据源适配器接口
 *
 * 抽象不同协议（Protobuf、ROS2、MQTT 等）的数据解析逻辑，
 * 使 ContextIndexer 不再感知具体协议格式。
 *
 * 架构位置：
 *   Zenoh (raw bytes)
 *     → EntitySourceAdaptor.parse*() → ParsedEntityUpdate
 *     → ContextIndexer.updateSnapshot()
 *
 * 实现示例：
 *   - ProtoEntityAdaptor（当前 Protobuf 实现）
 *   - ROS2Adaptor（future）
 *   - MQTTAdaptor（future）
 */

import type { EntitySnapshot } from '../context/entity-snapshot';
import type { EntityBase } from '../common/entity-schema';

// =============================================
// 解析结果数据结构
// =============================================

/**
 * 从原始字节解析后的实体更新结果
 * 适用于 entity/state 和 device/state 两类 topic
 */
export interface ParsedEntityUpdate {
    /** 稳定实体 ID（优先使用消息体内的 ID，而非 topic 路径中的 UAID） */
    entityId: string;
    /** topic 路径中提取的原始 ID（可能是 UAID，用于映射） */
    topicId: string;
    /** 实体快照的部分更新字段 */
    partial: Partial<EntitySnapshot>;
}

/**
 * 遥测数据的解析结果（高频，仅包含动态字段）
 */
export interface ParsedTelemetry {
    entityId: string;
    partial: Partial<EntitySnapshot>;
}

// =============================================
// EntitySourceAdaptor 主接口
// =============================================

/**
 * 实体数据源适配器接口
 *
 * 每种协议对应一个实现类。ContextIndexer 通过此接口处理所有协议，
 * 无需直接感知具体的序列化格式（Protobuf/JSON/ROS2 Message 等）。
 */
export interface EntitySourceAdaptor {
    /**
     * 协议标识，用于日志和注册机制
     * 示例: 'protobuf' | 'ros2' | 'mqtt' | 'json'
     */
    readonly protocol: string;

    /**
     * 解析 zho/entity/{id}/state 主题的原始字节
     *
     * @param raw      Zenoh 接收到的原始字节
     * @param keyexpr  完整的 Zenoh key expression（用于提取 ID）
     * @returns        解析后的实体更新，失败时返回 null
     */
    parseEntityState(raw: Uint8Array, keyexpr: string): ParsedEntityUpdate | null;

    /**
     * 解析 zho/device/{id}/state 主题的原始字节（向后兼容旧协议）
     *
     * @param raw      Zenoh 接收到的原始字节
     * @param keyexpr  完整的 Zenoh key expression
     * @returns        解析后的实体更新，失败时返回 null
     */
    parseDeviceState(raw: Uint8Array, keyexpr: string): ParsedEntityUpdate | null;

    /**
     * 解析 zho/device/{id}/telemetry 主题的遥测数据（高频）
     *
     * @param raw      Zenoh 接收到的原始字节
     * @param keyexpr  完整的 Zenoh key expression
     * @returns        遥测解析结果，失败时返回 null
     */
    parseTelemetry(raw: Uint8Array, keyexpr: string): ParsedTelemetry | null;

    /**
     * 将实体快照转换为 EntityBase 格式（供 SchemaRegistry 使用）
     *
     * @param snapshot 当前实体快照
     * @returns        符合 EntityBase 接口的对象
     */
    toEntityBase(snapshot: EntitySnapshot): EntityBase;

    /**
     * 从 zho/entity/{id}/state 的 keyexpr 中提取实体 ID
     *
     * @param keyexpr  Zenoh key expression
     * @returns        提取到的实体 ID，无法提取时返回 null
     */
    extractEntityId(keyexpr: string): string | null;

    /**
     * 从 zho/device/{id}/state 的 keyexpr 中提取设备 ID
     *
     * @param keyexpr  Zenoh key expression
     * @returns        提取到的设备 ID，无法提取时返回 null
     */
    extractDeviceId(keyexpr: string): string | null;
}

// =============================================
// AdaptorRegistry — 多协议注册表（可选扩展）
// =============================================

/**
 * 适配器注册表
 * 支持按 topic pattern 或协议名路由到对应适配器
 * （当前阶段以单一适配器为主，此结构为 multi-protocol 扩展预留）
 */
export class AdaptorRegistry {
    private readonly adaptors = new Map<string, EntitySourceAdaptor>();
    private defaultAdaptor?: EntitySourceAdaptor;

    /**
     * 注册适配器
     * @param protocol  协议标识 ('protobuf' | 'ros2' | ...)
     * @param adaptor   适配器实例
     * @param isDefault 是否设为默认适配器
     */
    register(protocol: string, adaptor: EntitySourceAdaptor, isDefault = false): void {
        this.adaptors.set(protocol, adaptor);
        if (isDefault) {
            this.defaultAdaptor = adaptor;
        }
    }

    /**
     * 按协议名获取适配器
     */
    get(protocol: string): EntitySourceAdaptor | undefined {
        return this.adaptors.get(protocol);
    }

    /**
     * 获取默认适配器（未指定协议时使用）
     */
    getDefault(): EntitySourceAdaptor | undefined {
        return this.defaultAdaptor;
    }

    /**
     * 列举所有已注册协议
     */
    listProtocols(): string[] {
        return Array.from(this.adaptors.keys());
    }
}
