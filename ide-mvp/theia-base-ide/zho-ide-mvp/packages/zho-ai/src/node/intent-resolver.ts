/**
 * Intent Resolver - 统一意图解析入口
 * 
 * 整合三级解析链：LocalParser → Ollama → Coze
 * 新增实体提取和任务分级
 */

import { injectable, inject, optional } from '@theia/core/shared/inversify';
import { ParsedIntent, IntentActions, AIService } from '../common/protocol';
import { LocalIntentParser } from './local-intent-parser';
import { CozeWorkflowClient } from './coze-workflow-client';
import {
    MissionGoal,
    MissionType,
    EntityRef,
    GeoPoint
} from '../common/plan-protocol';

/**
 * 意图解析器配置
 */
export interface IntentResolverConfig {
    /** 本地解析置信度阈值（超过此值直接采用本地结果） */
    localConfidenceThreshold: number;
    /** 任务分级: IMMEDIATE 的最低置信度 */
    immediateConfidenceThreshold: number;
    /** 是否启用 LLM 兜底 */
    enableLLMFallback: boolean;
}

const DEFAULT_RESOLVER_CONFIG: IntentResolverConfig = {
    localConfidenceThreshold: 0.85,
    immediateConfidenceThreshold: 0.9,
    enableLLMFallback: true,
};

/**
 * 需要进入 Plan Mode 的复杂动作
 */
const PLANNING_ACTIONS = new Set([
    'patrol', 'inspect', 'survey', 'search', 'escort',
    'multi_move', 'formation', 'collaborative'
]);

/**
 * 即时指令动作
 */
const IMMEDIATE_ACTIONS = new Set([
    IntentActions.UAV_TAKEOFF,
    IntentActions.UAV_LAND,
    IntentActions.UAV_MOVE,
    IntentActions.SCENE_WEATHER,
    IntentActions.SCENE_TIME,
    IntentActions.SCENE_FOCUS,
    IntentActions.DEV_COMPILE,
    IntentActions.DEV_TEST,
    IntentActions.DEV_DEPLOY,
    IntentActions.SYSTEM_STATUS,
    IntentActions.SYSTEM_HELP,
]);

@injectable()
export class IntentResolver {

    protected localParser: LocalIntentParser = new LocalIntentParser();
    protected config: IntentResolverConfig = { ...DEFAULT_RESOLVER_CONFIG };
    protected goalCounter: number = 0;

    @inject(AIService) @optional()
    protected aiService?: AIService;

    @inject(CozeWorkflowClient) @optional()
    protected cozeClient?: CozeWorkflowClient;

    /**
     * 解析用户输入为 MissionGoal
     */
    async resolve(input: string): Promise<MissionGoal> {
        // Step 1: 本地快速解析
        const localResult = this.localParser.parse(input);

        if (localResult.confidence >= this.config.localConfidenceThreshold) {
            return this.buildMissionGoal(localResult, input);
        }

        // Step 2: LLM 增强解析（Ollama）
        if (this.config.enableLLMFallback && this.aiService) {
            try {
                const available = await this.aiService.isAvailable();
                if (available) {
                    const llmResult = await this.aiService.parseIntent(input);
                    if (llmResult.confidence > localResult.confidence) {
                        return this.buildMissionGoal(llmResult, input);
                    }
                }
            } catch (error) {
                console.warn('[IntentResolver] LLM fallback failed:', error);
            }
        }

        // Step 3: Coze 工作流增强（如果 Coze Runtime 可用）
        if (this.cozeClient) {
            try {
                const cozeAvailable = await this.cozeClient.isAvailable();
                if (cozeAvailable) {
                    console.log('[IntentResolver] Coze Runtime available, can delegate complex tasks');
                }
            } catch (error) {
                console.warn('[IntentResolver] Coze check failed:', error);
            }
        }

        // Step 4: 使用本地结果兜底
        return this.buildMissionGoal(localResult, input);
    }

    /**
     * 从 ParsedIntent 构建 MissionGoal
     */
    protected buildMissionGoal(intent: ParsedIntent, rawInput: string): MissionGoal {
        const id = this.generateGoalId();
        const targets = this.extractEntities(intent, rawInput);
        const location = this.extractLocation(intent, rawInput);
        const type = this.classifyMissionType(intent, targets);

        return {
            id,
            type,
            action: intent.action,
            targets,
            location,
            params: intent.parameters as Record<string, any>,
            confidence: intent.confidence,
            rawInput,
            timestamp: Date.now(),
        };
    }

