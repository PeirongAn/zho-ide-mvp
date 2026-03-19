import * as React from "react";
import { useEffect } from "react";
import { EntityMeta } from "../common/protocol";
import { HumanCard } from "./HumanCard";
import { MachineCard } from "./MachineCard";
import { ObjectCard } from "./ObjectCard";
import { HumanProfile } from "./proto-types";

const CATEGORY_ICONS: Record<string, string> = {
  human: "codicon codicon-person",
  machine: "codicon codicon-server",
  object: "codicon codicon-package",
};

interface EntityCardProps {
  entity: EntityMeta;
  isHistorical?: boolean;
}

const categoryColors = {
  human: "#2196F3",
  machine: "#4CAF50",
  object: "#FF9800",
  task: "#4F39F6",
};

export const EntityCard: React.FC<EntityCardProps> = ({
  entity,
  isHistorical,
}) => {
  const icon = CATEGORY_ICONS[entity.category] || CATEGORY_ICONS.object;
  const category = entity?.category || "human";
  useEffect(() => {
    console.error("FFFFFF");
    console.error(JSON.stringify(entity));
  }, [entity]);

  const humanData = {
    ...entity,
    entity_id: entity?.id,
  };
  const machineData = {
    ...entity,
    entity_id: entity?.id,
  };
  const objectData = {
    ...entity,
    entity_id: entity?.id,
  };
  const taskData = {
    ...entity,
  };
  const cardContent = (category: string) => {
    if (category === "human") {
      //@ts-ignore
      return <HumanCard human={humanData} />;
    } else if (category === "machine") {
      //@ts-ignore
      return <MachineCard machine={machineData} />;
    } else if (category === "object") {
      //@ts-ignore
      return <ObjectCard object={objectData} />;
    } else {
      return (
        <div className={`entity-card ${isHistorical ? "historical" : ""}`}>
          <div className="entity-card-header">
            <span className={`entity-card-icon ${icon}`} />
            <span className="entity-card-name" title={entity.id}>
              {entity.display_name}
            </span>
          </div>
        </div>
      );
    }
  };

  return (
    <div
      style={{
        backgroundColor: "#f9f9f9",
        borderRadius: "8px",
        width: "100%",
        boxSizing: "border-box",
        overflow: "hidden",
        transition: "box-shadow 0.2s",
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          backgroundColor: categoryColors[category],
          color: "white",
          fontWeight: 600,
        }}
      >
        <div
          className="w-full"
          style={{ display: "flex", alignItems: "center", gap: "8px" }}
        >
          {cardContent(category)}
        </div>
      </div>
    </div>
  );
};
