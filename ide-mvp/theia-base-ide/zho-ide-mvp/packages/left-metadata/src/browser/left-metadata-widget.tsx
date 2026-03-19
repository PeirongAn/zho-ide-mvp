import { injectable, inject, optional, postConstruct } from '@theia/core/shared/inversify';
import { ReactWidget } from '@theia/core/lib/browser/widgets/react-widget';
import { Message } from '@theia/core/lib/browser/widgets/widget';
import { ExtractableWidget } from '@theia/core/lib/browser/widgets';
import * as React from 'react';
import { LeftMetadataConstants } from '../common/protocol';
import { NodePanelService } from 'zho-node-panel/lib/browser/node-panel-service';
import { DisposableCollection } from '@theia/core';

interface OntologyNode {
    name: string;
    aliases?: string[];
    children?: OntologyNode[];
}

interface UtilityWeights {
    robot: Record<string, number>;
    human: Record<string, number>;
}

@injectable()
export class LeftMetadataWidget extends ReactWidget implements ExtractableWidget {

    static readonly ID = LeftMetadataConstants.WIDGET_ID;
    static readonly LABEL = LeftMetadataConstants.WIDGET_LABEL;

    isExtractable: boolean = true;
    secondaryWindow: Window | undefined = undefined;

    private url: string = LeftMetadataConstants.DEFAULT_URL;

    @inject(NodePanelService) @optional()
    protected readonly nodePanelService: NodePanelService | undefined;

    protected readonly disposables = new DisposableCollection();

    protected activeTab: 'ontology' | 'iframe' = 'ontology';
    protected ontologyTree: OntologyNode[] = [];
    protected utilityWeights: UtilityWeights = { robot: {}, human: {} };
    protected expandedNodes: Set<string> = new Set();
    protected editingWeight: { section: 'robot' | 'human'; key: string } | null = null;
    protected editingValue: string = '';
    protected selectedEntityId: string | null = null;
    protected selectedEntityCaps: any[] = [];
    protected selectedEntityName: string = '';
    protected selectedEntityCategory: string = '';

    constructor() {
        super();
        this.id = LeftMetadataWidget.ID;
        this.title.label = LeftMetadataWidget.LABEL;
        this.title.caption = LeftMetadataWidget.LABEL;
        this.title.closable = false;
        this.title.iconClass = 'codicon codicon-globe';
        this.addClass('left-metadata-widget');
    }

    @postConstruct()
    protected init(): void {
        if (this.nodePanelService) {
            this.disposables.push(
                (this.nodePanelService as any).onCapabilityGraphSnapshot?.((data: any) => {
                    if (data?.ontology) {
                        this.ontologyTree = this.buildTreeFromTaxonomy(data.ontology.taxonomy || {});
                    }
                    if (data?.utility_weights) {
                        this.utilityWeights = data.utility_weights;
                    }
                    this.update();
                }) ?? { dispose: () => {} }
            );

            this.disposables.push(
                (this.nodePanelService as any).onPipelineConfig?.((data: any) => {
                    this.update();
                }) ?? { dispose: () => {} }
            );

            if ((this.nodePanelService as any).onEntitySelected) {
                this.disposables.push(
                    (this.nodePanelService as any).onEntitySelected((selection: any) => {
                        if (selection) {
                            this.selectedEntityId = selection.entityId;
                            const node = selection.node;
                            this.selectedEntityCaps = node?.structuredCapabilities || [];
                            this.selectedEntityName = node?.displayName || selection.entityId;
                            this.selectedEntityCategory = node?.category || node?.nodeType || 'unknown';
                        } else {
                            this.selectedEntityId = null;
                            this.selectedEntityCaps = [];
                            this.selectedEntityName = '';
                            this.selectedEntityCategory = '';
                        }
                        this.update();
                    })
                );
            }
        }

        this.update();
    }

    protected buildTreeFromTaxonomy(taxonomy: Record<string, any>): OntologyNode[] {
        const convert = (key: string, value: any): OntologyNode => {
            const node: OntologyNode = { name: key };
            if (value && typeof value === 'object') {
                if (value.aliases) node.aliases = value.aliases;
                const childKeys = Object.keys(value).filter(k => k !== 'aliases' && typeof value[k] === 'object');
                if (childKeys.length > 0) {
                    node.children = childKeys.map(ck => convert(ck, value[ck]));
                }
            }
            return node;
        };
        return Object.entries(taxonomy).map(([k, v]) => convert(k, v));
    }

