import { WorkflowDefinition, EntityCategory } from './workflow-types';
import { WorkflowRegistry } from './workflow-registry';

export class WorkflowRouter {
    constructor(private registry: WorkflowRegistry) {}

    /**
     * Route: given an entity category and optional intent text,
     * return the list of applicable workflows.
     * Human entities return an empty list (observe-only).
     */
    route(entityCategory: EntityCategory, _intent?: string): WorkflowDefinition[] {
        if (entityCategory === 'human') {
            return [];
        }
        return this.registry.getForEntity(entityCategory);
    }

    /**
     * Check whether a given entity category can trigger workflows at all.
     */
    canTriggerWorkflow(entityCategory: EntityCategory): boolean {
        return entityCategory !== 'human';
    }
}
