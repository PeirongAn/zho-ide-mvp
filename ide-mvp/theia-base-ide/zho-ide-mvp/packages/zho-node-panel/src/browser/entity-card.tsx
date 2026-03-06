import * as React from 'react';
import { EntityMeta } from '../common/protocol';

const CATEGORY_ICONS: Record<string, string> = {
    human: 'codicon codicon-person',
    machine: 'codicon codicon-server',
    object: 'codicon codicon-package',
};

interface EntityCardProps {
    entity: EntityMeta;
    isHistorical?: boolean;
}

export const EntityCard: React.FC<EntityCardProps> = ({ entity, isHistorical }) => {
    const icon = CATEGORY_ICONS[entity.category] || CATEGORY_ICONS.object;
    const om = entity.objectMeta;

    return (
        <div className={`entity-card ${isHistorical ? 'historical' : ''}`}>
            <div className="entity-card-header">
                <span className={`entity-card-icon ${icon}`} />
                <span className="entity-card-name" title={entity.id}>{entity.name}</span>
                {om?.objectType && om.objectType !== 'object' && om.objectType !== 'obstacle' && (
                    <span className="entity-card-tag">{om.objectType}</span>
                )}
                {entity.state && entity.state !== 'IDLE' && (
                    <span className="entity-card-state">{entity.state}</span>
                )}
                {isHistorical && (
                    <span className="entity-card-badge">历史</span>
                )}
            </div>
            {entity.position && (
                <div className="entity-card-meta">
                    <span className="entity-card-pos">
                        ({entity.position.x.toFixed(0)}, {entity.position.y.toFixed(0)}, {entity.position.z.toFixed(0)})
                    </span>
                </div>
            )}
            {om && (
                <div className="entity-card-object-meta">
                    {om.extent && (
                        <span className="entity-card-dim" title="尺寸 (半宽×半深×半高)">
                            {om.extent.x.toFixed(0)}×{om.extent.y.toFixed(0)}×{om.extent.z.toFixed(0)}
                        </span>
                    )}
                    {om.material && <span className="entity-card-mat">{om.material}</span>}
                    {om.isStatic && <span className="entity-card-flag">静态</span>}
                    {om.traversable && <span className="entity-card-flag traversable">可穿越</span>}
                </div>
            )}
        </div>
    );
};