    /**
     * 实体提取 - 从意图和原始输入中识别目标实体
     */
    protected extractEntities(intent: ParsedIntent, rawInput: string): EntityRef[] {
        const entities: EntityRef[] = [];

        // 1. 从 intent.target 提取
        if (intent.target) {
            entities.push({
                id: intent.target,
                type: this.inferEntityType(intent.target),
            });
        }

        // 2. 从原始输入中正则提取设备名称
        const devicePatterns = [
            { regex: /(?:机器狗|robot|dog)\s*[-_]?\s*([A-Za-z0-9]+)/gi, type: 'robot' },
            { regex: /(?:无人机|uav|drone)\s*[-_]?\s*([A-Za-z0-9]+)/gi, type: 'uav' },
            { regex: /(?:机器人|bot)\s*[-_]?\s*([A-Za-z0-9]+)/gi, type: 'robot' },
        ];

        for (const pattern of devicePatterns) {
            let match;
            while ((match = pattern.regex.exec(rawInput)) !== null) {
                const deviceId = `${pattern.type}-${match[1]}`;
                if (!entities.some(e => e.id === deviceId)) {
                    entities.push({ id: deviceId, type: pattern.type });
                }
            }
        }

        // 3. 默认: 如果没有实体且是 UAV 动作，默认 uav-001
        if (entities.length === 0 && intent.action.startsWith('uav.')) {
            entities.push({ id: 'uav-001', type: 'uav' });
        }

        // 4. 默认: 如果没有实体且是场景动作，默认 ue5-scene
        if (entities.length === 0 && intent.action.startsWith('scene.')) {
            entities.push({ id: 'ue5-scene', type: 'scene' });
        }

        return entities;
    }

    /**
     * 位置提取 - 从输入中识别坐标
     */
    protected extractLocation(intent: ParsedIntent, rawInput: string): GeoPoint | undefined {
        // 从 intent.parameters 提取
        const params = intent.parameters;
        if (params.x !== undefined && params.y !== undefined) {
            return {
                x: Number(params.x),
                y: Number(params.y),
                z: params.z !== undefined ? Number(params.z) : 0,
            };
        }

        // 从原始输入正则提取坐标
        const coordMatch = rawInput.match(/(\d+(?:\.\d+)?)[,\s，]+(\d+(?:\.\d+)?)[,\s，]+(\d+(?:\.\d+)?)/);
        if (coordMatch) {
            return {
                x: parseFloat(coordMatch[1]),
                y: parseFloat(coordMatch[2]),
                z: parseFloat(coordMatch[3]),
            };
        }

        return undefined;
    }

    /**
     * 任务分级 - 区分 IMMEDIATE 和 PLANNING
     */
    protected classifyMissionType(intent: ParsedIntent, targets: EntityRef[]): MissionType {
        // 规则 1: 明确的规划类动作 → PLANNING
        if (PLANNING_ACTIONS.has(intent.action)) {
            return 'PLANNING';
        }

        // 规则 2: 多实体操作 → PLANNING
        if (targets.length > 1) {
            return 'PLANNING';
        }

        // 规则 3: 低置信度 → PLANNING（需要更多规划）
        if (intent.confidence < this.config.immediateConfidenceThreshold) {
            return 'PLANNING';
        }

        // 规则 4: 已知的即时指令 → IMMEDIATE
        if ((IMMEDIATE_ACTIONS as Set<string>).has(intent.action)) {
            return 'IMMEDIATE';
        }

        // 规则 5: 包含规划关键词 → PLANNING
        const planningKeywords = ['规划', '计划', 'plan', '巡检', '巡逻', '搜索', '协作'];
        const lowerInput = intent.raw?.toLowerCase() || '';
        if (planningKeywords.some(kw => lowerInput.includes(kw))) {
            return 'PLANNING';
        }

        // 默认: IMMEDIATE
        return 'IMMEDIATE';
    }

    /**
     * 推断实体类型
     */
    protected inferEntityType(target: string): string {
        const lower = target.toLowerCase();
        if (lower.includes('uav') || lower.includes('drone')) return 'uav';
        if (lower.includes('dog') || lower.includes('robot')) return 'robot';
        if (lower.includes('ue5') || lower.includes('scene')) return 'scene';
        if (lower.includes('csharp') || lower.includes('analyzer')) return 'service';
        return 'unknown';
    }

    /**
     * 生成 Goal ID
     */
    protected generateGoalId(): string {
        return `goal-${Date.now()}-${++this.goalCounter}`;
    }

    /**
     * 更新配置
     */
    setConfig(config: Partial<IntentResolverConfig>): void {
        this.config = { ...this.config, ...config };
    }
}
