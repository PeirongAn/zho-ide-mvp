import React from "react";
import { Building2, Trees, Box, Shield, MapPin } from "lucide-react";
import { ObjectProfile, EntityLifecycleState } from "./proto-types";
import * as Tooltip from "@radix-ui/react-tooltip";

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

const materialColors: Record<string, string> = {
  concrete: "bg-gray-100 text-gray-700",
  grass: "bg-green-100 text-green-700",
  metal: "bg-zinc-100 text-zinc-700",
  wood: "bg-amber-100 text-amber-700",
  water: "bg-blue-100 text-blue-700",
};

export function ObjectCard({ object }: ObjectCardProps) {
  const ObjectIcon =
    object?.meta?.object_type === "building"
      ? Building2
      : object?.meta?.object_type === "wall"
        ? Shield
        : object?.meta?.object_type === "tree"
          ? Trees
          : object?.meta?.object_type === "rock"
            ? Box
            : object?.meta?.object_type === "sensor"
              ? MapPin
              : Box;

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

          {/* Object Type */}
          <div className="bg-amber-50 rounded px-1 py-0.5">
            <div className="text-[6px] text-gray-500">类型</div>
            <div className="text-[8px] font-medium text-amber-700 capitalize">
              {(object?.meta?.object_type || "未知").replace("_", " ")}
            </div>
          </div>

          {/* Material */}
          <div
            className={`rounded px-1 py-0.5 ${materialColors[object?.meta?.material] || "bg-gray-100 text-gray-700"}`}
          >
            <div className="text-[6px] opacity-70">材质</div>
            <div className="text-[8px] font-medium capitalize">
              {object?.meta?.material || "未知"}
            </div>
          </div>

          {/* Position */}
          <div className="bg-gray-50 rounded px-1 py-0.5">
            <div className="text-[6px] text-gray-500">位置</div>
            <div className="text-[7px] text-gray-700 font-mono">
              {(object?.position?.x || 0).toFixed(1)},{" "}
              {(object?.position?.y || 0).toFixed(1)},{" "}
              {(object?.position?.z || 0).toFixed(1)}
            </div>
          </div>

          {/* Extent */}
          <div className="bg-purple-50 rounded px-1 py-0.5">
            <div className="text-[6px] text-gray-500">包围盒 (m)</div>
            <div className="text-[7px] text-purple-700 font-mono">
              {(object?.meta?.extent?.x || 0).toFixed(1)} ×{" "}
              {(object?.meta?.extent?.y || 0).toFixed(1)} ×{" "}
              {(object?.meta?.extent?.z || 0).toFixed(1)}
            </div>
          </div>

          {/* Properties */}
          <div className="flex gap-1">
            {object?.meta?.is_static && (
              <div className="bg-blue-50 text-blue-700 rounded px-1 py-0.5 text-[7px] flex-1 text-center">
                不可移动
              </div>
            )}
            {object?.meta?.traversable ? (
              <div className="bg-green-50 text-green-700 rounded px-1 py-0.5 text-[7px] flex-1 text-center">
                可穿越
              </div>
            ) : (
              <div className="bg-red-50 text-red-700 rounded px-1 py-0.5 text-[7px] flex-1 text-center">
                不可穿越
              </div>
            )}
          </div>

          {/* UE Class */}
          {object?.meta?.ue_class && (
            <div className="bg-indigo-50 rounded px-1 py-0.5">
              <div className="text-[6px] text-gray-500">UE 类名</div>
              <Tooltip.Root>
                <Tooltip.Trigger asChild>
                  <div className="text-[7px] text-indigo-700 truncate">
                    {object.meta.ue_class}
                  </div>
                </Tooltip.Trigger>
                <Tooltip.Portal>
                  <Tooltip.Content className="bg-gray-900 text-white text-[10px] px-2 py-1 rounded max-w-[200px]">
                    {object.meta.ue_class}
                    <Tooltip.Arrow className="fill-gray-900" />
                  </Tooltip.Content>
                </Tooltip.Portal>
              </Tooltip.Root>
            </div>
          )}

          {/* Custom Properties */}
          {Object.keys(object?.meta?.properties || {}).length > 0 && (
            <div className="bg-slate-50 rounded px-1 py-0.5">
              <div className="text-[6px] text-gray-500">
                属性 ({Object.keys(object?.meta?.properties || {}).length})
              </div>
              <Tooltip.Root>
                <Tooltip.Trigger asChild>
                  <div className="text-[7px] text-slate-700">
                    {object?.meta?.properties &&
                      Object.entries(object.meta.properties).map(
                        ([key, value]) => (
                          <div key={key} className="truncate">
                            {key}: {value}
                          </div>
                        ),
                      )}
                  </div>
                </Tooltip.Trigger>
                <Tooltip.Portal>
                  <Tooltip.Content className="bg-gray-900 text-white text-[10px] px-2 py-1 rounded max-w-[200px]">
                    {Object.entries(object?.meta?.properties || {})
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
