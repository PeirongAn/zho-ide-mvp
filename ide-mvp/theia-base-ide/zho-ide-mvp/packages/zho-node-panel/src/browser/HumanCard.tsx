import React, { useState } from "react";
import {
  User,
  Brain,
  Users,
  Activity,
  ChevronDown,
  Zap,
  CheckCircle2,
  XCircle,
  Briefcase,
  Frown,
  Wifi,
  WifiOff,
  Battery,
} from "lucide-react";
import {
  HumanProfile,
  HumanRole,
  SkillLevel,
  EntityLifecycleState,
} from "./proto-types";
import * as Progress from "@radix-ui/react-progress";
import * as Tooltip from "@radix-ui/react-tooltip";
import * as Collapsible from "@radix-ui/react-collapsible";

interface HumanCardProps {
  human: HumanProfile;
}

const roleIcons = {
  ROLE_OPERATOR: User,
  ROLE_COMMANDER: Users,
  ROLE_OBSERVER: Activity,
  ROLE_NPC: User,
};

// Capability type colors
const capabilityTypeColors: Record<string, string> = {
  locomotion: "bg-blue-100 text-blue-700 border-blue-300",
  sensor: "bg-purple-100 text-purple-700 border-purple-300",
  actuator: "bg-orange-100 text-orange-700 border-orange-300",
  compute: "bg-cyan-100 text-cyan-700 border-cyan-300",
};

const stateColors: Record<string, string> = {
  ELS_IDLE: "bg-gray-400",
  ELS_MOVING: "bg-blue-500",
  ELS_WORKING: "bg-green-500",
  ELS_STUCK: "bg-orange-500",
  ELS_ERROR: "bg-red-500",
  ELS_CHARGING: "bg-yellow-500",
  ELS_DEAD: "bg-black",
  ELS_DESTROYED: "bg-red-800",
  ELS_DISCONNECTED: "bg-gray-600",
};

const stateConfig: Record<
  string,
  {
    bgColor: string;
    textColor: string;
    displayText: string;
  }
> = {
  ELS_IDLE: {
    bgColor: "bg-gray-100",
    textColor: "text-gray-700",
    displayText: "待命",
  },
  ELS_MOVING: {
    bgColor: "bg-blue-100",
    textColor: "text-blue-700",
    displayText: "移动中",
  },
  ELS_WORKING: {
    bgColor: "bg-green-100",
    textColor: "text-green-700",
    displayText: "工作中",
  },
  ELS_STUCK: {
    bgColor: "bg-orange-100",
    textColor: "text-orange-700",
    displayText: "受阻",
  },
  ELS_ERROR: {
    bgColor: "bg-red-100",
    textColor: "text-red-700",
    displayText: "异常",
  },
  ELS_CHARGING: {
    bgColor: "bg-yellow-100",
    textColor: "text-yellow-700",
    displayText: "充电中",
  },
  ELS_DEAD: {
    bgColor: "bg-gray-800",
    textColor: "text-white",
    displayText: "失效",
  },
  ELS_DESTROYED: {
    bgColor: "bg-red-800",
    textColor: "text-white",
    displayText: "摧毁",
  },
  ELS_DISCONNECTED: {
    bgColor: "bg-gray-600",
    textColor: "text-white",
    displayText: "断连",
  },
};

