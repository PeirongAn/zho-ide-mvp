import React, { useState } from "react";
import {
  Building2,
  Trees,
  Box,
  Shield,
  MapPin,
  ChevronDown,
  Zap,
  CheckCircle2,
  XCircle,
  Battery,
} from "lucide-react";
import { ObjectProfile, EntityLifecycleState } from "./proto-types";
import * as Tooltip from "@radix-ui/react-tooltip";
import * as Collapsible from "@radix-ui/react-collapsible";
import * as Progress from "@radix-ui/react-progress";

interface ObjectCardProps {
  object: ObjectProfile;
}

const objectTypeIcons: Record<string, typeof Building2> = {
  building: Building2,
  wall: Shield,
  tree: Trees,
  rock: Box,
  vehicle_wreck: Box,
  sensor: MapPin,
  supply_point: Box,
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

const materialColors: Record<string, string> = {
  concrete: "bg-gray-100 text-gray-700",
  grass: "bg-green-100 text-green-700",
  metal: "bg-zinc-100 text-zinc-700",
  wood: "bg-amber-100 text-amber-700",
  water: "bg-blue-100 text-blue-700",
};

export function ObjectCard({ object }: ObjectCardProps) {
  const [capabilitiesOpen, setCapabilitiesOpen] = useState(false);
  const currentState = object.state ? stateConfig[object.state] : null;
  const ObjectIcon =
    object?.objectMeta?.objectType === "building"
      ? Building2
      : object?.objectMeta?.objectType === "wall"
        ? Shield
        : object?.objectMeta?.objectType === "tree"
          ? Trees
          : object?.objectMeta?.objectType === "rock"
            ? Box
            : object?.objectMeta?.objectType === "sensor"
              ? MapPin
              : Box;

  const batteryColor =
    (object?.battery || 0) < 0.2
      ? "bg-red-500"
      : (object?.battery || 0) < 0.5
        ? "bg-yellow-500"
        : "bg-green-500";

  return (
    <Tooltip.Provider>
      <div className="w-full bg-white border border-gray-300 rounded-lg shadow-sm overflow-hidden flex flex-col">
        {/* Header */}
        <div className="bg-amber-600 text-white px-1.5 py-1 flex items-center justify-between">
          <ObjectIcon className="w-3 h-3" />
          <span className="text-[8px] font-medium truncate flex-1 ml-0.5">
            物
          </span>
          {object?.state && (
            <Tooltip.Root>
              <Tooltip.Trigger asChild>
                <div
                  className={`w-1.5 h-1.5 rounded-full ${stateColors[object.state]}`}
                />
              </Tooltip.Trigger>
              <Tooltip.Portal>
                <Tooltip.Content className="bg-gray-900 text-white text-[10px] px-2 py-1 rounded">
                  {object.state}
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
                  {object?.display_name || "未知对象"}
                </div>
              </Tooltip.Trigger>
              <Tooltip.Portal>
                <Tooltip.Content className="bg-gray-900 text-white text-[10px] px-2 py-1 rounded">
                  {object?.entity_id || "未知ID"}
                  <Tooltip.Arrow className="fill-gray-900" />
                </Tooltip.Content>
              </Tooltip.Portal>
            </Tooltip.Root>
            <div className="text-[7px] text-gray-500 truncate">
              {object?.entity_id || "未知ID"}
            </div>
          </div>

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
          {object?.action && (
            <div
              className={`rounded px-1 py-0.5 bg-amber-100 text-amber-700 || "bg-gray-100 text-gray-700"}`}
            >
              <div className="text-[6px] opacity-70">事件</div>
              <div className="text-[8px] font-medium capitalize">
                {object?.action || "未知"}
              </div>
            </div>
          )}

          {/* Battery */}
          {object?.battery && object.battery > 0 && (
            <div>
              <div className="text-[6px] text-gray-500 mb-0.5 flex items-center gap-0.5">
                <Battery className="w-2 h-2" />
                电量 ({Math.round((object?.battery || 0) * 100)}%)
              </div>
              <Progress.Root className="h-1.5 w-full overflow-hidden rounded-full bg-gray-200">
                <Progress.Indicator
                  className={`h-full transition-transform duration-300 ${batteryColor}`}
                  style={{
                    transform: `translateX(-${100 - (object?.battery || 0) * 100}%)`,
                  }}
                />
              </Progress.Root>
            </div>
          )}

          {/* Object Type */}
          {object?.objectMeta && (
            <div className="bg-amber-50 rounded px-1 py-0.5">
              <div className="text-[6px] text-gray-500">类型</div>
              <div className="text-[8px] font-medium text-amber-700 capitalize">
                {(object?.objectMeta?.objectType || "未知").replace("_", " ")}
              </div>
            </div>
          )}

          {/* Material */}
          {object?.objectMeta && (
            <div
              className={`rounded px-1 py-0.5 ${materialColors[object?.objectMeta?.material] || "bg-gray-100 text-gray-700"}`}
            >
              <div className="text-[6px] opacity-70">材质</div>
              <div className="text-[8px] font-medium capitalize">
                {object?.objectMeta?.material || "未知"}
              </div>
            </div>
          )}

          {/* Position */}
          {object?.pose && (
            <div className="bg-gray-50 rounded px-1 py-0.5">
              <div className="text-[6px] text-gray-500">位置</div>
              <div className="text-[7px] text-gray-700 font-mono">
                {(object?.pose?.x || 0).toFixed(1)},{" "}
                {(object?.pose?.y || 0).toFixed(1)},{" "}
                {(object?.pose?.z || 0).toFixed(1)}
              </div>
            </div>
          )}

          {/* Extent */}
          {object?.objectMeta?.extent && (
            <div className="bg-purple-50 rounded px-1 py-0.5">
              <div className="text-[6px] text-gray-500">包围盒 (m)</div>
              <div className="text-[7px] text-purple-700 font-mono">
                {(object?.objectMeta?.extent?.x || 0).toFixed(1)} ×{" "}
                {(object?.objectMeta?.extent?.y || 0).toFixed(1)} ×{" "}
                {(object?.objectMeta?.extent?.z || 0).toFixed(1)}
              </div>
            </div>
          )}

          {/* Properties */}
          {object?.objectMeta && (
            <div className="flex gap-1">
              {object?.objectMeta?.isStatic && (
                <div className="bg-blue-50 text-blue-700 rounded px-1 py-0.5 text-[7px] flex-1 text-center">
                  不可移动
                </div>
              )}
              {object?.objectMeta?.traversable ? (
                <div className="bg-green-50 text-green-700 rounded px-1 py-0.5 text-[7px] flex-1 text-center">
                  可穿越
                </div>
              ) : (
                <div className="bg-red-50 text-red-700 rounded px-1 py-0.5 text-[7px] flex-1 text-center">
                  不可穿越
                </div>
              )}
            </div>
          )}

          {/* UE Class */}
          {object?.objectMeta?.ueClass && (
            <div className="bg-indigo-50 rounded px-1 py-0.5">
              <div className="text-[6px] text-gray-500">UE 类名</div>
              <Tooltip.Root>
                <Tooltip.Trigger asChild>
                  <div className="text-[7px] text-indigo-700 truncate">
                    {object.objectMeta.ueClass}
                  </div>
                </Tooltip.Trigger>
                <Tooltip.Portal>
                  <Tooltip.Content className="bg-gray-900 text-white text-[10px] px-2 py-1 rounded max-w-[200px]">
                    {object.objectMeta.ueClass}
                    <Tooltip.Arrow className="fill-gray-900" />
                  </Tooltip.Content>
                </Tooltip.Portal>
              </Tooltip.Root>
            </div>
          )}

          {/* Capabilities */}
          {object?.capabilities && object?.capabilities?.length > 0 && (
            <div className="bg-orange-50 rounded px-1 py-0.5">
              <div className="text-[6px] text-gray-500 mb-0.5">
                能力 ({object?.capabilities?.length || 0})
              </div>
              <div className="flex flex-col gap-0.5">
                {object.capabilities.map((cap, index) => (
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
          {object?.structured_capabilities &&
            object.structured_capabilities.length > 0 && (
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
                          结构化能力 ({object.structured_capabilities.length})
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
                      {object.structured_capabilities.map((cap) => (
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

          {/* Custom Properties */}
          {Object.keys(object?.metadata || {}).length > 0 && (
            <div className="bg-slate-50 rounded px-1 py-0.5">
              <div className="text-[6px] text-gray-500">
                属性 ({Object.keys(object?.objectMeta?.properties || {}).length}
                )
              </div>
              <Tooltip.Root>
                <Tooltip.Trigger asChild>
                  <div className="text-[7px] text-slate-700">
                    {object?.metadata &&
                      Object.entries(object.metadata).map(([key, value]) => (
                        <div key={key} className="truncate">
                          {key}: {value}
                        </div>
                      ))}
                  </div>
                </Tooltip.Trigger>
                <Tooltip.Portal>
                  <Tooltip.Content className="bg-gray-900 text-white text-[10px] px-2 py-1 rounded max-w-[200px]">
                    {Object.entries(object?.metadata || {})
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
