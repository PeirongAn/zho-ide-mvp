/**
 * AI Service Protocol
 */

export const AI_SERVICE_PATH = '/services/ai';

export interface AIServiceConfig {
    provider: 'local' | 'ollama' | 'openai' | 'coze';
    baseUrl?: string;
    apiKey?: string;
    model?: string;
}

export interface ChatMessage {
    role: 'system' | 'user' | 'assistant';
    content: string;
}

export interface ParsedIntent {
    action: string;
    target?: string;
    parameters: Record<string, unknown>;
    confidence: number;
    raw?: string;
}

export interface WorkflowStep {
    id: string;
    action: string;
    target: string;
    parameters: Record<string, unknown>;
    status?: 'pending' | 'running' | 'completed' | 'failed';
}

export interface Workflow {
    id: string;
    name: string;
    description?: string;
    steps: WorkflowStep[];
    status?: 'pending' | 'running' | 'completed' | 'failed';
    currentStep?: number;
}

export const AIService = Symbol('AIService');

export interface AIService {
    /**
     * Send chat messages and get response
     */
    chat(messages: ChatMessage[]): Promise<string>;

    /**
     * Parse user input to structured intent
     */
    parseIntent(input: string): Promise<ParsedIntent>;

    /**
     * Check if AI service is available
     */
    isAvailable(): Promise<boolean>;

    /**
     * Get current configuration
     */
    getConfig(): AIServiceConfig;

    /**
     * Update configuration
     */
    setConfig(config: Partial<AIServiceConfig>): void;
}

export const DEFAULT_AI_CONFIG: AIServiceConfig = {
    provider: 'local',
    baseUrl: 'http://localhost:11434',
    model: 'qwen2.5:3b'
};

// Intent action types
export const IntentActions = {
    // UAV actions
    UAV_TAKEOFF: 'uav.takeoff',
    UAV_LAND: 'uav.land',
    UAV_MOVE: 'uav.move',
    UAV_PATROL: 'uav.patrol',
    
    // Scene actions
    SCENE_WEATHER: 'scene.weather',
    SCENE_TIME: 'scene.time',
    SCENE_FOCUS: 'scene.focus',
    
    // Development actions
    DEV_COMPILE: 'dev.compile',
    DEV_TEST: 'dev.test',
    DEV_DEPLOY: 'dev.deploy',
    
    // System actions
    SYSTEM_STATUS: 'system.status',
    SYSTEM_HELP: 'system.help',
    
    // Unknown
    UNKNOWN: 'unknown'
} as const;