    protected renderOntologyNode(node: OntologyNode, depth: number = 0): React.ReactNode {
        const hasChildren = node.children && node.children.length > 0;
        const expanded = this.expandedNodes.has(node.name);

        return (
            <div key={node.name} style={{ marginLeft: depth * 16 } as any}>
                <div
                    style={{
                        display: 'flex', alignItems: 'center', gap: 4,
                        padding: '2px 4px', cursor: hasChildren ? 'pointer' : 'default',
                        fontSize: 12, color: 'var(--theia-foreground)',
                        borderRadius: 3,
                    } as any}
                    onClick={() => {
                        if (hasChildren) {
                            if (expanded) this.expandedNodes.delete(node.name);
                            else this.expandedNodes.add(node.name);
                            this.update();
                        }
                    }}
                >
                    {hasChildren && (
                        <span className={`codicon codicon-chevron-${expanded ? 'down' : 'right'}`}
                            style={{ fontSize: 10, flexShrink: 0 } as any} />
                    )}
                    {!hasChildren && <span style={{ width: 10 } as any} />}
                    <span className="codicon codicon-symbol-class" style={{ fontSize: 11, color: '#42a5f5' } as any} />
                    <span style={{ fontWeight: depth === 0 ? 600 : 400 } as any}>{node.name}</span>
                    {node.aliases && node.aliases.length > 0 && (
                        <span style={{ fontSize: 10, color: '#888', marginLeft: 4 } as any}>
                            ({node.aliases.join(', ')})
                        </span>
                    )}
                </div>
                {expanded && hasChildren && node.children!.map(child => this.renderOntologyNode(child, depth + 1))}
            </div>
        );
    }

