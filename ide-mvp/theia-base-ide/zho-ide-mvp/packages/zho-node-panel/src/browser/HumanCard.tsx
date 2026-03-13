import { User, Brain, Users, Activity } from "lucide-react";
import {
  HumanProfile,
  HumanRole,
  SkillLevel,
  EntityLifecycleState,
} from "./proto-types";
import * as Progress from "@radix-ui/react-progress";
import * as Tooltip from "@radix-ui/react-tooltip";
import React = require("react");

interface HumanCardProps {
  human: HumanProfile;
}

const roleIcons = {
  ROLE_OPERATOR: User,
  ROLE_COMMANDER: Users,
  ROLE_OBSERVER: Activity,
  ROLE_NPC: User,
};

const stateColors: Record<EntityLifecycleState, string> = {
  [EntityLifecycleState.ELS_IDLE]: "bg-gray-400",
  [EntityLifecycleState.ELS_MOVING]: "bg-blue-500",
  [EntityLifecycleState.ELS_WORKING]: "bg-green-500",
  [EntityLifecycleState.ELS_STUCK]: "bg-orange-500",
  [EntityLifecycleState.ELS_ERROR]: "bg-red-500",
  [EntityLifecycleState.ELS_CHARGING]: "bg-yellow-500",
  [EntityLifecycleState.ELS_DEAD]: "bg-black",
  [EntityLifecycleState.ELS_DESTROYED]: "bg-red-800",
  [EntityLifecycleState.ELS_DISCONNECTED]: "bg-gray-600",
};

export function HumanCard({ human }: HumanCardProps) {
  //@ts-ignore
  const RoleIcon =
    human?.role === HumanRole.ROLE_OPERATOR
      ? User
      : human?.role === HumanRole.ROLE_COMMANDER
        ? Users
        : human?.role === HumanRole.ROLE_OBSERVER
          ? Activity
          : User;
  const cognitiveLoadColor =
    (human?.cognitive_load || 0) > 0.8
      ? "bg-red-500"
      : (human?.cognitive_load || 0) > 0.5
        ? "bg-yellow-500"
        : "bg-green-500";

  return (
    <Tooltip.Provider>
      <div className="w-full bg-white border border-gray-300 rounded-lg shadow-sm overflow-hidden flex flex-col">
        {/* Header */}
        <div className="bg-blue-600 text-white px-1.5 py-1 flex items-center justify-between">
          <RoleIcon className="w-3 h-3" />
          <span className="text-[8px] font-medium truncate flex-1 ml-0.5">
            人
          </span>
          {human?.state && (
            <Tooltip.Root>
              <Tooltip.Trigger asChild>
                <div
                  className={`w-1.5 h-1.5 rounded-full ${stateColors[human?.state]}`}
                />
              </Tooltip.Trigger>
              <Tooltip.Portal>
                <Tooltip.Content className="bg-gray-900 text-white text-[10px] px-2 py-1 rounded">
                  {human?.state}
                  <Tooltip.Arrow className="fill-gray-900" />
                </Tooltip.Content>
              </Tooltip.Portal>
            </Tooltip.Root>
          )}
        </div>

        {/* Content */}
        <div className="flex-1 p-1.5 overflow-hidden flex flex-col gap-1">
          {/* ID & Name */}
          <div>
            <Tooltip.Root>
              <Tooltip.Trigger asChild>
                <div className="text-[9px] font-semibold text-gray-900 truncate">
                  {human?.display_name}
                </div>
              </Tooltip.Trigger>
              <Tooltip.Portal>
                <Tooltip.Content className="bg-gray-900 text-white text-[10px] px-2 py-1 rounded">
                  {human?.entity_id}
                  <Tooltip.Arrow className="fill-gray-900" />
                </Tooltip.Content>
              </Tooltip.Portal>
            </Tooltip.Root>
            <div className="text-[7px] text-gray-500 truncate">
              {human?.entity_id}
            </div>
          </div>

          {/* Role */}
          <div className="bg-blue-50 rounded px-1 py-0.5">
            <div className="text-[6px] text-gray-500">角色</div>
            <div className="text-[8px] font-medium text-blue-700">
              {human?.role}
            </div>
          </div>

          {/* Skill Level */}
          <div className="bg-purple-50 rounded px-1 py-0.5">
            <div className="text-[6px] text-gray-500">技能熟练度</div>
            <div className="text-[8px] font-medium text-purple-700">
              {human?.skill_level}
            </div>
          </div>

          {/* Cognitive Load */}
          <div>
            <div className="text-[6px] text-gray-500 mb-0.5 flex items-center gap-0.5">
              <Brain className="w-2 h-2" />
              认知负荷 ({Math.round((human?.cognitive_load || 0) * 100)}%)
            </div>
            <Progress.Root className="h-1.5 w-full overflow-hidden rounded-full bg-gray-200">
              <Progress.Indicator
                className={`h-full transition-transform duration-300 ${cognitiveLoadColor}`}
                style={{
                  transform: `translateX(-${100 - (human?.cognitive_load || 0) * 100}%)`,
                }}
              />
            </Progress.Root>
          </div>

          {/* Position */}
          {human?.pose && (
            <div className="bg-gray-50 rounded px-1 py-0.5">
              <div className="text-[6px] text-gray-500">位置</div>
              <div className="text-[7px] text-gray-700 font-mono">
                {human?.pose?.x?.toFixed(1)}, {human?.pose?.y?.toFixed(1)},{" "}
                {human?.pose?.z?.toFixed(1)}
              </div>
            </div>
          )}

          {/* Supervised Entities */}
          {human?.supervised_entities?.length > 0 && (
            <div className="bg-green-50 rounded px-1 py-0.5">
              <div className="text-[6px] text-gray-500 mb-0.5">
                监管设备数 ({human?.supervised_entities?.length})
              </div>
              <div className="flex flex-col gap-0.5">
                {human?.supervised_entities.map((entity, index) => (
                  <Tooltip.Root key={index}>
                    <Tooltip.Trigger asChild>
                      <div className="text-[7px] text-green-700 truncate">
                        {entity}
                      </div>
                    </Tooltip.Trigger>
                    <Tooltip.Portal>
                      <Tooltip.Content className="bg-gray-900 text-white text-[10px] px-2 py-1 rounded">
                        {entity}
                        <Tooltip.Arrow className="fill-gray-900" />
                      </Tooltip.Content>
                    </Tooltip.Portal>
                  </Tooltip.Root>
                ))}
              </div>
            </div>
          )}

          {/* Custom Properties */}
          {Object.keys(human?.properties || {}).length > 0 && (
            <div className="bg-slate-50 rounded px-1 py-0.5">
              <div className="text-[6px] text-gray-500">
                属性 ({Object.keys(human?.properties || {}).length})
              </div>
              <Tooltip.Root>
                <Tooltip.Trigger asChild>
                  <div className="text-[7px] text-slate-700">
                    {human?.properties &&
                      Object.entries(human.properties).map(([key, value]) => (
                        <div key={key} className="truncate">
                          {key}: {value}
                        </div>
                      ))}
                  </div>
                </Tooltip.Trigger>
                <Tooltip.Portal>
                  <Tooltip.Content className="bg-gray-900 text-white text-[10px] px-2 py-1 rounded max-w-[200px]">
                    {Object.entries(human?.properties || {})
                      .map(([k, v]) => `${k}: ${v}`)
                      .join(", ")}
                    <Tooltip.Arrow className="fill-gray-900" />
                  </Tooltip.Content>
                </Tooltip.Portal>
              </Tooltip.Root>
            </div>
          )}
        </div>
      </div>
    </Tooltip.Provider>
  );
}
