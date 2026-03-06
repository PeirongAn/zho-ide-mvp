import * as React from 'react';
import {
    ReactFlow,
    Background,
    Controls,
    MiniMap,
    addEdge,
    useNodesState,
    useEdgesState,
    useReactFlow,
    type Connection,
    type Node,
    type Edge,
    type NodeTypes,
    ReactFlowProvider,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';

import { StartNode } from './node-types/start-node';
import { EndNode } from './node-types/end-node';
import { LLMNode } from './node-types/llm-node';
import { CodeNode } from './node-types/code-node';
import { QuestionNode } from './node-types/question-node';
import { ConditionNode } from './node-types/condition-node';
import { NodePalette } from './node-palette';
import { PropertyPanel } from './property-panel';
import {
    type WorkflowDefinition,
    type WfNodeType,
    type WfNodeData,
    genNodeId,
    genEdgeId,
    NODE_TYPE_META,
    createDefaultWorkflow,
} from './workflow-schema';

const nodeTypes: NodeTypes = {
    start: StartNode,
    end: EndNode,
    llm: LLMNode,
    code: CodeNode,
    question: QuestionNode,
    condition: ConditionNode,
} as unknown as NodeTypes;

export interface WorkflowDesignerProps {
    workflow?: WorkflowDefinition;
    onSave?: (wf: WorkflowDefinition) => void;
    onPublish?: (wf: WorkflowDefinition) => void;
    onRegister?: (wf: WorkflowDefinition) => void;
}

function DesignerInner({ workflow, onSave, onPublish, onRegister }: WorkflowDesignerProps): React.ReactElement {
    const initial = workflow ?? createDefaultWorkflow();
    const [wfMeta, setWfMeta] = React.useState({ id: initial.id, name: initial.name, description: initial.description, version: initial.version });
    const [nodes, setNodes, onNodesChange] = useNodesState(initial.nodes as Node[]);
    const [edges, setEdges, onEdgesChange] = useEdgesState(initial.edges as Edge[]);
    const [selectedNode, setSelectedNode] = React.useState<Node | null>(null);
    const [paletteCollapsed, setPaletteCollapsed] = React.useState(false);
    const reactFlowWrapper = React.useRef<HTMLDivElement>(null);
    const { screenToFlowPosition } = useReactFlow();
    const prevWfIdRef = React.useRef(initial.id);

    React.useEffect(() => {
        if (workflow && workflow.id !== prevWfIdRef.current) {
            prevWfIdRef.current = workflow.id;
            setWfMeta({ id: workflow.id, name: workflow.name, description: workflow.description, version: workflow.version });
            setNodes(workflow.nodes as Node[]);
            setEdges(workflow.edges as Edge[]);
            setSelectedNode(null);
        }
    }, [workflow, setNodes, setEdges]);

    const onConnect = React.useCallback((conn: Connection) => {
        setEdges(eds => addEdge({ ...conn, id: genEdgeId(conn.source!, conn.target!, conn.sourceHandle ?? undefined) }, eds));
    }, [setEdges]);

    const onDragOver = React.useCallback((e: React.DragEvent) => {
        e.preventDefault();
        e.stopPropagation();
        e.dataTransfer.dropEffect = 'move';
    }, []);

    const onDrop = React.useCallback((e: React.DragEvent) => {
        e.preventDefault();
        e.stopPropagation();
        const type = e.dataTransfer.getData('application/wfnode-type') as WfNodeType;
        if (!type) return;

        const meta = NODE_TYPE_META[type];
        const position = screenToFlowPosition({ x: e.clientX, y: e.clientY });

        const newNode: Node = {
            id: genNodeId(type),
            type,
            position,
            data: {
                label: meta.label,
                ...(type === 'llm' ? { model: 'qwen2.5:7b', systemPrompt: '', temperature: 0.3 } : {}),
                ...(type === 'code' ? { code: 'async function main({ params }) {\n  return params;\n}' } : {}),
                ...(type === 'question' ? { prompt: '请审批', options: ['APPROVE', 'REJECT'] } : {}),
                ...(type === 'condition' ? { expression: '' } : {}),
            },
        };
        setNodes(nds => [...nds, newNode]);
    }, [setNodes, screenToFlowPosition]);

    const onNodeClick = React.useCallback((_: React.MouseEvent, node: Node) => {
        setSelectedNode(node);
    }, []);

    const onPaneClick = React.useCallback(() => {
        setSelectedNode(null);
    }, []);

    const onNodeDataChange = React.useCallback((nodeId: string, patch: Partial<WfNodeData>) => {
        setNodes(nds => nds.map(n => n.id === nodeId ? { ...n, data: { ...n.data, ...patch } } : n));
        if (selectedNode && selectedNode.id === nodeId) {
            setSelectedNode(prev => prev ? { ...prev, data: { ...prev.data, ...patch } } : null);
        }
    }, [setNodes, selectedNode]);

    const buildDefinition = React.useCallback((): WorkflowDefinition => ({
        ...wfMeta,
        nodes: nodes.map(n => ({
            id: n.id,
            type: (n.type ?? 'start') as WfNodeType,
            position: n.position,
            data: n.data as WfNodeData,
        })),
        edges: edges.map(e => ({
            id: e.id,
            source: e.source,
            target: e.target,
            sourceHandle: e.sourceHandle ?? undefined,
            label: (e as any).label,
        })),
        createdAt: workflow?.createdAt ?? Date.now(),
        updatedAt: Date.now(),
    }), [wfMeta, nodes, edges, workflow]);

    const handleSave = () => onSave?.(buildDefinition());
    const handleRegister = () => onRegister?.(buildDefinition());
    const handlePublish = () => onPublish?.(buildDefinition());

    const onDeleteSelected = React.useCallback(() => {
        setNodes(nds => nds.filter(n => !n.selected || n.type === 'start'));
        setEdges(eds => eds.filter(e => !e.selected));
        setSelectedNode(null);
    }, [setNodes, setEdges]);

    React.useEffect(() => {
        const handler = (e: KeyboardEvent) => {
            if ((e.key === 'Delete' || e.key === 'Backspace') && !['INPUT', 'TEXTAREA'].includes((e.target as HTMLElement).tagName)) {
                onDeleteSelected();
            }
        };
        document.addEventListener('keydown', handler);
        return () => document.removeEventListener('keydown', handler);
    }, [onDeleteSelected]);

    return (
        <div className='wfd-designer'>
            <div className='wfd-toolbar'>
                <input
                    className='wfd-name-input'
                    value={wfMeta.name}
                    onChange={e => setWfMeta(m => ({ ...m, name: e.target.value }))}
                    title='工作流名称'
                />
                <div className='wfd-toolbar-actions'>
                    <button className='wfd-toolbar-btn' onClick={handleSave} title='保存'>
                        <span className='codicon codicon-save' />
                    </button>
                    <button className='wfd-toolbar-btn wfd-btn-register' onClick={handleRegister} title='注册到 Agent'>
                        <span className='codicon codicon-plug' />
                        <span>注册</span>
                    </button>
                    <button className='wfd-toolbar-btn wfd-btn-publish' onClick={handlePublish} title='发布到 Coze'>
                        <span className='codicon codicon-cloud-upload' />
                        <span>发布</span>
                    </button>
                </div>
            </div>
            <div className='wfd-content'>
                <NodePalette
                    collapsed={paletteCollapsed}
                    onToggle={() => setPaletteCollapsed(c => !c)}
                />
                <div
                    className='wfd-canvas'
                    ref={reactFlowWrapper}
                    onDrop={onDrop}
                    onDragOver={onDragOver}
                >
                    <ReactFlow
                        nodes={nodes}
                        edges={edges}
                        onNodesChange={onNodesChange}
                        onEdgesChange={onEdgesChange}
                        onConnect={onConnect}
                        onNodeClick={onNodeClick}
                        onPaneClick={onPaneClick}
                        nodeTypes={nodeTypes}
                        fitView
                        snapToGrid
                        snapGrid={[15, 15]}
                        deleteKeyCode={null}
                        proOptions={{ hideAttribution: true }}
                    >
                        <Background gap={15} />
                        <Controls showInteractive={false} />
                        <MiniMap
                            nodeStrokeWidth={3}
                            pannable
                            zoomable
                        />
                    </ReactFlow>
                </div>
            </div>
            {selectedNode && selectedNode.type && selectedNode.type !== 'start' && selectedNode.type !== 'end' && (
                <PropertyPanel
                    nodeId={selectedNode.id}
                    nodeType={selectedNode.type as WfNodeType}
                    data={selectedNode.data as WfNodeData}
                    onChange={onNodeDataChange}
                />
            )}
        </div>
    );
}

export function WorkflowDesigner(props: WorkflowDesignerProps): React.ReactElement {
    return (
        <ReactFlowProvider>
            <DesignerInner {...props} />
        </ReactFlowProvider>
    );
}
