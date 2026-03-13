import React from "react";
import { Bot, Plane, Car, Gauge, Battery, Activity } from "lucide-react";
import {
  MachineProfile,
  MachineType,
  EntityLifecycleState,
} from "./proto-types";
import * as Progress from "@radix-ui/react-progress";
import * as Tooltip from "@radix-ui/react-tooltip";

interface MachineCardProps {
  machine: MachineProfile;
}

const machineIcons: Record<MachineType, typeof Bot> = {
  [MachineType.MT_ROBOT]: Bot,
  [MachineType.MT_UAV]: Plane,
  [MachineType.MT_VEHICLE]: Car,
  [MachineType.MT_MECH]: Bot,
  [MachineType.MT_OTHER]: Activity,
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

export function MachineCard({ machine }: MachineCardProps) {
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
          <div className="bg-emerald-50 rounded px-1 py-0.5">
            <div className="text-[6px] text-gray-500">设备类型</div>
            <div className="text-[8px] font-medium text-emerald-700">
              {machine?.machine_type || "未知类型"}
            </div>
          </div>

          {/* Battery */}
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

          {/* Position */}
          <div className="bg-gray-50 rounded px-1 py-0.5">
            <div className="text-[6px] text-gray-500">位置</div>
            <div className="text-[7px] text-gray-700 font-mono">
              {machine?.pose?.x?.toFixed(1)}, {machine?.pose?.y?.toFixed(1)},{" "}
              {machine?.pose?.z?.toFixed(1)}
            </div>
          </div>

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
          <div className="bg-purple-50 rounded px-1 py-0.5">
            <div className="text-[6px] text-gray-500 flex items-center gap-0.5">
              <Gauge className="w-2 h-2" />
              约束
            </div>
            <div className="text-[7px] text-purple-700">
              <div>Spd: {machine?.constraints?.max_speed || 0}m/s</div>
              <div>Rng: {machine?.constraints?.max_range || 0}m</div>
            </div>
          </div>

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
                        {cap?.name || cap?.id || "Unknown"}
                      </div>
                    </Tooltip.Trigger>
                    <Tooltip.Portal>
                      <Tooltip.Content className="bg-gray-900 text-white text-[10px] px-2 py-1 rounded max-w-[200px]">
                        <div>
                          {cap?.name || cap?.id || "Unknown"}
                          {cap?.params &&
                            Object.entries(cap.params).length > 0 && (
                              <div className="mt-1 text-[9px] opacity-90">
                                {Object.entries(cap.params).map(
                                  ([key, value]) => (
                                    <div key={key}>
                                      {key}: {value}
                                    </div>
                                  ),
                                )}
                              </div>
                            )}
                        </div>
                      </Tooltip.Content>
                    </Tooltip.Portal>
                  </Tooltip.Root>
                ))}
              </div>
            </div>
          )}

          {/*Sensors */}
          {machine?.sensor_status &&
            Object.keys(machine.sensor_status || {}).length > 0 && (
              <div className="bg-cyan-50 rounded px-1 py-0.5">
                <div className="text-[6px] text-gray-500">传感器</div>
                <Tooltip.Root>
                  <Tooltip.Trigger asChild>
                    <div className="text-[7px] text-cyan-700">
                      {Object.entries(machine.sensor_status || {}).map(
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
                      {Object.entries(machine.sensor_status || {})
                        .map(([k, v]) => `${k}: ${v}`)
                        .join(", ")}
                      <Tooltip.Arrow className="fill-gray-900" />
                    </Tooltip.Content>
                  </Tooltip.Portal>
                </Tooltip.Root>
              </div>
            )}
          {/* Custom Properties */}
          {Object.keys(machine?.properties || {}).length > 0 && (
            <div className="bg-slate-50 rounded px-1 py-0.5">
              <div className="text-[6px] text-gray-500">
                属性 ({Object.keys(machine?.properties || {}).length})
              </div>
              <Tooltip.Root>
                <Tooltip.Trigger asChild>
                  <div className="text-[7px] text-slate-700">
                    {machine?.properties &&
                      Object.entries(machine.properties).map(([key, value]) => (
                        <div key={key} className="truncate">
                          {key}: {value}
                        </div>
                      ))}
                  </div>
                </Tooltip.Trigger>
                <Tooltip.Portal>
                  <Tooltip.Content className="bg-gray-900 text-white text-[10px] px-2 py-1 rounded max-w-[200px]">
                    {Object.entries(machine?.properties || {})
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
