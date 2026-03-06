/**
 * AI Configuration Widget
 */

import * as React from 'react';
import { injectable, postConstruct } from '@theia/core/shared/inversify';
import { ReactWidget } from '@theia/core/lib/browser/widgets/react-widget';
import { Message } from '@theia/core/lib/browser/widgets/widget';
import { ExtractableWidget } from '@theia/core/lib/browser/widgets';
import { AIServiceConfig, DEFAULT_AI_CONFIG } from '../common/protocol';

import './style.css';

@injectable()
export class AIConfigWidget extends ReactWidget implements ExtractableWidget {
    static readonly ID = 'zho-ai-config';
    static readonly LABEL = 'AI Configuration';

    isExtractable: boolean = true;
    secondaryWindow: Window | undefined = undefined;

    protected config: AIServiceConfig = { ...DEFAULT_AI_CONFIG };
    protected connectionStatus: 'unknown' | 'checking' | 'connected' | 'disconnected' = 'unknown';
    protected statusMessage: string = '';

    @postConstruct()
    protected init(): void {
        this.id = AIConfigWidget.ID;
        this.title.label = AIConfigWidget.LABEL;
        this.title.caption = AIConfigWidget.LABEL;
        this.title.closable = true;
        this.title.iconClass = 'codicon codicon-hubot';

        this.update();
    }

    protected onActivateRequest(msg: Message): void {
        super.onActivateRequest(msg);
        this.node.focus();
    }

    protected handleProviderChange = (e: React.ChangeEvent<HTMLSelectElement>): void => {
        this.config.provider = e.target.value as AIServiceConfig['provider'];
        this.connectionStatus = 'unknown';
        this.update();
    };

    protected handleBaseUrlChange = (e: React.ChangeEvent<HTMLInputElement>): void => {
        this.config.baseUrl = e.target.value;
        this.update();
    };

    protected handleModelChange = (e: React.ChangeEvent<HTMLSelectElement>): void => {
        this.config.model = e.target.value;
        this.update();
    };

    protected handleTestConnection = async (): Promise<void> => {
        this.connectionStatus = 'checking';
        this.statusMessage = 'Testing connection...';
        this.update();

        try {
            if (this.config.provider === 'local') {
                this.connectionStatus = 'connected';
                this.statusMessage = 'Local mode - always available';
            } else if (this.config.provider === 'ollama') {
                const response = await fetch(`${this.config.baseUrl}/api/tags`);
                if (response.ok) {
                    const data = await response.json() as { models?: Array<{ name: string }> };
                    const modelCount = data.models?.length || 0;
                    this.connectionStatus = 'connected';
                    this.statusMessage = `Connected! ${modelCount} models available`;
                } else {
                    throw new Error('Connection failed');
                }
            } else {
                this.connectionStatus = 'disconnected';
                this.statusMessage = 'Provider not implemented yet';
            }
        } catch (error) {
            this.connectionStatus = 'disconnected';
            this.statusMessage = error instanceof Error ? error.message : 'Connection failed';
        }

        this.update();
    };

    protected render(): React.ReactNode {
        return (
            <div className="ai-config-container">
                <h3>AI Service Configuration</h3>
                
                <div className="config-section">
                    <label>Provider</label>
                    <select value={this.config.provider} onChange={this.handleProviderChange}>
                        <option value="local">Local Rules (Offline)</option>
                        <option value="ollama">Ollama (Local LLM)</option>
                        <option value="openai">OpenAI API</option>
                        <option value="coze">Coze API</option>
                    </select>
                    <span className="hint">
                        {this.config.provider === 'local' && 'Uses built-in rule matching, no external service needed'}
                        {this.config.provider === 'ollama' && 'Requires Ollama running locally'}
                        {this.config.provider === 'openai' && 'Requires OpenAI API key'}
                        {this.config.provider === 'coze' && 'Requires Coze API configuration'}
                    </span>
                </div>

                {this.config.provider === 'ollama' && (
                    <>
                        <div className="config-section">
                            <label>Ollama URL</label>
                            <input 
                                type="text" 
                                value={this.config.baseUrl} 
                                onChange={this.handleBaseUrlChange}
                                placeholder="http://localhost:11434"
                            />
                        </div>

                        <div className="config-section">
                            <label>Model</label>
                            <select value={this.config.model} onChange={this.handleModelChange}>
                                <option value="qwen2.5:3b">Qwen 2.5 3B (Recommended)</option>
                                <option value="qwen2.5:7b">Qwen 2.5 7B</option>
                                <option value="llama3.2:3b">Llama 3.2 3B</option>
                                <option value="mistral:7b">Mistral 7B</option>
                                <option value="deepseek-coder:6.7b">DeepSeek Coder 6.7B</option>
                            </select>
                        </div>
                    </>
                )}

                {this.config.provider === 'openai' && (
                    <div className="config-section">
                        <label>API Key</label>
                        <input 
                            type="password" 
                            placeholder="sk-..."
                            onChange={(e) => { this.config.apiKey = e.target.value; }}
                        />
                    </div>
                )}

                <div className="config-actions">
                    <button 
                        className="test-btn" 
                        onClick={this.handleTestConnection}
                        disabled={this.connectionStatus === 'checking'}
                    >
                        {this.connectionStatus === 'checking' ? 'Testing...' : 'Test Connection'}
                    </button>
                    
                    <span className={`status ${this.connectionStatus}`}>
                        {this.connectionStatus === 'connected' && '✓ '}
                        {this.connectionStatus === 'disconnected' && '✗ '}
                        {this.statusMessage}
                    </span>
                </div>

                <div className="config-section info">
                    <h4>Quick Start</h4>
                    <ol>
                        <li>Install Ollama: <code>https://ollama.com/download</code></li>
                        <li>Pull a model: <code>ollama pull qwen2.5:3b</code></li>
                        <li>Start Ollama: <code>ollama serve</code></li>
                        <li>Test connection above</li>
                    </ol>
                </div>
            </div>
        );
    }
}
