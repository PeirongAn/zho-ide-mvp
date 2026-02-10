/**
 * 常量定义
 */
export namespace BottomNormConstants {
    export const WIDGET_ID = 'bottom-norm-widget';
    export const WIDGET_LABEL = 'Bottom Panel';
    export const DEFAULT_URL = 'http://localhost:81/';
}

/**
 * 命令定义
 */
export namespace BottomNormCommands {
    export const TOGGLE = {
        id: 'bottom-norm:toggle',
        label: 'Toggle Bottom Panel'
    };

    export const SET_URL = {
        id: 'bottom-norm:set-url',
        label: 'Set URL for Bottom Panel'
    };
}

/**
 * 配置接口
 */
export interface BottomNormConfig {
    defaultUrl: string;
    enableRefresh: boolean;
    enableNavigation: boolean;
    height?: number;
}