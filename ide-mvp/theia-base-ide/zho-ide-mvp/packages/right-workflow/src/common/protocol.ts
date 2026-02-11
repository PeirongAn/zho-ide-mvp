/**
 * 常量定义
 */
export namespace RightWorkflowConstants {
    export const WIDGET_ID = 'right-workflow-widget';
    export const WIDGET_LABEL = '任务编排';
    export const DEFAULT_URL = 'http://localhost:81/';
}

/**
 * 命令定义
 */
export namespace RightWorkflowCommands {
    export const TOGGLE = {
        id: 'right-workflow:toggle',
        label: 'Toggle Right Panel'
    };

    export const SET_URL = {
        id: 'right-workflow:set-url',
        label: 'Set URL for Right Panel'
    };
}

/**
 * 配置接口
 */
export interface RightWorkflowConfig {
    defaultUrl: string;
    enableRefresh: boolean;
    enableNavigation: boolean;
    height?: number;
}