/**
 * 节点面板通用协议定义
 */

export const ZHO_NODE_PANEL_ID = 'zho-node-panel';
export const ZHO_NODE_PANEL_LABEL = '节点监控';

// 别名导出，保持兼容
export const NODE_PANEL_ID = ZHO_NODE_PANEL_ID;
export const NODE_PANEL_LABEL = ZHO_NODE_PANEL_LABEL;

export interface NodeInfo {
    nodeId: string;
    nodeType: string;
    online: boolean;
    lastHeartbeat: number;
    capabilities?: string[];
}

export const NodePanelCommands = {
    TOGGLE: {
        id: 'zho.nodePanel.toggle',
        label: '切换节点监控面板'
    },
    REFRESH: {
        id: 'zho.nodePanel.refresh',
        label: '刷新节点列表'
    }
};
