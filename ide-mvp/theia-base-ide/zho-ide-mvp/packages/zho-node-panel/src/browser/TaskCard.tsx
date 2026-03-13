import React from "react";
import {
  ClipboardList,
  Clock,
  Users,
  TrendingUp,
  CheckCircle2,
  XCircle,
  Pause,
} from "lucide-react";
import { TaskContextProto, TaskPhase, AllocationTarget } from "./proto-types";
import * as Progress from "@radix-ui/react-progress";
import * as Tooltip from "@radix-ui/react-tooltip";

interface TaskCardProps {
  task: TaskContextProto;
}

const phaseColors: Record<string, string> = {
  CREATED: "bg-gray-400",
  PLANNING: "bg-blue-500",
  AWAITING_APPROVAL: "bg-yellow-500",
  APPROVED: "bg-green-500",
  EXECUTING: "bg-cyan-500",
  COMPLETED: "bg-emerald-600",
  FAILED: "bg-red-500",
  REJECTED: "bg-orange-500",
};

const allocationColors: Record<string, string> = {
  HUMAN: "text-blue-700 bg-blue-50",
  MACHINE: "text-emerald-700 bg-emerald-50",
  ALLOC_COLLABORATIVE: "text-purple-700 bg-purple-50",
};

export function TaskCard({ task }: TaskCardProps) {
  const progress = task?.execution?.progress || 0;
  const progressColor =
    progress < 0.3
      ? "bg-red-500"
      : progress < 0.7
        ? "bg-yellow-500"
        : "bg-green-500";

  const formatTimestamp = (ts: number) => {
    const date = new Date(ts);
    return `${date.getHours().toString().padStart(2, "0")}:${date.getMinutes().toString().padStart(2, "0")}`;
  };

  return (
    <Tooltip.Provider>
      <div className="w-full bg-white border border-gray-300 rounded-lg shadow-sm overflow-hidden flex flex-col">
        {/* Header */}
        <div className="bg-indigo-600 text-white px-1.5 py-1 flex items-center justify-between">
          <ClipboardList className="w-3 h-3" />
          <span className="text-[8px] font-medium truncate flex-1 ml-0.5">
            任务
          </span>
          <Tooltip.Root>
            <Tooltip.Trigger asChild>
              <div
                className={`w-1.5 h-1.5 rounded-full ${phaseColors[task.phase]}`}
              />
            </Tooltip.Trigger>
            <Tooltip.Portal>
              <Tooltip.Content className="bg-gray-900 text-white text-[10px] px-2 py-1 rounded">
                {task.phase}
                <Tooltip.Arrow className="fill-gray-900" />
              </Tooltip.Content>
            </Tooltip.Portal>
          </Tooltip.Root>
        </div>

        {/* Content */}
        <div className="flex-1 p-1.5 overflow-y-auto flex flex-col gap-1">
          {/* ID & Name */}
          <div>
            <Tooltip.Root>
              <Tooltip.Trigger asChild>
                <div className="text-[9px] font-semibold text-gray-900 truncate">
                  {task?.task_name || "未知任务"}
                </div>
              </Tooltip.Trigger>
              <Tooltip.Portal>
                <Tooltip.Content className="bg-gray-900 text-white text-[10px] px-2 py-1 rounded max-w-[200px]">
                  {task?.id || "未知ID"}
                  <Tooltip.Arrow className="fill-gray-900" />
                </Tooltip.Content>
              </Tooltip.Portal>
            </Tooltip.Root>
            <div className="text-[7px] text-gray-500 truncate">{task?.id || "未知ID"}</div>
          </div>

          {/* Task Type */}
          <div className="bg-indigo-50 rounded px-1 py-0.5">
            <div className="text-[6px] text-gray-500">任务类型</div>
            <div className="text-[8px] font-medium text-indigo-700 capitalize">
              {(task?.task_type || "未知").replace("_", " ")}
            </div>
          </div>

          {/* Phase */}
          <div className="bg-cyan-50 rounded px-1 py-0.5">
            <div className="text-[6px] text-gray-500">阶段</div>
            <div className="text-[8px] font-medium text-cyan-700">
              {task?.phase || "未知"}
            </div>
          </div>

          {/* Progress */}
          {task?.execution && (
            <div>
              <div className="text-[6px] text-gray-500 mb-0.5 flex items-center gap-0.5">
                <TrendingUp className="w-2 h-2" />
                进度 ({Math.round(progress * 100)}%)
              </div>
              <Progress.Root className="h-1.5 w-full overflow-hidden rounded-full bg-gray-200">
                <Progress.Indicator
                  className={`h-full transition-transform duration-300 ${progressColor}`}
                  style={{ transform: `translateX(-${100 - progress * 100}%)` }}
                />
              </Progress.Root>
            </div>
          )}

          {/* Allocation */}
          {task?.allocation && (
            <Tooltip.Root>
              <Tooltip.Trigger asChild>
                {/* @ts-ignore */}
                <div className={`rounded px-1 py-0.5 cursor-help ${allocationColors[task?.allocation?.overallAllocation] || "bg-gray-100 text-gray-700"}`}
                >
                  <div className="text-[6px] opacity-70">任务分配</div>
                  <div className="text-[8px] font-medium">
                    {/* @ts-ignore */}
                    {task?.allocation?.overallAllocation || "未知"}
                  </div>
                </div>
              </Tooltip.Trigger>
              <Tooltip.Portal>
                <Tooltip.Content className="bg-gray-900 text-white text-[10px] px-2 py-1 rounded max-w-[200px]">
                  <div>
                    {/* @ts-ignore */}
                    干预次数: {task?.allocation?.humanInterventions?.length || 0}
                  </div>
                  <div>
                    {/* @ts-ignore */}
                    机器步骤: {task?.allocation?.machineSteps?.length || 0}
                  </div>
                  <Tooltip.Arrow className="fill-gray-900" />
                </Tooltip.Content>
              </Tooltip.Portal>
            </Tooltip.Root>
          )}

          {/* Entities */}
          {task?.entities?.length > 0 && (
            <div className="bg-green-50 rounded px-1 py-0.5">
              <div className="text-[6px] text-gray-500 flex items-center gap-0.5">
                <Users className="w-2 h-2" />
                参与人 ({task?.entities?.length || 0})
              </div>
              <Tooltip.Root>
                <Tooltip.Trigger asChild>
                  <div className="text-[7px] text-green-700">
                    {task?.entities?.slice(0, 2).map((e) => (
                      <React.Fragment key={e?.entity_id || Math.random()}>
                        <div className="truncate">
                          {e?.display_name || "未知"} ({e?.role || "未知"})
                        </div>
                      </React.Fragment>
                    ))}
                    {task?.entities?.length > 2 && (
                      <div className="text-[6px]">
                        +{task?.entities?.length - 2} more
                      </div>
                    )}
                  </div>
                </Tooltip.Trigger>
                <Tooltip.Portal>
                  <Tooltip.Content className="bg-gray-900 text-white text-[10px] px-2 py-1 rounded max-w-[200px]">
                    {task?.entities
                      ?.map((e) => `${e?.display_name || "未知"} (${e?.role || "未知"})`)
                      ?.join(", ") || "无"}
                    <Tooltip.Arrow className="fill-gray-900" />
                  </Tooltip.Content>
                </Tooltip.Portal>
              </Tooltip.Root>
            </div>
          )}

          {/* Timing */}
          <div className="bg-slate-50 rounded px-1 py-0.5">
            <div className="text-[6px] text-gray-500 flex items-center gap-0.5">
              <Clock className="w-2 h-2" />
              时间轴
            </div>
            <div className="text-[7px] text-slate-700">
              <div>Created: {task?.created_at ? formatTimestamp(task.created_at) : "未知"}</div>
              {task?.execution?.started_at && (
                <div>Started: {formatTimestamp(task.execution.started_at)}</div>
              )}
            </div>
          </div>

          {/* Duration */}
          {task?.execution && (
            <div className="bg-orange-50 rounded px-1 py-0.5">
              <div className="text-[6px] text-gray-500">耗时 (sec)</div>
              <div className="text-[7px] text-orange-700">
                Est: {task?.execution?.estimated_duration_sec || 0}s
                {task?.execution?.actual_duration_sec && (
                  <div>Act: {task.execution.actual_duration_sec}s</div>
                )}
              </div>
            </div>
          )}

          {/* Decision */}
          {task?.decision && (
            <div className="flex gap-1 items-center">
              {task?.decision?.decision === "APPROVE" ? (
                <CheckCircle2 className="w-2.5 h-2.5 text-green-600" />
              ) : task?.decision?.decision === "REJECT" ? (
                <XCircle className="w-2.5 h-2.5 text-red-600" />
              ) : (
                <Pause className="w-2.5 h-2.5 text-yellow-600" />
              )}
              <div className="text-[7px] text-gray-700">
                {task?.decision?.decision || "未知"} ({task?.decision?.decided_by || "未知"})
              </div>
            </div>
          )}

          {/* Outcome */}
          {task?.execution?.outcome && (
            <div
              className={`rounded px-1 py-0.5 ${
                task?.execution?.outcome === "SUCCESS"
                  ? "bg-green-50 text-green-700"
                  : task?.execution?.outcome === "PARTIAL"
                    ? "bg-yellow-50 text-yellow-700"
                    : "bg-red-50 text-red-700"
              }`}
            >
              <div className="text-[6px] opacity-70">执行结果</div>
              <div className="text-[8px] font-medium">
                {task?.execution?.outcome || "未知"}
              </div>
            </div>
          )}
        </div>
      </div>
    </Tooltip.Provider>
  );
}
