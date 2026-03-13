import React from "react";
import { HumanCard } from "./HumanCard";
import { MachineCard } from "./MachineCard";
import { ObjectCard } from "./ObjectCard";
import { TaskCard } from "./TaskCard";

export type RoleStatus = "success" | "failed" | "pending";

export type ApprovalStatus =
  | "pending"
  | "approved"
  | "rejected"
  | "auto_approved";

const APPROVAL_DOT_COLORS: Record<ApprovalStatus, string> = {
  pending: "#ffb300",
  approved: "#00C950",
  rejected: "#ef5350",
  auto_approved: "#9e9e9e",
};

const ROLE_DOT_COLORS: Record<RoleStatus, string> = {
  pending: "#ffb300",
  success: "#00C950",
  failed: "#ef5350",
};

interface StatusCardEntity {
  description: string;
  approvalStatus: ApprovalStatus;
}

interface StatusCardProps {
  category: "human" | "machine" | "object" | "task";
  status: any;
}

const categoryColors = {
  human: "#2196F3",
  machine: "#4CAF50",
  object: "#FF9800",
  task: "#4F39F6",
};

const StatusCard: React.FC<StatusCardProps> = ({
  category,
  status,
}) => {
  const getIcon = () => {
    if (category === "human") {
      return (
        <svg
          width="24"
          height="24"
          viewBox="0 0 24 24"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
        >
          <circle cx="12" cy="7" r="4" fill="white" />
          <path
            d="M12 13C7.58172 13 4 16.5817 4 21H20C20 16.5817 16.4183 13 12 13Z"
            fill="white"
          />
        </svg>
      );
    } else if (category === "machine") {
      return (
        <svg
          width="24"
          height="24"
          viewBox="0 0 24 24"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
        >
          <path
            d="M6 18L1 22V6C1 5.46957 1.21071 4.96086 1.58579 4.58579C1.96086 4.21071 2.46957 4 3 4H7L12 1L17 4H21C21.5304 4 22.0391 4.21071 22.4142 4.58579C22.7893 4.96086 23 5.46957 23 6V22L18 18M6 18V9H18V18M6 18H9M15 18H18"
            stroke="white"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M9 9V12M15 9V12"
            stroke="white"
            strokeWidth="2"
            strokeLinecap="round"
          />
          <circle cx="8" cy="7" r="1" fill="white" />
          <circle cx="16" cy="7" r="1" fill="white" />
        </svg>
      );
    } else {
      return (
        <img
          src="/object.png"
          alt="object"
          style={{ width: "24px", height: "24px" }}
        />
      );
    }
  };
  const humanData = {
    ...(status?.humanProfile || {}),
    pose: status?.humanStateUpdate?.pose || {},
  };
  const machineData = {
    ...status,
  };
  const objectData = {
    ...status,
  };
  const taskData = {
    ...status,
  };
  const cardContent = (category: string) => {
    if (category === "human") {
      return <HumanCard human={humanData} />;
    } else if (category === "machine") {
      return <MachineCard machine={machineData} />;
    } else if (category === "object") {
      return <ObjectCard object={objectData} />;
    } else {
      return <TaskCard task={taskData} />;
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
        {/* <div
          style={{
            width: "12px",
            height: "12px",
            borderRadius: "50%",
            backgroundColor: ROLE_DOT_COLORS[status],
            boxShadow: "0 0 0 3px rgba(255,255,255,0.3)",
          }}
        /> */}
      </div>
    </div>
  );
};

export default StatusCard;
