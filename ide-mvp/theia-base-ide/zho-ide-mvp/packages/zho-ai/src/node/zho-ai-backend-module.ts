/**
 * Zho AI Backend Module
 */

import { ContainerModule } from '@theia/core/shared/inversify';
import { ConnectionHandler, RpcConnectionHandler } from '@theia/core/lib/common/messaging';
import { OllamaService, LocalAIService } from './ollama-service';
import { ConversationManager } from './conversation-manager';
import { WorkflowEngine } from './workflow-engine';
import { LocalIntentParser } from './local-intent-parser';
import { AIService } from '../common/protocol';

// Plan Mode 相关
import { IntentResolver } from './intent-resolver';
import { PlanSynthesizer } from './planner/plan-synthesizer';
import { TaskDecomposer } from './planner/task-decomposer';
import { ConstraintSolver } from './planner/constraint-solver';
import { ShadowProposer } from './planner/shadow-proposer';
import { PlanModeOrchestrator } from './plan-mode-orchestrator';

// Coze 工作流
import { CozeWorkflowClient } from './coze-workflow-client';
import { CozeClientToken } from 'zho-core';

// RPC 服务
import { PlanService, PlanServicePath, PlanServiceClient } from '../common/plan-service';
import { PlanServiceImpl } from './plan-service-impl';

export default new ContainerModule(bind => {
    // ===== AI Services =====
    bind(LocalIntentParser).toSelf().inSingletonScope();
    bind(ConversationManager).toSelf().inSingletonScope();
    bind(WorkflowEngine).toSelf().inSingletonScope();
    bind(OllamaService).toSelf().inSingletonScope();
    bind(LocalAIService).toSelf().inSingletonScope();
    bind(AIService).toService(LocalAIService);

    // ===== Coze Workflow =====
    bind(CozeWorkflowClient).toSelf().inSingletonScope();
    bind(CozeClientToken).toService(CozeWorkflowClient);

    // ===== Plan Mode Pipeline =====
    bind(IntentResolver).toSelf().inSingletonScope();
    bind(TaskDecomposer).toSelf().inSingletonScope();
    bind(ConstraintSolver).toSelf().inSingletonScope();
    bind(ShadowProposer).toSelf().inSingletonScope();
    bind(PlanSynthesizer).toSelf().inSingletonScope();
    bind(PlanModeOrchestrator).toSelf().inSingletonScope();

    // ===== Plan RPC Service =====
    bind(PlanServiceImpl).toSelf().inSingletonScope();
    bind(PlanService).toService(PlanServiceImpl);

    bind(ConnectionHandler).toDynamicValue(ctx => {
        const server = ctx.container.get<PlanServiceImpl>(PlanServiceImpl);
        return new RpcConnectionHandler<PlanServiceClient>(
            PlanServicePath,
            client => {
                server.setClient(client);
                return server;
            }
        );
    }).inSingletonScope();
});