    protected renderWeightsEditor(section: 'robot' | 'human', weights: Record<string, number>): React.ReactNode {
        return (
            <div style={{ marginBottom: 8 } as any}>
                <div style={{ fontSize: 11, fontWeight: 600, color: '#aaa', marginBottom: 4 } as any}>
                    {section === 'robot' ? '机器人' : '人类'} 效用权重
                </div>
                {Object.entries(weights).map(([key, value]) => {
                    const isEditing = this.editingWeight?.section === section && this.editingWeight?.key === key;
                    return (
                        <div key={key} style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '2px 0', fontSize: 11 } as any}>
                            <span style={{ flex: 1, color: 'var(--theia-foreground)' } as any}>{key}</span>
                            {isEditing ? (
                                <input
                                    type="number"
                                    step="0.05"
                                    min="0"
                                    max="1"
                                    value={this.editingValue}
                                    onChange={e => { this.editingValue = e.target.value; this.update(); }}
                                    onBlur={() => {
                                        const num = parseFloat(this.editingValue);
                                        if (!isNaN(num) && num >= 0 && num <= 1) {
                                            weights[key] = num;
                                            if (this.nodePanelService) {
                                                this.nodePanelService.sendMessage({
                                                    type: 'update_utility_weights',
                                                    data: { section, key, value: num },
                                                });
                                            }
                                        }
                                        this.editingWeight = null;
                                        this.update();
                                    }}
                                    onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
                                    style={{
                                        width: 50, padding: '1px 4px', fontSize: 11,
                                        background: 'var(--theia-input-background)',
                                        color: 'var(--theia-input-foreground)',
                                        border: '1px solid var(--theia-input-border, #555)',
                                        borderRadius: 3,
                                    } as any}
                                    autoFocus
                                />
                            ) : (
                                <span
                                    style={{ cursor: 'pointer', padding: '1px 6px', borderRadius: 3, background: '#2a2a3a', color: '#90caf9', fontWeight: 600 } as any}
                                    onClick={() => {
                                        this.editingWeight = { section, key };
                                        this.editingValue = String(value);
                                        this.update();
                                    }}
                                >
                                    {value.toFixed(2)}
                                </span>
                            )}
                        </div>
                    );
                })}
            </div>
        );
    }

    protected renderEntityCapabilityDetail(): React.ReactNode {
        if (!this.selectedEntityId) {
            return (
                <div style={{ fontSize: 11, color: '#888', padding: '8px 0' } as any}>
                    在实体面板中点击实体查看能力详情
                </div>
            );
        }

        const MODE_COLORS: Record<string, { bg: string; fg: string; label: string }> = {
            autonomous:     { bg: '#1b5e20', fg: '#81c784', label: '自主' },
            supervised:     { bg: '#e65100', fg: '#ffb74d', label: '监督' },
            remote_control: { bg: '#b71c1c', fg: '#ef9a9a', label: '遥控' },
        };

        const catIcons: Record<string, string> = {
            human: 'codicon-person', machine: 'codicon-server', object: 'codicon-package',
        };
        const catIcon = catIcons[this.selectedEntityCategory] || 'codicon-symbol-misc';

        return (
            <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 6 } as any}>
                    <span className={`codicon ${catIcon}`} style={{ fontSize: 13 } as any} />
                    <span style={{ fontWeight: 600, fontSize: 12, color: 'var(--theia-foreground)' } as any}>
                        {this.selectedEntityName}
                    </span>
                    <span style={{ fontSize: 10, color: '#888', marginLeft: 'auto' } as any}>
                        {this.selectedEntityCategory}
                    </span>
                </div>

                {this.selectedEntityCaps.length === 0 ? (
                    <div style={{ fontSize: 11, color: '#888' } as any}>该实体无结构化能力数据</div>
                ) : (
                    this.selectedEntityCaps.map((cap: any, idx: number) => {
                        const mode = cap.params?.mode as string | undefined;
                        const proficiency = cap.params?.proficiency as number | undefined;
                        const modeStyle = mode ? MODE_COLORS[mode] : undefined;

                        return (
                            <div key={cap.id || idx} style={{
                                marginBottom: 6, padding: '5px 8px', borderRadius: 4,
                                background: '#1e1e2e', border: '1px solid #333',
                            } as any}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 3 } as any}>
                                    <span style={{ fontWeight: 600, fontSize: 11, color: '#90caf9' } as any}>
                                        {cap.name || cap.id}
                                    </span>
                                    {cap.type && cap.type !== 'generic' && (
                                        <span style={{ fontSize: 9, color: '#666', background: '#2a2a3a', padding: '1px 4px', borderRadius: 2 } as any}>
                                            {cap.type}
                                        </span>
                                    )}
                                    {modeStyle && (
                                        <span style={{
                                            fontSize: 9, padding: '1px 6px', borderRadius: 3,
                                            background: modeStyle.bg, color: modeStyle.fg, fontWeight: 600,
                                            marginLeft: 'auto',
                                        } as any}>
                                            {modeStyle.label}
                                        </span>
                                    )}
                                </div>
                                {proficiency !== undefined && (
                                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 2 } as any}>
                                        <span style={{ fontSize: 10, color: '#888', width: 50, flexShrink: 0 } as any}>熟练度</span>
                                        <div style={{
                                            flex: 1, height: 6, borderRadius: 3,
                                            background: '#333', overflow: 'hidden',
                                        } as any}>
                                            <div style={{
                                                width: `${proficiency * 100}%`, height: '100%', borderRadius: 3,
                                                background: proficiency > 0.7 ? '#4caf50' : proficiency > 0.4 ? '#ff9800' : '#f44336',
                                            } as any} />
                                        </div>
                                        <span style={{ fontSize: 10, color: '#aaa', width: 30, textAlign: 'right' } as any}>
                                            {(proficiency * 100).toFixed(0)}%
                                        </span>
                                    </div>
                                )}
                                {cap.params && Object.keys(cap.params).filter(k => k !== 'mode' && k !== 'proficiency').length > 0 && (
                                    <div style={{ marginTop: 3, fontSize: 10, color: '#888' } as any}>
                                        {Object.entries(cap.params)
                                            .filter(([k]) => k !== 'mode' && k !== 'proficiency')
                                            .map(([k, v]) => (
                                                <span key={k} style={{ marginRight: 8 } as any}>
                                                    {k}: <span style={{ color: '#aaa' } as any}>{String(v)}</span>
                                                </span>
                                            ))}
                                    </div>
                                )}
                            </div>
                        );
                    })
                )}
            </div>
        );
    }

    protected render(): React.ReactNode {
        return (
            <div className='left-metadata-container' style={{ width: '100%', height: '100%', display: 'flex', flexDirection: 'column', overflow: 'hidden' } as any}>
                {/* Tab bar */}
                <div style={{ display: 'flex', borderBottom: '1px solid var(--theia-panel-border, #444)', flexShrink: 0 } as any}>
                    <button
                        style={{
                            flex: 1, padding: '6px', fontSize: 11, cursor: 'pointer',
                            background: this.activeTab === 'ontology' ? 'var(--theia-editor-background)' : 'transparent',
                            color: this.activeTab === 'ontology' ? 'var(--theia-foreground)' : '#888',
                            border: 'none', borderBottom: this.activeTab === 'ontology' ? '2px solid #42a5f5' : '2px solid transparent',
                            fontWeight: this.activeTab === 'ontology' ? 600 : 400,
                        } as any}
                        onClick={() => { this.activeTab = 'ontology'; this.update(); }}
                    >
                        能力本体
                    </button>
                    <button
                        style={{
                            flex: 1, padding: '6px', fontSize: 11, cursor: 'pointer',
                            background: this.activeTab === 'iframe' ? 'var(--theia-editor-background)' : 'transparent',
                            color: this.activeTab === 'iframe' ? 'var(--theia-foreground)' : '#888',
                            border: 'none', borderBottom: this.activeTab === 'iframe' ? '2px solid #42a5f5' : '2px solid transparent',
                            fontWeight: this.activeTab === 'iframe' ? 600 : 400,
                        } as any}
                        onClick={() => { this.activeTab = 'iframe'; this.update(); }}
                    >
                        元数据
                    </button>
                </div>

                {this.activeTab === 'ontology' ? (
                    <div style={{ flex: 1, overflow: 'auto', padding: '8px' } as any}>
                        {/* Ontology tree */}
                        <div style={{ marginBottom: 12 } as any}>
                            <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 6, color: 'var(--theia-foreground)' } as any}>
                                <span className="codicon codicon-type-hierarchy" style={{ marginRight: 4 } as any} />
                                能力本体树
                            </div>
                            {this.ontologyTree.length === 0 ? (
                                <div style={{ fontSize: 11, color: '#888', padding: '8px 0' } as any}>
                                    等待能力超图快照...
                                </div>
                            ) : (
                                this.ontologyTree.map(node => this.renderOntologyNode(node))
                            )}
                        </div>

                        {/* Utility weights editor */}
                        <div style={{ borderTop: '1px solid #333', paddingTop: 8 } as any}>
                            <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 6, color: 'var(--theia-foreground)' } as any}>
                                <span className="codicon codicon-settings-gear" style={{ marginRight: 4 } as any} />
                                效用权重配置
                            </div>
                            {Object.keys(this.utilityWeights.robot).length === 0 && Object.keys(this.utilityWeights.human).length === 0 ? (
                                <div style={{ fontSize: 11, color: '#888', padding: '8px 0' } as any}>
                                    等待权重数据...
                                </div>
                            ) : (
                                <>
                                    {this.renderWeightsEditor('robot', this.utilityWeights.robot)}
                                    {this.renderWeightsEditor('human', this.utilityWeights.human)}
                                </>
                            )}
                        </div>

                        {/* Entity capability detail */}
                        <div style={{ borderTop: '1px solid #333', paddingTop: 8 } as any}>
                            <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 6, color: 'var(--theia-foreground)' } as any}>
                                <span className="codicon codicon-symbol-property" style={{ marginRight: 4 } as any} />
                                实体能力详情
                            </div>
                            {this.renderEntityCapabilityDetail()}
                        </div>
                    </div>
                ) : (
                    <div style={{ flex: 1, overflow: 'hidden' } as any}>
                        <iframe
                            id='left-metadata-iframe'
                            src={this.url}
                            title='Left Metadata'
                            sandbox='allow-same-origin allow-scripts allow-popups allow-forms'
                            allowFullScreen
                            style={{
                                width: '100%',
                                height: '100%',
                                border: 'none',
                                backgroundColor: 'white'
                            }}
                        />
                    </div>
                )}
            </div>
        );
    }

    protected onActivateRequest(msg: Message): void {
        super.onActivateRequest(msg);
        this.update();
    }

    public setUrl(url: string): void {
        this.url = url;
        this.update();
    }

    public getUrl(): string {
        return this.url;
    }

    dispose(): void {
        this.disposables.dispose();
        super.dispose();
    }
}
