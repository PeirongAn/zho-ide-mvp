/**
 * Local Intent Parser - Rule-based intent recognition
 */

import { ParsedIntent, IntentActions } from '../common/protocol';

export class LocalIntentParser {
    /**
     * Parse input using local rules
     */
    parse(input: string): ParsedIntent {
        const lower = input.toLowerCase();
        
        // UAV commands
        if (this.matches(lower, ['起飞', 'takeoff', '升空'])) {
            return this.createIntent(IntentActions.UAV_TAKEOFF, 'uav-001', {}, 0.9);
        }
        
        if (this.matches(lower, ['降落', 'land', '着陆'])) {
            return this.createIntent(IntentActions.UAV_LAND, 'uav-001', {}, 0.9);
        }
        
        // Move command with coordinates
        const coordMatch = input.match(/(\d+)[,\s，]+(\d+)[,\s，]+(\d+)/);
        if (this.matches(lower, ['移动', '飞到', 'move', 'goto', '前往']) || coordMatch) {
            const params: Record<string, unknown> = {};
            if (coordMatch) {
                params.x = parseInt(coordMatch[1]);
                params.y = parseInt(coordMatch[2]);
                params.z = parseInt(coordMatch[3]);
            }
            return this.createIntent(IntentActions.UAV_MOVE, 'uav-001', params, coordMatch ? 0.95 : 0.7);
        }
        
        if (this.matches(lower, ['巡逻', 'patrol', '巡视'])) {
            return this.createIntent(IntentActions.UAV_PATROL, 'uav-001', {}, 0.9);
        }
        
        // Scene commands - Weather
        if (this.matches(lower, ['晴天', 'sunny', '晴朗'])) {
            return this.createIntent(IntentActions.SCENE_WEATHER, 'ue5-scene', { weather: 'sunny' }, 0.95);
        }
        
        if (this.matches(lower, ['下雨', 'rainy', '雨天', '下雨'])) {
            return this.createIntent(IntentActions.SCENE_WEATHER, 'ue5-scene', { weather: 'rainy' }, 0.95);
        }
        
        if (this.matches(lower, ['阴天', 'cloudy', '多云'])) {
            return this.createIntent(IntentActions.SCENE_WEATHER, 'ue5-scene', { weather: 'cloudy' }, 0.95);
        }
        
        // Scene commands - Time
        if (this.matches(lower, ['早晨', '早上', 'morning', '清晨'])) {
            return this.createIntent(IntentActions.SCENE_TIME, 'ue5-scene', { hour: 8 }, 0.95);
        }
        
        if (this.matches(lower, ['中午', 'noon', '正午'])) {
            return this.createIntent(IntentActions.SCENE_TIME, 'ue5-scene', { hour: 12 }, 0.95);
        }
        
        if (this.matches(lower, ['傍晚', '黄昏', 'evening', '日落'])) {
            return this.createIntent(IntentActions.SCENE_TIME, 'ue5-scene', { hour: 18 }, 0.95);
        }
        
        if (this.matches(lower, ['夜晚', '晚上', 'night', '深夜'])) {
            return this.createIntent(IntentActions.SCENE_TIME, 'ue5-scene', { hour: 22 }, 0.95);
        }
        
        // Scene commands - Focus
        if (this.matches(lower, ['聚焦', 'focus', '定位'])) {
            const targetMatch = input.match(/(?:聚焦|focus|定位)\s*(?:到|to)?\s*(\S+)/i);
            const target = targetMatch ? targetMatch[1] : 'uav-001';
            return this.createIntent(IntentActions.SCENE_FOCUS, 'ue5-scene', { target }, 0.9);
        }
        
        // Development commands
        if (this.matches(lower, ['编译', 'compile', 'build', '构建'])) {
            return this.createIntent(IntentActions.DEV_COMPILE, 'csharp-analyzer', {}, 0.9);
        }
        
        if (this.matches(lower, ['测试', 'test', '运行测试'])) {
            return this.createIntent(IntentActions.DEV_TEST, 'csharp-analyzer', {}, 0.9);
        }
        
        if (this.matches(lower, ['部署', 'deploy', '发布'])) {
            return this.createIntent(IntentActions.DEV_DEPLOY, 'csharp-analyzer', {}, 0.9);
        }
        
        // System commands
        if (this.matches(lower, ['状态', 'status', '节点'])) {
            return this.createIntent(IntentActions.SYSTEM_STATUS, undefined, {}, 0.9);
        }
        
        if (this.matches(lower, ['帮助', 'help', '你能', '可以做什么'])) {
            return this.createIntent(IntentActions.SYSTEM_HELP, undefined, {}, 0.95);
        }
        
        // Unknown intent
        return this.createIntent(IntentActions.UNKNOWN, undefined, { raw: input }, 0.1);
    }
    
    private matches(input: string, keywords: string[]): boolean {
        return keywords.some(kw => input.includes(kw));
    }
    
    private createIntent(
        action: string,
        target: string | undefined,
        parameters: Record<string, unknown>,
        confidence: number
    ): ParsedIntent {
        return { action, target, parameters, confidence };
    }
}
