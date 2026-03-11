/**
 * BT Blackboard — 行为树共享状态空间
 *
 * 封装 ContextIndexer，提供统一的 key-value 查询 + Observer 模式。
 * Condition Decorator 通过 observe() 注册观察者，当 key 值变化时立即通知，
 * 驱动 BehaviorTreeTicker 的 abort / re-tick 机制。
 *
 * Key 映射:
 *   "{entityId}.state"   → EntityState
 *   "{entityId}.pose"    → EntityPose
 *   "{entityId}.battery" → number
 *   "{entityId}.online"  → boolean
 *   自定义 key           → any
 */

import { Disposable } from '@theia/core/lib/common';
import type { ContextIndexer, ContextUpdateEvent } from '../context/context-indexer';
import type { EntitySnapshot } from '../context/entity-snapshot';

export type BlackboardObserverCallback = (newVal: any, oldVal: any, key: string) => void;

interface ObserverEntry {
    key: string;
    callback: BlackboardObserverCallback;
}

export class Blackboard {

    private customVars: Map<string, any> = new Map();
    private observers: Map<string, ObserverEntry[]> = new Map();
    private prevValues: Map<string, any> = new Map();
    private contextDisposable?: Disposable;

    constructor(
        private readonly contextIndexer: ContextIndexer,
        private readonly nodeOnlineChecker?: (entityId: string) => boolean,
    ) {
        this.contextDisposable = this.contextIndexer.onContextUpdate(event => {
            this.handleContextUpdate(event);
        }) as unknown as Disposable;
    }

    // ===== Read =====

    get(key: string): any {
        const custom = this.customVars.get(key);
        if (custom !== undefined) return custom;

        const parsed = this.parseEntityKey(key);
        if (!parsed) return undefined;

        const snapshot = this.contextIndexer.getEntityContext(parsed.entityId);
        if (!snapshot) return undefined;

        return this.extractField(snapshot, parsed.field);
    }

    getEntityState(entityId: string): string {
        return this.get(`${entityId}.state`) ?? 'UNKNOWN';
    }

    getEntityPose(entityId: string): { x: number; y: number; z: number } | undefined {
        return this.get(`${entityId}.pose`);
    }

    getEntityBattery(entityId: string): number | undefined {
        return this.get(`${entityId}.battery`);
    }

    isEntityOnline(entityId: string): boolean {
        if (this.nodeOnlineChecker) {
            return this.nodeOnlineChecker(entityId);
        }
        const state = this.getEntityState(entityId);
        return state !== 'DISCONNECTED' && state !== 'DEAD' && state !== 'DESTROYED' && state !== 'UNKNOWN';
    }

    // ===== Write (custom vars only) =====

    set(key: string, value: any): void {
        const oldVal = this.customVars.get(key);
        this.customVars.set(key, value);
        if (oldVal !== value) {
            this.notifyObservers(key, value, oldVal);
        }
    }

    delete(key: string): void {
        if (this.customVars.has(key)) {
            const oldVal = this.customVars.get(key);
            this.customVars.delete(key);
            this.notifyObservers(key, undefined, oldVal);
        }
    }

    // ===== Observer =====

    observe(key: string, callback: BlackboardObserverCallback): Disposable {
        const entry: ObserverEntry = { key, callback };
        if (!this.observers.has(key)) {
            this.observers.set(key, []);
        }
        this.observers.get(key)!.push(entry);

        this.prevValues.set(key, this.get(key));

        return {
            dispose: () => {
                const list = this.observers.get(key);
                if (list) {
                    const idx = list.indexOf(entry);
                    if (idx >= 0) list.splice(idx, 1);
                    if (list.length === 0) {
                        this.observers.delete(key);
                        this.prevValues.delete(key);
                    }
                }
            }
        };
    }

    // ===== Evaluate condition against current state =====

    evaluateCondition(condition: { type: string; entityId?: string; field?: string; operator?: string; value?: any; expression?: string }): boolean {
        if (condition.type === 'expression' && condition.expression) {
            return this.evaluateExpression(condition.expression);
        }

        if (!condition.entityId) return false;

        let key: string;
        if (condition.type === 'entity_state') {
            key = `${condition.entityId}.state`;
        } else if (condition.type === 'entity_position') {
            key = `${condition.entityId}.pose`;
        } else if (condition.type === 'event') {
            key = `${condition.entityId}.state`;
        } else {
            key = condition.field ? `${condition.entityId}.${condition.field}` : `${condition.entityId}.state`;
        }

        const currentVal = this.get(key);
        if (currentVal === undefined) return false;

        return this.compareValues(currentVal, condition.operator || 'eq', condition.value);
    }

