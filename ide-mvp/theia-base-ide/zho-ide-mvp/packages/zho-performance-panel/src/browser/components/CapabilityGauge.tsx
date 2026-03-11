/**
 * CapabilityGauge — 展示实体各能力的 reliability 分数
 *
 * 使用简洁的水平条形图样式，每个能力一行，颜色根据 reliability 值变化。
 */

import * as React from 'react';

export interface CapabilityReliabilityInfo {
    capabilityId: string;
    capabilityName: string;
    reliability: number;
    enabled: boolean;
    recentHistory?: string;
}

export interface CapabilityGaugeProps {
    entityName: string;
    capabilities: CapabilityReliabilityInfo[];
}

function reliabilityColor(r: number): string {
    if (r >= 0.8) return '#00B05D';
    if (r >= 0.5) return '#ffb74d';
    return '#ef5350';
}

export const CapabilityGauge: React.FC<CapabilityGaugeProps> = ({ entityName, capabilities }) => {
    if (capabilities.length === 0) return null;

    return (
        <div className="cap-gauge">
            <div className="cap-gauge-header">
                <span className="cap-gauge-title">能力可靠性: {entityName}</span>
            </div>
            <div className="cap-gauge-list">
                {capabilities.map(cap => (
                    <div key={cap.capabilityId} className={`cap-gauge-item ${!cap.enabled ? 'cap-disabled' : ''}`}>
                        <div className="cap-gauge-row">
                            <span className="cap-gauge-name">{cap.capabilityName}</span>
                            <span
                                className="cap-gauge-value"
                                style={{ color: reliabilityColor(cap.reliability) }}
                            >
                                {cap.enabled ? `${(cap.reliability * 100).toFixed(0)}%` : '已禁用'}
                            </span>
                        </div>
                        <div className="cap-gauge-bar-bg">
                            <div
                                className="cap-gauge-bar-fill"
                                style={{
                                    width: `${cap.reliability * 100}%`,
                                    backgroundColor: reliabilityColor(cap.reliability),
                                }}
                            />
                        </div>
                        {cap.recentHistory && (
                            <span className="cap-gauge-history">{cap.recentHistory}</span>
                        )}
                    </div>
                ))}
            </div>
        </div>
    );
};
