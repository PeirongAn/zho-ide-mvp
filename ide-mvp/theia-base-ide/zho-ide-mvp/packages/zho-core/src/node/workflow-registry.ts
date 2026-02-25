import * as fs from 'fs';
import * as path from 'path';
import { Emitter, Event } from '@theia/core';
import {
    WorkflowDefinition,
    AutomationLevel,
    EntityCategory,
} from './workflow-types';

export class WorkflowRegistry {
    private workflows = new Map<string, WorkflowDefinition>();

    private readonly onChangedEmitter = new Emitter<WorkflowDefinition[]>();
    readonly onChanged: Event<WorkflowDefinition[]> = this.onChangedEmitter.event;

    constructor() {
        this.loadFromConfig();
    }

    private loadFromConfig(): void {
        const candidates = [
            path.resolve(process.cwd(), 'configs', 'workflow-registry.json'),
            path.resolve(__dirname, '..', '..', '..', '..', '..', 'configs', 'workflow-registry.json'),
            path.resolve(__dirname, '..', '..', '..', '..', 'configs', 'workflow-registry.json'),
        ];

        for (const configPath of candidates) {
            try {
                if (fs.existsSync(configPath)) {
                    const json = JSON.parse(fs.readFileSync(configPath, 'utf-8'));
                    if (Array.isArray(json.workflows)) {
                        for (const wf of json.workflows) {
                            const def: WorkflowDefinition = {
                                id: wf.id,
                                name: wf.name,
                                description: wf.description || '',
                                category: wf.category || 'custom',
                                applicableEntityTypes: wf.applicableEntityTypes || ['machine'],
                                inputSchema: wf.inputSchema || {},
                                automationLevel: wf.automationLevel || 'hitl',
                                successCount: 0,
                                totalRuns: 0,
                                graduationThreshold: wf.graduationThreshold ?? 5,
                            };
                            this.workflows.set(def.id, def);
                        }
                        console.log(`[WorkflowRegistry] Loaded ${this.workflows.size} workflows from ${configPath}`);
                        return;
                    }
                }
            } catch { /* ignore */ }
        }
        console.warn('[WorkflowRegistry] No workflow-registry.json found, using empty registry');
    }

    getAll(): WorkflowDefinition[] {
        return Array.from(this.workflows.values());
    }

    getById(id: string): WorkflowDefinition | undefined {
        return this.workflows.get(id);
    }

    getForEntity(category: EntityCategory): WorkflowDefinition[] {
        return this.getAll().filter(wf =>
            wf.applicableEntityTypes.includes(category)
        );
    }

    updateAutomationLevel(workflowId: string, level: AutomationLevel): void {
        const wf = this.workflows.get(workflowId);
        if (wf) {
            wf.automationLevel = level;
            this.onChangedEmitter.fire(this.getAll());
        }
    }

    recordSuccess(workflowId: string): { graduated: boolean } {
        const wf = this.workflows.get(workflowId);
        if (!wf) return { graduated: false };

        wf.totalRuns++;
        wf.successCount++;

        if (wf.automationLevel === 'hitl' && wf.successCount >= wf.graduationThreshold) {
            wf.automationLevel = 'hotl';
            this.onChangedEmitter.fire(this.getAll());
            console.log(`[WorkflowRegistry] ${wf.name} graduated to HOTL (${wf.successCount} consecutive successes)`);
            return { graduated: true };
        }
        return { graduated: false };
    }

    recordFailure(workflowId: string): { demoted: boolean } {
        const wf = this.workflows.get(workflowId);
        if (!wf) return { demoted: false };

        wf.totalRuns++;
        wf.successCount = 0;

        if (wf.automationLevel === 'hotl') {
            wf.automationLevel = 'hitl';
            this.onChangedEmitter.fire(this.getAll());
            console.log(`[WorkflowRegistry] ${wf.name} demoted to HITL (failure occurred)`);
            return { demoted: true };
        }
        return { demoted: false };
    }

    dispose(): void {
        this.onChangedEmitter.dispose();
    }
}
