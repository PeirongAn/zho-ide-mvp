/**
 * Ollama Service - Local LLM integration
 */

import { injectable } from '@theia/core/shared/inversify';
import { AIService, AIServiceConfig, ChatMessage, ParsedIntent, DEFAULT_AI_CONFIG, IntentActions } from '../common/protocol';
import { LocalIntentParser } from './local-intent-parser';

@injectable()
export class OllamaService implements AIService {
    protected config: AIServiceConfig = { ...DEFAULT_AI_CONFIG, provider: 'ollama' };
    protected localParser: LocalIntentParser = new LocalIntentParser();
    
    private fetchModule: typeof fetch | null = null;
    
    protected async getFetch(): Promise<typeof fetch> {
        if (this.fetchModule) {
            return this.fetchModule;
        }
        // Dynamic import for node-fetch
        try {
            const module = await import('node-fetch');
            this.fetchModule = module.default as unknown as typeof fetch;
            return this.fetchModule;
        } catch {
            // Fallback to global fetch if available
            if (typeof fetch !== 'undefined') {
                this.fetchModule = fetch;
                return this.fetchModule;
            }
            throw new Error('No fetch implementation available');
        }
    }

    async chat(messages: ChatMessage[]): Promise<string> {
        const fetchFn = await this.getFetch();
        
        try {
            const response = await fetchFn(`${this.config.baseUrl}/api/chat`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    model: this.config.model || 'qwen2.5:3b',
                    messages: messages,
                    stream: false
                })
            });
            
            if (!response.ok) {
                throw new Error(`Ollama API error: ${response.status}`);
            }
            
            const data = await response.json() as { message: { content: string } };
            return data.message.content;
        } catch (error) {
            console.error('[Ollama] Chat error:', error);
            throw error;
        }
    }

    async parseIntent(input: string): Promise<ParsedIntent> {
        // First try local parsing for common commands
        const localResult = this.localParser.parse(input);
        if (localResult.confidence > 0.8) {
            console.log('[Ollama] Using local parser result:', localResult);
            return localResult;
        }
        
        // Use Ollama for complex intents
        if (await this.isAvailable()) {
            try {
                const systemPrompt = `You are a task parsing assistant for Zho IDE. Analyze user input and return ONLY valid JSON:
{
    "action": "action_name",
    "target": "target_id or null",
    "parameters": {},
    "confidence": 0.0-1.0
}

Available actions:
- uav.takeoff, uav.land, uav.move, uav.patrol
- scene.weather (params: weather=sunny/rainy/cloudy)
- scene.time (params: hour=0-23)
- scene.focus (params: target=device_id)
- dev.compile, dev.test, dev.deploy
- system.status, system.help
- unknown (for unrecognized intents)

Respond with JSON only, no explanation.`;

                const response = await this.chat([
                    { role: 'system', content: systemPrompt },
                    { role: 'user', content: input }
                ]);
                
                // Extract JSON from response
                const jsonMatch = response.match(/\{[\s\S]*\}/);
                if (jsonMatch) {
                    const parsed = JSON.parse(jsonMatch[0]) as ParsedIntent;
                    console.log('[Ollama] AI parsed intent:', parsed);
                    return parsed;
                }
            } catch (error) {
                console.error('[Ollama] Parse intent error:', error);
            }
        }
        
        // Fallback to local result
        return localResult;
    }

    async isAvailable(): Promise<boolean> {
        try {
            const fetchFn = await this.getFetch();
            const response = await fetchFn(`${this.config.baseUrl}/api/tags`, {
                method: 'GET',
                signal: AbortSignal.timeout(3000)
            });
            return response.ok;
        } catch {
            return false;
        }
    }

    getConfig(): AIServiceConfig {
        return { ...this.config };
    }

    setConfig(config: Partial<AIServiceConfig>): void {
        this.config = { ...this.config, ...config };
    }
}

/**
 * Local-only AI Service (no external dependencies)
 */
@injectable()
export class LocalAIService implements AIService {
    protected config: AIServiceConfig = { ...DEFAULT_AI_CONFIG, provider: 'local' };
    protected localParser: LocalIntentParser = new LocalIntentParser();

    async chat(messages: ChatMessage[]): Promise<string> {
        // Simple local response generation
        const lastMessage = messages[messages.length - 1];
        if (!lastMessage || lastMessage.role !== 'user') {
            return 'I am ready to help.';
        }
        
        const intent = this.localParser.parse(lastMessage.content);
        return this.generateResponse(intent);
    }

    async parseIntent(input: string): Promise<ParsedIntent> {
        return this.localParser.parse(input);
    }

    async isAvailable(): Promise<boolean> {
        return true; // Always available
    }

    getConfig(): AIServiceConfig {
        return { ...this.config };
    }

    setConfig(config: Partial<AIServiceConfig>): void {
        this.config = { ...this.config, ...config };
    }
    
    protected generateResponse(intent: ParsedIntent): string {
        switch (intent.action) {
            case IntentActions.UAV_TAKEOFF:
                return `Sending takeoff command to ${intent.target || 'UAV'}...`;
            case IntentActions.UAV_LAND:
                return `Sending land command to ${intent.target || 'UAV'}...`;
            case IntentActions.UAV_MOVE:
                const coords = intent.parameters;
                return `Moving ${intent.target || 'UAV'} to (${coords.x}, ${coords.y}, ${coords.z})...`;
            case IntentActions.SCENE_WEATHER:
                return `Setting weather to ${intent.parameters.weather}...`;
            case IntentActions.SCENE_TIME:
                return `Setting time to ${intent.parameters.hour}:00...`;
            case IntentActions.SCENE_FOCUS:
                return `Focusing camera on ${intent.parameters.target}...`;
            case IntentActions.DEV_COMPILE:
                return `Compiling project...`;
            case IntentActions.DEV_TEST:
                return `Running tests...`;
            case IntentActions.SYSTEM_STATUS:
                return `Current nodes:\n- UAV-001: Online\n- CSharp-Analyzer: Online\n- UE5-Scene: Connected`;
            case IntentActions.SYSTEM_HELP:
                return `I can help with:\n- UAV control: takeoff, land, move\n- Scene control: weather, time, focus\n- Development: compile, test\n- System: status`;
            default:
                return `I'm not sure how to handle that. Try "help" for available commands.`;
        }
    }
}
