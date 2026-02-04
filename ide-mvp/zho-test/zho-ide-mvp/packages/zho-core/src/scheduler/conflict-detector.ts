/**
 * ConflictDetector - 冲突检测器
 */

import { injectable } from '@theia/core/shared/inversify';
import { Task } from '../connector/types';
import {
    IConflictDetector,
    Conflict,
    SchedulerContext
} from './types';

/**
 * 冲突检测器实现
 * 检测任务执行时可能发生的资源、时间、依赖等冲突
 */
@injectable()
export class ConflictDetector implements IConflictDetector {

    /**
     * 检测所有冲突
     */
    detect(task: Task, context: SchedulerContext): Conflict[] {
        const conflicts: Conflict[] = [];

        // 1. 检测资源冲突
        const resourceConflicts = this.detectResourceConflicts(task, context);
        conflicts.push(...resourceConflicts);

        // 2. 检测容量冲突
        const capacityConflicts = this.detectCapacityConflicts(task, context);
        conflicts.push(...capacityConflicts);

        // 3. 检测依赖冲突
        const dependencyConflicts = this.detectDependencyConflicts(task, context);
        conflicts.push(...dependencyConflicts);

        return conflicts;
    }

    /**
     * 检查是否可以立即执行
     */
    canExecuteNow(task: Task, context: SchedulerContext): { canExecute: boolean; conflicts: Conflict[] } {
        const conflicts = this.detect(task, context);
        const blockingConflicts = conflicts.filter(c => !c.resolvable);
        
        return {
            canExecute: blockingConflicts.length === 0,
            conflicts
        };
    }

    /**
     * 估算等待时间
     */
    estimateWaitTime(task: Task, context: SchedulerContext): number {
        const conflicts = this.detect(task, context);
        
        if (conflicts.length === 0) {
            return 0;
        }

        // 取最长的预计解决时间
        const maxResolutionTime = Math.max(
            ...conflicts.map(c => c.estimatedResolutionTime || 0)
        );

        return maxResolutionTime;
    }

    // ===== 私有方法 =====

    /**
     * 检测资源冲突
     * 当多个任务需要同一资源（如设备、文件）时产生冲突
     */
    private detectResourceConflicts(task: Task, context: SchedulerContext): Conflict[] {
        const conflicts: Conflict[] = [];

        // 获取任务需要的资源
        const requiredResources = this.getRequiredResources(task);

        for (const resourceId of requiredResources) {
            const usingTasks = context.resourceUsage.get(resourceId);
            
            if (usingTasks && usingTasks.length > 0) {
                conflicts.push({
                    type: 'resource',
                    taskId: task.id,
                    conflictingTaskId: usingTasks[0],
                    resourceId,
                    message: `Resource ${resourceId} is being used by task ${usingTasks[0]}`,
                    resolvable: true,
                    estimatedResolutionTime: 10000  // 假设 10 秒后可用
                });
            }
        }

        return conflicts;
    }

    /**
     * 检测容量冲突
     * 当 Connector 达到最大并发时产生冲突
     */
    private detectCapacityConflicts(task: Task, context: SchedulerContext): Conflict[] {
        const conflicts: Conflict[] = [];
        const maxConcurrentPerConnector = 3;  // 配置值

        if (task.targetConnectorId) {
            const currentLoad = context.connectorLoad.get(task.targetConnectorId) || 0;
            
            if (currentLoad >= maxConcurrentPerConnector) {
                conflicts.push({
                    type: 'capacity',
                    taskId: task.id,
                    resourceId: task.targetConnectorId,
                    message: `Connector ${task.targetConnectorId} is at capacity (${currentLoad}/${maxConcurrentPerConnector})`,
                    resolvable: true,
                    estimatedResolutionTime: 5000  // 假设 5 秒后有空位
                });
            }
        }

        // 检查全局容量
        const totalRunning = context.running.size;
        const maxConcurrent = 10;  // 配置值

        if (totalRunning >= maxConcurrent) {
            conflicts.push({
                type: 'capacity',
                taskId: task.id,
                message: `System at capacity (${totalRunning}/${maxConcurrent} tasks running)`,
                resolvable: true,
                estimatedResolutionTime: 5000
            });
        }

        return conflicts;
    }

    /**
     * 检测依赖冲突
     * 当任务依赖其他未完成的任务时产生冲突
     */
    private detectDependencyConflicts(task: Task, context: SchedulerContext): Conflict[] {
        const conflicts: Conflict[] = [];

        // 从任务元数据中获取依赖
        const dependencies = task.metadata?.dependencies as string[] | undefined;
        
        if (dependencies && dependencies.length > 0) {
            for (const depTaskId of dependencies) {
                // 检查依赖任务是否还在队列或正在执行
                const inQueue = context.queue.some(t => t.id === depTaskId);
                const isRunning = context.running.has(depTaskId);

                if (inQueue || isRunning) {
                    conflicts.push({
                        type: 'dependency',
                        taskId: task.id,
                        conflictingTaskId: depTaskId,
                        message: `Task depends on ${depTaskId} which is ${isRunning ? 'running' : 'queued'}`,
                        resolvable: true,
                        estimatedResolutionTime: isRunning ? 10000 : 20000
                    });
                }
            }
        }

        return conflicts;
    }

    /**
     * 获取任务需要的资源
     */
    private getRequiredResources(task: Task): string[] {
        const resources: string[] = [];

        // 从任务参数中提取资源需求
        if (task.params.deviceId) {
            resources.push(`device:${task.params.deviceId}`);
        }

        if (task.params.targetId) {
            resources.push(`target:${task.params.targetId}`);
        }

        if (task.params.filePath) {
            resources.push(`file:${task.params.filePath}`);
        }

        if (task.params.sceneId) {
            resources.push(`scene:${task.params.sceneId}`);
        }

        // 从元数据中提取
        const metaResources = task.metadata?.resources as string[] | undefined;
        if (metaResources) {
            resources.push(...metaResources);
        }

        return resources;
    }
}
