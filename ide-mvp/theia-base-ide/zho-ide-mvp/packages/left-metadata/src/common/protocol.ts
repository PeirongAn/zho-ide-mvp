/**
 * 常量定义
 */
export namespace LeftMetadataConstants {
    export const WIDGET_ID = 'left-metadata-widget';
    export const WIDGET_LABEL = '人机物Metadata';
    export const DEFAULT_URL = 'http://localhost:81/';
}

/**
 * 命令定义
 */
export namespace LeftMetadataCommands {
    export const TOGGLE = {
        id: 'left-metadata:toggle',
        label: 'Toggle Left Panel'
    };

    export const SET_URL = {
        id: 'left-metadata:set-url',
        label: 'Set URL for Left Panel'
    };
}

/**
 * 配置接口
 */
export interface LeftMetadataConfig {
    defaultUrl: string;
    enableRefresh: boolean;
    enableNavigation: boolean;
    height?: number;
}