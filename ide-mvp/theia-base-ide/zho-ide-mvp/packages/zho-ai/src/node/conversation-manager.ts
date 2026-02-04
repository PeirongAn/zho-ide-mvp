/**
 * Conversation Manager - Multi-turn dialogue support
 */

import { injectable } from '@theia/core/shared/inversify';
import { ChatMessage } from '../common/protocol';

@injectable()
export class ConversationManager {
    protected history: ChatMessage[] = [];
    protected maxHistory: number = 20;
    protected systemPrompt: string;

    constructor() {
        this.systemPrompt = this.buildSystemPrompt();
    }

    /**
     * Add a message to conversation history
     */
    addMessage(role: 'user' | 'assistant', content: string): void {
        this.history.push({ role, content });
        
        // Trim history if too long
        if (this.history.length > this.maxHistory) {
            this.history = this.history.slice(-this.maxHistory);
        }
    }

    /**
     * Get full conversation context for AI
     */
    getContext(): ChatMessage[] {
        return [
            { role: 'system', content: this.systemPrompt },
            ...this.history
        ];
    }

    /**
     * Get recent history only
     */
    getHistory(): ChatMessage[] {
        return [...this.history];
    }

    /**
     * Clear conversation history
     */
    clear(): void {
        this.history = [];
    }

    /**
     * Update system context (e.g., when nodes change)
     */
    updateContext(context: { nodes?: string[]; time?: string }): void {
        this.systemPrompt = this.buildSystemPrompt(context);
    }

    protected buildSystemPrompt(context?: { nodes?: string[]; time?: string }): string {
        const nodes = context?.nodes || ['UAV-001', 'CSharp-Analyzer'];
        const time = context?.time || new Date().toLocaleString('zh-CN');

        return `You are Zho AI Assistant, helping users control drones, manage scenes, and execute development tasks.

Current online nodes: ${nodes.join(', ')}
Current time: ${time}

Available commands:
1. UAV Control: takeoff, land, move to (x,y,z), patrol
2. Scene Control: set weather (sunny/rainy/cloudy), set time (morning/noon/evening/night), focus on device
3. Development: compile, run tests, deploy
4. System: check status, help

Respond concisely in Chinese. When executing commands, confirm the action.`;
    }
}
