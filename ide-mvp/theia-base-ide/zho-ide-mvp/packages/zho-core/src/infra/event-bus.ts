/**
 * Event Bus — 后端内部统一事件分发总线
 *
 * 提供 publish/subscribe 模式的事件分发，支持精确匹配和模式匹配。
 * 用于替代分散的 Emitter/WebSocket broadcast，统一后端模块间的通信。
 */

export interface BusEvent<T = any> {
    eventType: string;
    timestamp: number;
    source: string;
    payload: T;
}

export interface EventSubscription {
    id: string;
    unsubscribe: () => void;
}

type EventCallback<T = any> = (event: BusEvent<T>) => void;

interface SubscriptionEntry {
    id: string;
    callback: EventCallback;
}

let nextSubId = 0;
function generateSubId(): string {
    return `sub_${++nextSubId}_${Date.now()}`;
}

/**
 * 核心事件类型（来自设计文档 2.5.1）
 */
export const CoreEventTypes = {
    TICK_COMPLETE: 'tick_complete',
    COMMAND_DISPATCHED: 'command_dispatched',
    ROBOT_CALLBACK: 'robot_callback',
    HUMAN_DIRECTIVE_SENT: 'human_directive_sent',
    HUMAN_RESPONSE_RECEIVED: 'human_response_received',
    FSM_TRANSITION: 'fsm_transition',
    DEVICE_ALERT: 'device_alert',
    REPLAN_REQUEST: 'replan_request',
    ENTITY_REGISTERED: 'entity_registered',
    ENTITY_REMOVED: 'entity_removed',
    SCHEMA_UPDATED: 'schema_updated',
} as const;

export class EventBus {

    /** eventType → 订阅者列表 */
    protected exactSubscriptions: Map<string, SubscriptionEntry[]> = new Map();

    /** 模式匹配订阅 */
    protected patternSubscriptions: { id: string; pattern: RegExp; callback: EventCallback }[] = [];

    /**
     * 发布事件
     */
    publish<T = any>(eventType: string, payload: T, source: string = 'system'): void {
        const event: BusEvent<T> = {
            eventType,
            timestamp: Date.now(),
            source,
            payload,
        };

        // 精确匹配
        const subs = this.exactSubscriptions.get(eventType);
        if (subs) {
            for (const sub of subs) {
                try {
                    sub.callback(event);
                } catch (err) {
                    console.error(`[EventBus] Error in subscriber ${sub.id} for "${eventType}":`, err);
                }
            }
        }

        // 模式匹配
        for (const psub of this.patternSubscriptions) {
            if (psub.pattern.test(eventType)) {
                try {
                    psub.callback(event);
                } catch (err) {
                    console.error(`[EventBus] Error in pattern subscriber ${psub.id}:`, err);
                }
            }
        }
    }

    /**
     * 订阅指定事件类型
     */
    subscribe<T = any>(eventType: string, callback: EventCallback<T>): EventSubscription {
        const id = generateSubId();
        const entry: SubscriptionEntry = { id, callback: callback as EventCallback };

        let subs = this.exactSubscriptions.get(eventType);
        if (!subs) {
            subs = [];
            this.exactSubscriptions.set(eventType, subs);
        }
        subs.push(entry);

        return {
            id,
            unsubscribe: () => {
                const list = this.exactSubscriptions.get(eventType);
                if (list) {
                    const idx = list.findIndex(s => s.id === id);
                    if (idx >= 0) list.splice(idx, 1);
                }
            },
        };
    }

    /**
     * 模式匹配订阅（正则表达式）
     *
     * 示例：subscribePattern('entity_.*', cb) 会匹配所有以 entity_ 开头的事件
     */
    subscribePattern<T = any>(pattern: string, callback: EventCallback<T>): EventSubscription {
        const id = generateSubId();
        const regex = new RegExp(pattern);
        const entry = { id, pattern: regex, callback: callback as EventCallback };
        this.patternSubscriptions.push(entry);

        return {
            id,
            unsubscribe: () => {
                const idx = this.patternSubscriptions.findIndex(s => s.id === id);
                if (idx >= 0) this.patternSubscriptions.splice(idx, 1);
            },
        };
    }

    /**
     * 通过订阅 ID 取消订阅
     */
    unsubscribe(subscriptionId: string): void {
        for (const [, subs] of this.exactSubscriptions) {
            const idx = subs.findIndex(s => s.id === subscriptionId);
            if (idx >= 0) {
                subs.splice(idx, 1);
                return;
            }
        }

        const pIdx = this.patternSubscriptions.findIndex(s => s.id === subscriptionId);
        if (pIdx >= 0) {
            this.patternSubscriptions.splice(pIdx, 1);
        }
    }

    /**
     * 清空所有订阅
     */
    clear(): void {
        this.exactSubscriptions.clear();
        this.patternSubscriptions.length = 0;
    }

    dispose(): void {
        this.clear();
    }
}