export function HumanCard({ human }: HumanCardProps) {
  const [devicesOpen, setDevicesOpen] = useState(false);
  const [capabilitiesOpen, setCapabilitiesOpen] = useState(false);
  const currentState = human.state ? stateConfig[human.state] : null;
  const fatigueColor =
    human.fatigue_level && human.fatigue_level > 0.7
      ? "bg-red-500"
      : human.fatigue_level && human.fatigue_level > 0.4
        ? "bg-yellow-500"
        : "bg-green-500";
  //@ts-ignore
  const RoleIcon =
    human?.human_role === HumanRole.ROLE_OPERATOR
      ? User
      : human?.human_role === HumanRole.ROLE_COMMANDER
        ? Users
        : human?.human_role === HumanRole.ROLE_OBSERVER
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
          {human?.human_role && (
            <div className="bg-blue-50 rounded px-1 py-0.5">
              <div className="text-[6px] text-gray-500">角色</div>
              <div className="text-[8px] font-medium text-blue-700">
                {human?.human_role}
              </div>
            </div>
          )}

          {/* Skill Level */}
          {human?.skill_level && (
            <div className="bg-purple-50 rounded px-1 py-0.5">
              <div className="text-[6px] text-gray-500">技能熟练度</div>
              <div className="text-[8px] font-medium text-purple-700">
                {human?.skill_level}
              </div>
            </div>
          )}

          {/* Lifecycle State - Text Only Display */}
          {currentState && (
            <div className={`${currentState.bgColor} rounded px-1 py-0.5`}>
              <div className="text-[6px] text-gray-500">状态</div>
              <div
                className={`text-[8px] font-medium ${currentState.textColor}`}
              >
                {currentState.displayText}
              </div>
            </div>
          )}

          {/* Action */}
          {human?.action && (
            <div
              className={`rounded px-1 py-0.5 bg-amber-100 text-amber-700 || "bg-gray-100 text-gray-700"}`}
            >
              <div className="text-[6px] opacity-70">事件</div>
              <div className="text-[8px] font-medium capitalize">
                {human?.action || "未知"}
              </div>
            </div>
          )}

          {/* Current Task Count */}
          {human?.current_task_count !== undefined && (
            <div className="bg-indigo-50 rounded px-1 py-0.5">
              <div className="text-[6px] text-gray-500 flex items-center gap-0.5">
                <Briefcase className="w-2 h-2" />
                当前任务
              </div>
              <div className="text-[8px] font-medium text-indigo-700">
                {human.current_task_count} active
              </div>
            </div>
          )}

          {/* Cognitive Load */}
          {human?.cognitive_load && human?.cognitive_load > 0 && (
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
          )}

          {/* Fatigue Level */}
          {human.fatigue_level !== undefined && (
            <div>
              <div className="text-[6px] text-gray-500 mb-0.5 flex items-center gap-0.5">
                <Frown className="w-2 h-2" />
                疲劳度 ({Math.round(human.fatigue_level * 100)}%)
              </div>
              <Progress.Root className="h-1.5 w-full overflow-hidden rounded-full bg-gray-200">
                <Progress.Indicator
                  className={`h-full transition-transform duration-300 ${fatigueColor}`}
                  style={{
                    transform: `translateX(-${100 - human.fatigue_level * 100}%)`,
                  }}
                />
              </Progress.Root>
            </div>
          )}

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

          {/* Capabilities */}
          {human?.capabilities && human.capabilities?.length > 0 && (
            <div className="bg-orange-50 rounded px-1 py-0.5">
              <div className="text-[6px] text-gray-500 mb-0.5">
                能力 ({human?.capabilities?.length || 0})
              </div>
              <div className="flex flex-col gap-0.5">
                {human.capabilities.map((cap, index) => (
                  <Tooltip.Root key={index}>
                    <Tooltip.Trigger asChild>
                      <div className="text-[7px] text-orange-700 truncate">
                        {cap || "Unknown"}
                      </div>
                    </Tooltip.Trigger>
                    <Tooltip.Portal>
                      <Tooltip.Content className="bg-gray-900 text-white text-[10px] px-2 py-1 rounded max-w-[200px]">
                        <div>{cap || "Unknown"}</div>
                      </Tooltip.Content>
                    </Tooltip.Portal>
                  </Tooltip.Root>
                ))}
              </div>
            </div>
          )}

          {/* Structured Capabilities */}
          {human.structured_capabilities &&
            human.structured_capabilities.length > 0 && (
              <Collapsible.Root
                open={capabilitiesOpen}
                onOpenChange={setCapabilitiesOpen}
              >
                <div className="bg-indigo-50 rounded overflow-hidden">
                  <Collapsible.Trigger asChild>
                    <button className="w-full px-1 py-0.5 flex items-center justify-between hover:bg-indigo-100 transition-colors">
                      <div className="flex items-center gap-0.5">
                        <Zap className="w-2 h-2 text-indigo-600" />
                        <span className="text-[6px] text-gray-500">
                          结构化能力 ({human.structured_capabilities.length})
                        </span>
                      </div>
                      <ChevronDown
                        className={`w-2.5 h-2.5 text-indigo-600 transition-transform ${
                          capabilitiesOpen ? "rotate-180" : ""
                        }`}
                      />
                    </button>
                  </Collapsible.Trigger>

                  <Collapsible.Content className="px-1 pb-0.5">
                    <div className="space-y-0.5 mt-0.5">
                      {human.structured_capabilities.map((cap) => (
                        <Tooltip.Root key={cap.id}>
                          <Tooltip.Trigger asChild>
                            <div
                              className={`border rounded px-1 py-0.5 ${
                                capabilityTypeColors[cap.type] ||
                                "bg-gray-100 text-gray-700 border-gray-300"
                              }`}
                            >
                              <div className="flex items-center justify-between gap-0.5">
                                <span className="text-[7px] font-medium truncate flex-1">
                                  {cap.name}
                                </span>
                                {cap.enabled !== undefined &&
                                  (cap.enabled ? (
                                    <CheckCircle2 className="w-2 h-2 text-green-600 flex-shrink-0" />
                                  ) : (
                                    <XCircle className="w-2 h-2 text-gray-400 flex-shrink-0" />
                                  ))}
                              </div>
                              <div className="text-[6px] opacity-70 truncate">
                                {cap.type}
                              </div>
                              {cap.params &&
                                Object.keys(cap.params).length > 0 && (
                                  <div className="text-[6px] opacity-60 truncate">
                                    {Object.entries(cap.params)[0][0]}:{" "}
                                    {Object.entries(cap.params)[0][1]}
                                  </div>
                                )}
                            </div>
                          </Tooltip.Trigger>
                          <Tooltip.Portal>
                            <Tooltip.Content className="bg-gray-900 text-white text-[10px] px-2 py-1 rounded max-w-[250px]">
                              <div className="space-y-1">
                                <div>
                                  <strong>ID:</strong> {cap.id}
                                </div>
                                <div>
                                  <strong>Type:</strong> {cap.type}
                                </div>
                                <div>
                                  <strong>Enabled:</strong>{" "}
                                  {cap.enabled ? "Yes" : "No"}
                                </div>
                                {cap.params &&
                                  Object.keys(cap.params).length > 0 && (
                                    <div>
                                      <strong>Params:</strong>{" "}
                                      {JSON.stringify(cap.params)}
                                    </div>
                                  )}
                              </div>
                              <Tooltip.Arrow className="fill-gray-900" />
                            </Tooltip.Content>
                          </Tooltip.Portal>
                        </Tooltip.Root>
                      ))}
                    </div>
                  </Collapsible.Content>
                </div>
              </Collapsible.Root>
            )}

          {/* Device Status */}
          {human?.device_status && human.device_status.length > 0 && (
            <Collapsible.Root open={devicesOpen} onOpenChange={setDevicesOpen}>
              <div className="bg-cyan-50 rounded overflow-hidden">
                <Collapsible.Trigger asChild>
                  <button className="w-full px-1 py-0.5 flex items-center justify-between hover:bg-cyan-100 transition-colors">
                    <div className="text-[6px] text-gray-500">
                      设备 ({human.device_status.length})
                    </div>
                    <div className="flex items-center gap-0.5">
                      <span className="text-[6px] text-cyan-700 font-medium">
                        {
                          human.device_status.filter(
                            (d) => d.status === "online",
                          ).length
                        }
                        /{human.device_status.length}
                      </span>
                    </div>
                  </button>
                </Collapsible.Trigger>

                <Collapsible.Content className="px-1 pb-0.5">
                  <div className="space-y-0.5 mt-0.5">
                    {human.device_status.map((device) => {
                      const deviceBatteryColor =
                        (device?.battery || 0) < 0.2
                          ? "bg-red-500"
                          : (device?.battery || 0) < 0.5
                            ? "bg-yellow-500"
                            : "bg-green-500";

                      return (
                        <div
                          key={device.device_id}
                          className="bg-white border border-cyan-200 rounded px-1 py-0.5"
                        >
                          <div className="flex items-center justify-between gap-0.5 mb-0.5">
                            <span className="text-[7px] font-medium text-cyan-700 truncate flex-1">
                              {device.device_id}
                            </span>
                            {device.status === "online" ? (
                              <Wifi className="w-2 h-2 text-green-600 flex-shrink-0" />
                            ) : (
                              <WifiOff className="w-2 h-2 text-gray-400 flex-shrink-0" />
                            )}
                          </div>
                          <div className="flex items-center gap-0.5">
                            <Battery className="w-2 h-2 text-gray-500" />
                            <div className="flex-1">
                              <Progress.Root className="h-1 w-full overflow-hidden rounded-full bg-gray-200">
                                <Progress.Indicator
                                  className={`h-full transition-transform duration-300 ${deviceBatteryColor}`}
                                  style={{
                                    transform: `translateX(-${100 - (device?.battery || 0) * 100}%)`,
                                  }}
                                />
                              </Progress.Root>
                            </div>
                            <span className="text-[6px] text-gray-600">
                              {Math.round((device?.battery || 0) * 100)}%
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </Collapsible.Content>
              </div>
            </Collapsible.Root>
          )}

          {/* Supervised Entities */}
          {human?.supervised_entities &&
            human?.supervised_entities?.length > 0 && (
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
          {Object.keys(human?.metadata || {}).length > 0 && (
            <div className="bg-slate-50 rounded px-1 py-0.5">
              <div className="text-[6px] text-gray-500">
                属性 ({Object.keys(human?.metadata || {}).length})
              </div>
              <Tooltip.Root>
                <Tooltip.Trigger asChild>
                  <div className="text-[7px] text-slate-700">
                    {human?.metadata &&
                      Object.entries(human.metadata).map(([key, value]) => (
                        <div key={key} className="truncate">
                          {key}: {value}
                        </div>
                      ))}
                  </div>
                </Tooltip.Trigger>
                <Tooltip.Portal>
                  <Tooltip.Content className="bg-gray-900 text-white text-[10px] px-2 py-1 rounded max-w-[200px]">
                    {Object.entries(human?.metadata || {})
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
