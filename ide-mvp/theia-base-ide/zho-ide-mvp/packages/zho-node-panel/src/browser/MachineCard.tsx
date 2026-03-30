import React, { useState, useEffect } from "react";
import {
  Bot,
  Plane,
  Car,
  Gauge,
  Battery,
  Activity,
  ChevronDown,
  Zap,
  CheckCircle2,
  XCircle,
} from "lucide-react";
import {
  MachineProfile,
  MachineType,
  EntityLifecycleState,
} from "./proto-types";
import * as Progress from "@radix-ui/react-progress";
import * as Tooltip from "@radix-ui/react-tooltip";
import * as Collapsible from "@radix-ui/react-collapsible";

interface MachineCardProps {
  machine: MachineProfile;
}

// Capability type colors
const capabilityTypeColors: Record<string, string> = {
  locomotion: "bg-blue-100 text-blue-700 border-blue-300",
  sensor: "bg-purple-100 text-purple-700 border-purple-300",
  actuator: "bg-orange-100 text-orange-700 border-orange-300",
  compute: "bg-cyan-100 text-cyan-700 border-cyan-300",
};

const machineIcons: Record<MachineType, typeof Bot> = {
  [MachineType.MT_ROBOT]: Bot,
  [MachineType.MT_UAV]: Plane,
  [MachineType.MT_VEHICLE]: Car,
  [MachineType.MT_MECH]: Bot,
  [MachineType.MT_OTHER]: Activity,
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

export function MachineCard({ machine }: MachineCardProps) {
  const [capabilitiesOpen, setCapabilitiesOpen] = useState(false);
  const currentState = machine.state ? stateConfig[machine.state] : null;
  const MachineIcon =
    machine?.machine_type === "MT_ROBOT"
      ? Bot
      : machine?.machine_type === "MT_UAV"
        ? Plane
        : machine?.machine_type === "MT_VEHICLE"
          ? Car
          : machine?.machine_type === "MT_OTHER"
            ? Activity
            : Bot;
  const batteryColor =
    (machine?.battery || 0) < 0.2
      ? "bg-red-500"
      : (machine?.battery || 0) < 0.5
        ? "bg-yellow-500"
        : "bg-green-500";

  return (
    <Tooltip.Provider>
      <div className="w-full bg-white border border-gray-300 rounded-lg shadow-sm overflow-hidden flex flex-col">
        {/* Header */}
        <div className="bg-emerald-600 text-white px-1.5 py-1 flex items-center justify-between">
          <MachineIcon className="w-3 h-3" />
          <span className="text-[8px] font-medium truncate flex-1 ml-0.5">
            无人设备
          </span>
          {machine?.state && (
            <Tooltip.Root>
              <Tooltip.Trigger asChild>
                <div
                  className={`w-1.5 h-1.5 rounded-full ${stateColors[machine.state]}`}
                />
              </Tooltip.Trigger>
              <Tooltip.Portal>
                <Tooltip.Content className="bg-gray-900 text-white text-[10px] px-2 py-1 rounded">
                  {machine.state}
                  <Tooltip.Arrow className="fill-gray-900" />
                </Tooltip.Content>
              </Tooltip.Portal>
            </Tooltip.Root>
          )}
        </div>

        {/* Content */}
        <div className="flex-1 p-1.5 overflow-y-auto flex flex-col gap-1">
          {/* ID & Name */}
          <div>
            <Tooltip.Root>
              <Tooltip.Trigger asChild>
                <div className="text-[9px] font-semibold text-gray-900 truncate">
                  {machine?.display_name || "未知设备"}
                </div>
              </Tooltip.Trigger>
              <Tooltip.Portal>
                <Tooltip.Content className="bg-gray-900 text-white text-[10px] px-2 py-1 rounded">
                  {machine?.entity_id || "未知ID"}
                  <Tooltip.Arrow className="fill-gray-900" />
                </Tooltip.Content>
              </Tooltip.Portal>
            </Tooltip.Root>
            <div className="text-[7px] text-gray-500 truncate">
              {machine?.entity_id || "未知ID"}
            </div>
          </div>

          {/* Type */}
          {machine?.machine_type && (
            <div className="bg-emerald-50 rounded px-1 py-0.5">
              <div className="text-[6px] text-gray-500">设备类型</div>
              <div className="text-[8px] font-medium text-emerald-700">
                {machine?.machine_type || "未知类型"}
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
          {machine?.action && (
            <div
              className={`rounded px-1 py-0.5 bg-amber-100 text-amber-700 || "bg-gray-100 text-gray-700"}`}
            >
              <div className="text-[6px] opacity-70">事件</div>
              <div className="text-[8px] font-medium capitalize">
                {machine?.action || "未知"}
              </div>
            </div>
          )}

          {/* Battery */}
          {machine?.battery && machine.battery > 0 && (
            <div>
              <div className="text-[6px] text-gray-500 mb-0.5 flex items-center gap-0.5">
                <Battery className="w-2 h-2" />
                电量 ({Math.round((machine?.battery || 0) * 100)}%)
              </div>
              <Progress.Root className="h-1.5 w-full overflow-hidden rounded-full bg-gray-200">
                <Progress.Indicator
                  className={`h-full transition-transform duration-300 ${batteryColor}`}
                  style={{
                    transform: `translateX(-${100 - (machine?.battery || 0) * 100}%)`,
                  }}
                />
              </Progress.Root>
            </div>
          )}

          {/* Position */}
          {machine?.pose?.x && (
            <div className="bg-gray-50 rounded px-1 py-0.5">
              <div className="text-[6px] text-gray-500">位置</div>
              <div className="text-[7px] text-gray-700 font-mono">
                {machine?.pose?.x?.toFixed(1)}, {machine?.pose?.y?.toFixed(1)},{" "}
                {machine?.pose?.z?.toFixed(1)}
              </div>
            </div>
          )}

          {/* Velocity */}
          {machine?.velocity && (
            <div className="bg-blue-50 rounded px-1 py-0.5">
              <div className="text-[6px] text-gray-500">速度 (m/s)</div>
              <div className="text-[7px] text-blue-700 font-mono">
                x:{(machine?.velocity?.linear_x || 0).toFixed(1)} y:
                {(machine?.velocity?.linear_y || 0).toFixed(1)}
              </div>
            </div>
          )}

          {/* Constraints */}
          {machine.constraints &&
            Object.keys(machine.constraints).length > 0 && (
              <div className="bg-purple-50 rounded px-1 py-0.5">
                <div className="text-[6px] text-gray-500 flex items-center gap-0.5">
                  <Gauge className="w-2 h-2" />
                  约束
                </div>
                <Tooltip.Root>
                  <Tooltip.Trigger asChild>
                    <div className="text-[7px] text-purple-700">
                      {Object.entries(machine.constraints).map(
                        ([key, value]) => (
                          <div key={key} className="truncate">
                            {key}: {value}
                          </div>
                        ),
                      )}
                    </div>
                  </Tooltip.Trigger>
                  <Tooltip.Portal>
                    <Tooltip.Content className="bg-gray-900 text-white text-[10px] px-2 py-1 rounded">
                      {Object.entries(machine.constraints)
                        .map(([k, v]) => `${k}: ${v}`)
                        .join(", ")}
                      <Tooltip.Arrow className="fill-gray-900" />
                    </Tooltip.Content>
                  </Tooltip.Portal>
                </Tooltip.Root>
              </div>
            )}

          {/* Capabilities */}
          {machine.capabilities?.length > 0 && (
            <div className="bg-orange-50 rounded px-1 py-0.5">
              <div className="text-[6px] text-gray-500 mb-0.5">
                能力 ({machine?.capabilities?.length || 0})
              </div>
              <div className="flex flex-col gap-0.5">
                {machine.capabilities.map((cap, index) => (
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
          {machine.structured_capabilities &&
            machine.structured_capabilities.length > 0 && (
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
                          结构化能力 ({machine.structured_capabilities.length})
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
                      {machine.structured_capabilities.map((cap) => (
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

          {/* Sensors */}
          {machine.sensor_status &&
            Object.keys(machine.sensor_status).length > 0 && (
              <div className="bg-cyan-50 rounded px-1 py-0.5">
                <div className="text-[6px] text-gray-500">Sensors</div>
                <Tooltip.Root>
                  <Tooltip.Trigger asChild>
                    <div className="text-[7px] text-cyan-700">
                      {Object.entries(machine.sensor_status).map(
                        ([key, value]) => (
                          <div key={key} className="truncate">
                            {key}: {value}
                          </div>
                        ),
                      )}
                    </div>
                  </Tooltip.Trigger>
                  <Tooltip.Portal>
                    <Tooltip.Content className="bg-gray-900 text-white text-[10px] px-2 py-1 rounded">
                      {Object.entries(machine.sensor_status)
                        .map(([k, v]) => `${k}: ${v}`)
                        .join(", ")}
                      <Tooltip.Arrow className="fill-gray-900" />
                    </Tooltip.Content>
                  </Tooltip.Portal>
                </Tooltip.Root>
              </div>
            )}

          {/* Custom Properties */}
          {Object.keys(machine?.metadata || {}).length > 0 && (
            <div className="bg-slate-50 rounded px-1 py-0.5">
              <div className="text-[6px] text-gray-500">
                属性 ({Object.keys(machine?.metadata || {}).length})
              </div>
              <Tooltip.Root>
                <Tooltip.Trigger asChild>
                  <div className="text-[7px] text-slate-700">
                    {machine?.metadata &&
                      Object.entries(machine.metadata).map(([key, value]) => (
                        <div key={key} className="truncate">
                          {key}: {value}
                        </div>
                      ))}
                  </div>
                </Tooltip.Trigger>
                <Tooltip.Portal>
                  <Tooltip.Content className="bg-gray-900 text-white text-[10px] px-2 py-1 rounded max-w-[200px]">
                    {Object.entries(machine?.metadata || {})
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