    // ===== Internal =====

    private handleContextUpdate(event: ContextUpdateEvent): void {
        const { entityId, snapshot } = event;

        const keysToCheck = [
            `${entityId}.state`,
            `${entityId}.pose`,
            `${entityId}.battery`,
            `${entityId}.online`,
        ];

        for (const key of keysToCheck) {
            if (!this.observers.has(key)) continue;

            const newVal = this.extractFromSnapshot(snapshot, key);
            const oldVal = this.prevValues.get(key);

            if (!this.valuesEqual(newVal, oldVal)) {
                this.prevValues.set(key, newVal);
                this.notifyObservers(key, newVal, oldVal);
            }
        }
    }

    private notifyObservers(key: string, newVal: any, oldVal: any): void {
        const list = this.observers.get(key);
        if (!list) return;
        for (const entry of [...list]) {
            try {
                entry.callback(newVal, oldVal, key);
            } catch (err) {
                console.error(`[Blackboard] Observer error for key "${key}":`, err);
            }
        }
    }

    private parseEntityKey(key: string): { entityId: string; field: string } | null {
        const dotIdx = key.lastIndexOf('.');
        if (dotIdx <= 0) return null;
        return {
            entityId: key.substring(0, dotIdx),
            field: key.substring(dotIdx + 1),
        };
    }

    private extractField(snapshot: EntitySnapshot, field: string): any {
        switch (field) {
            case 'state': return snapshot.state;
            case 'pose': return snapshot.pose ? { x: snapshot.pose.x, y: snapshot.pose.y, z: snapshot.pose.z } : undefined;
            case 'battery': return snapshot.battery;
            case 'online': return snapshot.state !== 'DISCONNECTED' && snapshot.state !== 'DEAD' && snapshot.state !== 'DESTROYED';
            case 'entityType': return snapshot.entityType;
            case 'displayName': return snapshot.displayName;
            default: return (snapshot.metadata as any)?.[field];
        }
    }

    private extractFromSnapshot(snapshot: EntitySnapshot, key: string): any {
        const parsed = this.parseEntityKey(key);
        if (!parsed) return undefined;
        return this.extractField(snapshot, parsed.field);
    }

    private compareValues(current: any, operator: string, expected: any): boolean {
        switch (operator) {
            case 'eq': return current === expected;
            case 'neq': return current !== expected;
            case 'gt': return typeof current === 'number' && current > expected;
            case 'lt': return typeof current === 'number' && current < expected;
            case 'in_range': {
                if (typeof current !== 'object' || !expected) return false;
                const { center, radius } = expected;
                if (!center || typeof radius !== 'number') return false;
                const dx = (current.x || 0) - (center.x || 0);
                const dy = (current.y || 0) - (center.y || 0);
                const dz = (current.z || 0) - (center.z || 0);
                return Math.sqrt(dx * dx + dy * dy + dz * dz) <= radius;
            }
            default: return current === expected;
        }
    }

    private evaluateExpression(expr: string): boolean {
        const parts = expr.split(/\s*(==|!=|&&|\|\|)\s*/);
        if (parts.length < 3) {
            const val = this.get(expr.trim());
            return !!val;
        }

        if (parts.length === 3) {
            const [lhs, op, rhs] = parts;
            const lVal = this.get(lhs.trim()) ?? lhs.trim();
            const rVal = this.get(rhs.trim()) ?? rhs.trim();
            if (op === '==') return String(lVal) === String(rVal);
            if (op === '!=') return String(lVal) !== String(rVal);
        }

        return false;
    }

    private valuesEqual(a: any, b: any): boolean {
        if (a === b) return true;
        if (a === undefined || b === undefined) return false;
        if (typeof a === 'object' && typeof b === 'object') {
            return JSON.stringify(a) === JSON.stringify(b);
        }
        return false;
    }

    // ===== Lifecycle =====

    reset(): void {
        this.customVars.clear();
        this.observers.clear();
        this.prevValues.clear();
    }

    dispose(): void {
        this.reset();
        this.contextDisposable?.dispose();
    }
}
