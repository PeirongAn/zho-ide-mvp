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

    return (
        <div className={`entity-card ${isHistorical ? 'historical' : ''}`}>
            <div className="entity-card-header">
                <span className={`entity-card-icon ${icon}`} />
                <span className="entity-card-name" title={entity.id}>{entity.name}</span>
            </div>
        </div>
    );
};
