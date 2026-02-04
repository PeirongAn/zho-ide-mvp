/**
 * Zho AI Backend Module
 */

import { ContainerModule } from '@theia/core/shared/inversify';
import { OllamaService, LocalAIService } from './ollama-service';
import { ConversationManager } from './conversation-manager';
import { WorkflowEngine } from './workflow-engine';
import { LocalIntentParser } from './local-intent-parser';
import { AIService } from '../common/protocol';

export default new ContainerModule(bind => {
    // Bind services
    bind(LocalIntentParser).toSelf().inSingletonScope();
    bind(ConversationManager).toSelf().inSingletonScope();
    bind(WorkflowEngine).toSelf().inSingletonScope();
    
    // Bind AI services
    bind(OllamaService).toSelf().inSingletonScope();
    bind(LocalAIService).toSelf().inSingletonScope();
    
    // Default to LocalAIService (can be switched at runtime)
    bind(AIService).toService(LocalAIService);
});
