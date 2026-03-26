export const HYPERGRAPH_PANEL_ID = 'zho-hypergraph-panel';
export const HYPERGRAPH_PANEL_LABEL = '超图 HyperGraph';

export const HypergraphPanelCommands = {
    TOGGLE: {
        id: 'zho.hypergraphPanel.toggle',
        label: '切换超图面板',
    },
    REFRESH: {
        id: 'zho.hypergraphPanel.refresh',
        label: '刷新超图',
    },
};

export interface HypergraphNodeData {
    kind: string;
    attrs: Record<string, any>;
}

export interface HypergraphEdgeData {
    kind: string;
    nodes: string[];
    weight: number;
    attrs: Record<string, any>;
}

export interface HypergraphData {
    nodes: Record<string, HypergraphNodeData>;
    edges: Record<string, HypergraphEdgeData>;
}

export interface HypergraphStats {
    total_nodes: number;
    total_edges: number;
    node_kinds: Record<string, number>;
    edge_kinds: Record<string, number>;
}
