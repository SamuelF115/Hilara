"use client";

import { PRIORITY_LABELS, PRIORITY_STYLES } from "@/lib/constants";
import { formatDate, isOverdue } from "@/lib/client";
import type { Task } from "@/lib/types";
import { ProgressBar } from "./Subtasks";
import { TagChip } from "./Tags";
import { AvatarStack } from "./TaskExtras";
import { fmtDuration } from "@/lib/timerStore";

type Props = {
  task: Task;
  onOpen: (id: string) => void;
  onDragStart: (id: string) => void;
  onDragEnd: () => void;
  dragging: boolean;
  draggable: boolean;
  /** mostrar el proyecto (vista «Todos los proyectos») */
  showProject?: boolean;
};

export function TaskCard({ task, onOpen, onDragStart, onDragEnd, dragging, draggable, showProject }: Props) {
  const overdue = isOverdue(task.dueDate, task.status);

  return (
    <button
      type="button"
      draggable={draggable}
      data-task-id={task.id}
      onDragStart={(e) => {
        e.dataTransfer.effectAllowed = "move";
        e.dataTransfer.setData("text/plain", task.id);
        onDragStart(task.id);
      }}
      onDragEnd={onDragEnd}
      onClick={() => onOpen(task.id)}
      className={`w-full ${draggable ? "cursor-grab active:cursor-grabbing" : "cursor-pointer"} rounded-lg border bg-white p-3 text-left shadow-sm transition hover:border-indigo-300 hover:shadow ${
        dragging ? "opacity-40" : ""
      } ${overdue ? "border-red-300" : "border-slate-200"}`}
    >
      {showProject && task.project && (
        <p className="mb-1 flex items-center gap-1 truncate text-[11px] font-medium text-slate-500">
          <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: task.project.color }} aria-hidden />
          {task.project.name}
          {task.sprint && task.sprint.status === "ACTIVE" && <span className="font-normal text-slate-400">· {task.sprint.name}</span>}
        </p>
      )}
      <div className="mb-2 flex items-start justify-between gap-2">
        <span className={`text-sm font-medium leading-snug ${task.status === "DONE" ? "text-slate-400 line-through" : ""}`}>
          {task.blocked && task.status !== "DONE" && (
            <span className="mr-1" title={`Bloqueada: espera a ${task.dependsOn.filter((d) => d.status !== "DONE").map((d) => `«${d.title}»`).join(", ")}`}>
              🔒
            </span>
          )}
          {task.title}
        </span>
        <AvatarStack users={task.assignees} size={22} />
      </div>
      <div className="flex flex-wrap items-center gap-1.5 text-xs">
        <span className={`rounded px-1.5 py-0.5 font-medium ${PRIORITY_STYLES[task.priority]}`}>
          {PRIORITY_LABELS[task.priority]}
        </span>
        {task.size && (
          <span className="rounded border border-slate-200 px-1.5 py-0.5 font-medium text-slate-600" title={`Tamaño ${task.size}`}>
            {task.size}
          </span>
        )}
        {task.dueDate && (
          <span className={`rounded px-1.5 py-0.5 ${overdue ? "bg-red-50 font-medium text-red-600" : "text-slate-500"}`}>
            {overdue ? "Vencida · " : ""}
            {formatDate(task.dueDate)}
          </span>
        )}
        {task.description.trim() && (
          <span className="text-slate-400" title="Tiene descripción">
            ☰
          </span>
        )}
        {task._count.comments > 0 && <span className="text-slate-400">💬 {task._count.comments}</span>}
        {task._count.attachments > 0 && (
          <span className="text-slate-400" title="Archivos adjuntos">
            📎 {task._count.attachments}
          </span>
        )}
        {(task.hours.logged > 0 || task.hours.estimate > 0) && (
          <span
            className={task.hours.estimate && task.hours.logged > task.hours.estimate ? "font-medium text-[var(--bad-text)]" : "text-slate-400"}
            title="Tiempo registrado / estimado"
          >
            ⏱ {task.hours.logged > 0 ? fmtDuration(task.hours.logged) : ""}
            {task.hours.logged > 0 && task.hours.estimate > 0 && "/"}
            {task.hours.estimate > 0 && `${fmtDuration(task.hours.estimate)}${task.hours.logged > 0 ? "" : " est."}`}
          </span>
        )}
        {task.reviewNote && (task.status === "TODO" || task.status === "IN_PROGRESS") && (
          <span className="rounded bg-red-50 px-1.5 py-0.5 font-medium text-red-700">Cambios pedidos</span>
        )}
        {task.status === "REVIEW" && (
          <span className="rounded bg-amber-50 px-1.5 py-0.5 font-medium text-amber-800">Por revisar</span>
        )}
      </div>
      {task.tags.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1">
          {task.tags.map((t) => (
            <TagChip key={t.id} tag={t} />
          ))}
        </div>
      )}
      {task._count.subtasks > 0 && (
        <ProgressBar done={task._count.subtasksDone} total={task._count.subtasks} className="mt-2.5" />
      )}
    </button>
  );
}
