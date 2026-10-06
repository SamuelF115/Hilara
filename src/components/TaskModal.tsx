"use client";

import { isLeaderRole } from "@/lib/constants";
import { useCallback, useEffect, useState } from "react";
import {
  MEMBERS_CAN_COMMENT,
  PRIORITIES,
  PRIORITY_LABELS,
  PRIORITY_STYLES,
  SIZES,
  SIZE_LABELS,
  SIZE_POINTS,
  type Priority,
  type Size,
  type Status,
} from "@/lib/constants";
import { api, formatDate, isOverdue, timeAgo } from "@/lib/client";
import type { SubtaskDraft, Tag, TaskDetail, Template, User } from "@/lib/types";
import { fmtDuration } from "@/lib/timerStore";
import {
  AssigneePicker,
  AvatarStack,
  BlockedBanner,
  DependencyPicker,
  NO_REPEAT,
  RepeatPicker,
  TemplateSelect,
  repeatToApi,
  type RepeatForm,
} from "./TaskExtras";
import { TimerButton } from "./Timer";
import { AttachmentList } from "./Attachments";
import { CommentBody, MentionInput } from "./Mentions";
import { AiSubtaskSuggest } from "./AiTools";
import { TagChip, TagPicker } from "./Tags";
import { Avatar } from "./Avatar";
import { Markdown } from "./Markdown";
import { MarkdownEditor } from "./MarkdownEditor";
import { Modal, inputCls, labelCls } from "./Modal";
import { useProjects } from "@/lib/projectsClient";
import { useLive } from "@/lib/liveClient";
import {
  ProgressBar,
  ReviewNoteBanner,
  ReviewPanel,
  StatusBadge,
  SubtaskChecklist,
  SubtaskDraftEditor,
  toApi,
} from "./Subtasks";

type Props = {
  taskId: string | null; // null = crear
  defaultStatus: Status;
  users: User[];
  me: User | null;
  onClose: () => void;
  onChanged: () => void;
  /** abrir otra tarea (p. ej. la copia recién duplicada) */
  onOpenTask?: (id: string) => void;
  /** tras enviar a la papelera (para ofrecer «Deshacer») */
  onDeleted?: (id: string, title: string) => void;
  /** proyecto / sprint por defecto al crear (la vista actual del tablero) */
  defaultProjectId?: string;
  defaultSprintId?: string | null;
};

type Form = {
  title: string;
  description: string;
  priority: Priority;
  dueDate: string;
  startDate: string;
  assigneeIds: string[];
  size: Size | "";
  tagIds: string[];
  dependsOn: string[];
  projectId: string;
  /** "" = backlog */
  sprintId: string;
};

// eslint-disable-next-line @typescript-eslint/no-unused-vars
export function TaskModal({
  taskId,
  defaultStatus: _defaultStatus,
  users,
  me,
  onClose,
  onChanged,
  onOpenTask,
  onDeleted,
  defaultProjectId,
  defaultSprintId,
}: Props) {
  const isNew = !taskId;
  const { projects } = useProjects();

  const [form, setForm] = useState<Form>({
    title: "",
    description: "",
    priority: "MEDIUM",
    dueDate: "",
    startDate: "",
    assigneeIds: [],
    size: "",
    tagIds: [],
    dependsOn: [],
    projectId: defaultProjectId ?? "",
    sprintId: defaultSprintId ?? "",
  });
  const [repeat, setRepeat] = useState<RepeatForm>(NO_REPEAT);
  const [notice, setNotice] = useState<string | null>(null);
  const [detail, setDetail] = useState<TaskDetail | null>(null);
  const [tab, setTab] = useState<"comments" | "history">("comments");
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<SubtaskDraft[]>([]);
  const [allTags, setAllTags] = useState<Tag[]>([]);
  const leaderRole = isLeaderRole(me?.role);
  useEffect(() => {
    if (leaderRole) api<Tag[]>("/api/tags").then(setAllTags).catch(() => {});
  }, [leaderRole]);

  const load = useCallback(async (resetForm = true) => {
    if (!taskId) return;
    const t = await api<TaskDetail>(`/api/tasks/${taskId}`);
    setDetail(t);
    if (!resetForm) return;
    setForm({
      title: t.title,
      description: t.description,
      priority: t.priority,
      dueDate: t.dueDate ? t.dueDate.slice(0, 10) : "",
      startDate: t.startDate ?? "",
      assigneeIds: t.assignees.map((u) => u.id),
      size: t.size ?? "",
      tagIds: t.tags.map((x) => x.id),
      dependsOn: t.dependsOn.map((d) => d.id),
      projectId: t.projectId ?? "",
      sprintId: t.sprintId ?? "",
    });
    setDirty(false);
  }, [taskId]);

  useEffect(() => {
    load().catch((e) => setError((e as Error).message));
  }, [load]);
  // en vivo: si otra persona cambia esta tarea, se actualiza (sin pisar lo que estás editando)
  useLive("tasks", (d) => {
    const ids = (d.taskIds as string[] | undefined) ?? [];
    if (taskId && ids.includes(taskId)) load(false).catch(() => {});
  });

  // líder con permiso sobre esta tarea (o que crea una)
  const leader = isLeaderRole(me?.role) && (isNew || !detail || detail.canManage);
  const manageable = (projects ?? []).filter((p) => p.canManage && !p.archivedAt);
  // nueva tarea sin proyecto elegido: «General» (o el primero que pueda gestionar)
  useEffect(() => {
    if (!isNew || form.projectId || !manageable.length) return;
    setForm((f) => ({ ...f, projectId: (manageable.find((p) => p.isDefault) ?? manageable[0]).id }));
  }, [isNew, form.projectId, manageable]);
  const formProject = projects?.find((p) => p.id === form.projectId) ?? null;
  const projectChoices = formProject && !manageable.includes(formProject) ? [formProject, ...manageable] : manageable;
  const sprintChoices = (formProject?.sprints ?? []).filter((x) => x.status !== "CLOSED" || x.id === form.sprintId);

  const set = <K extends keyof Form>(k: K, v: Form[K]) => {
    setForm((f) => ({ ...f, [k]: v }));
    setDirty(true);
  };

  const isAssignee = !!detail && !!me && detail.assignees.some((u) => u.id === me.id);
  const people = users.filter((u) => form.assigneeIds.includes(u.id));
  const canComment = leader || (MEMBERS_CAN_COMMENT && isAssignee);
  const showComments = canComment || (detail?.comments.length ?? 0) > 0;

  function close() {
    if (dirty && leader && !window.confirm("Hay cambios sin guardar. ¿Cerrar de todas formas?")) return;
    onClose();
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!form.title.trim()) return setError("El título es obligatorio");
    setSaving(true);
    setError(null);
    const payload = { ...form, dueDate: form.dueDate || null, startDate: form.startDate || null, size: form.size || null, projectId: form.projectId || undefined, sprintId: form.sprintId || null };
    try {
      if (isNew) {
        const subtasks = drafts.map((d) => ({
          ...toApi(d),
          // si quitaron a esa persona de los responsables, la subtarea queda para cualquiera
          assigneeId: form.assigneeIds.includes(d.assigneeId) ? d.assigneeId : null,
        }));
        await api("/api/tasks", { method: "POST", body: JSON.stringify({ ...payload, subtasks, repeat: repeatToApi(repeat) }) });
        onChanged();
        onClose();
      } else {
        await api(`/api/tasks/${taskId}`, { method: "PATCH", body: JSON.stringify(payload) });
        onChanged();
        await load();
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  /** Recarga tras marcar subtareas / revisar (el estado lo calcula el servidor). */
  async function refresh() {
    await load(false); // no pisar cambios sin guardar del formulario
    onChanged();
  }

  /** Tareas sin subtareas: el responsable la marca como terminada → «En revisión». */
  async function submitForReview() {
    setError(null);
    try {
      await api(`/api/tasks/${taskId}/submit`, { method: "POST" });
      await refresh();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  function applyTemplate(t: Template) {
    const active = new Set(users.filter((u) => !u.disabledAt).map((u) => u.id));
    const ids = t.task.assigneeIds.filter((id) => active.has(id));
    setForm((f) => ({
      ...f,
      title: t.task.title,
      description: t.task.description,
      priority: t.task.priority,
      size: t.task.size ?? "",
      tagIds: t.task.tagIds.filter((id) => allTags.some((x) => x.id === id)),
      assigneeIds: ids,
    }));
    setDrafts(
      t.task.subtasks.map((s) => ({
        key: crypto.randomUUID(),
        title: s.title,
        description: s.description,
        dueDate: "",
        assigneeId: s.assigneeId && ids.includes(s.assigneeId) ? s.assigneeId : "",
        estimateHours: s.estimateHours != null ? String(s.estimateHours) : "",
      })),
    );
    setDirty(true);
    setNotice(`Plantilla «${t.name}» aplicada. Revisa los datos y crea la tarea.`);
  }

  async function saveAsTemplate() {
    const name = window.prompt("Nombre de la plantilla (si ya existe, se reemplaza):", form.title);
    if (!name?.trim()) return;
    const subtasks = isNew
      ? drafts.map((d) => ({ ...toApi(d), dueDate: null }))
      : (detail?.subtasks ?? []).map((s) => ({
          title: s.title,
          description: s.description,
          assigneeId: s.assigneeId,
          estimateHours: s.estimateHours,
        }));
    try {
      await api("/api/templates", {
        method: "POST",
        body: JSON.stringify({
          name: name.trim(),
          task: {
            title: form.title,
            description: form.description,
            priority: form.priority,
            size: form.size || null,
            assigneeIds: form.assigneeIds,
            tagIds: form.tagIds,
            subtasks,
          },
        }),
      });
      setNotice(`Guardada como plantilla «${name.trim()}».`);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function duplicate() {
    if (!taskId) return;
    if (dirty && !window.confirm("Hay cambios sin guardar que no se copiarán. ¿Duplicar igualmente?")) return;
    try {
      const copy = await api<{ id: string }>(`/api/tasks/${taskId}/duplicate`, { method: "POST" });
      onChanged();
      if (onOpenTask) onOpenTask(copy.id);
      else onClose();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function remove() {
    if (!taskId || !window.confirm("¿Enviar esta tarea a la papelera? Podrás restaurarla durante 30 días desde Administración.")) return;
    try {
      await api(`/api/tasks/${taskId}`, { method: "DELETE" });
      onChanged();
      onDeleted?.(taskId, form.title || detail?.title || "Tarea");
      onClose();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function addComment(body: string) {
    if (!body.trim() || !taskId) return false;
    try {
      await api(`/api/tasks/${taskId}/comments`, { method: "POST", body: JSON.stringify({ body }) });
      await load(false);
      onChanged();
      return true;
    } catch (err) {
      setError((err as Error).message);
      return false;
    }
  }
  /** A quién se puede mencionar: líderes activos y responsables de la tarea (los que la ven). */
  const projectMembers = new Set(projects?.find((p) => p.id === detail?.projectId)?.members.map((m) => m.id) ?? []);
  const mentionable = users.filter(
    (u) =>
      u.id !== me?.id &&
      !u.disabledAt &&
      (u.role === "ADMIN" ||
        (isLeaderRole(u.role) && (!projects || projectMembers.has(u.id))) ||
        detail?.assignees.some((a) => a.id === u.id)),
  );

  const sidePanel = !isNew && detail && (
    <aside className="flex max-h-[75vh] flex-col border-t border-slate-200 pt-4 lg:border-l lg:border-t-0 lg:pl-5 lg:pt-0">
      <div className="mb-3 flex gap-1 rounded-md bg-slate-100 p-1 text-sm">
        {showComments && (
          <button
            onClick={() => setTab("comments")}
            className={`flex-1 rounded px-2 py-1 ${tab === "comments" ? "bg-white font-medium shadow-sm" : "text-slate-500"}`}
          >
            Comentarios · {detail.comments.length}
          </button>
        )}
        <button
          onClick={() => setTab("history")}
          className={`flex-1 rounded px-2 py-1 ${tab === "history" || !showComments ? "bg-white font-medium shadow-sm" : "text-slate-500"}`}
        >
          Historial
        </button>
      </div>

      {tab === "comments" && showComments ? (
        <>
          <ul className="flex-1 space-y-3 overflow-y-auto">
            {detail.comments.length === 0 && <li className="text-xs text-slate-400">Sin comentarios aún.</li>}
            {detail.comments.map((c) => (
              <li key={c.id} className="flex gap-2">
                <Avatar user={c.author} size={22} />
                <div className="min-w-0">
                  <p className="text-xs text-slate-500">
                    <span className="font-medium text-slate-700">{c.author?.name ?? "Anónimo"}</span> · {timeAgo(c.createdAt)}
                  </p>
                  <CommentBody body={c.body} meId={me?.id} />
                </div>
              </li>
            ))}
          </ul>
          {canComment && (
            <MentionInput people={mentionable} placeholder={`Comentar como ${me?.name}…`} onSubmit={addComment} />
          )}
        </>
      ) : (
        <ul className="flex-1 space-y-2 overflow-y-auto">
          {detail.activities.map((a) => (
            <li key={a.id} className="flex gap-2 text-xs">
              <Avatar user={a.actor} size={18} />
              <p>
                <span className="font-medium">{a.actor?.name ?? "Alguien"}</span> {a.message}
                <span className="block text-slate-400">{timeAgo(a.createdAt)}</span>
              </p>
            </li>
          ))}
        </ul>
      )}
    </aside>
  );

  // ─── Vista de solo lectura (miembros / sin identificar) ───
  if (!isNew && !leader) {
    const overdue = detail ? isOverdue(detail.dueDate, detail.status) : false;
    return (
      <Modal title="Tarea" onClose={onClose} size="xl">
        {!detail ? (
          <p className="text-sm text-slate-500">{error ?? "Cargando…"}</p>
        ) : (
          <div className="grid gap-6 lg:grid-cols-[1fr_300px]">
            <div className="min-w-0 space-y-4">
              <h3 className="text-xl font-semibold leading-snug">{detail.title}</h3>

              {(detail.tags.length > 0 || detail.size) && (
                <div className="flex flex-wrap items-center gap-1.5">
                  {detail.size && (
                    <span className="rounded border border-slate-200 px-1.5 py-0.5 text-xs font-medium text-slate-600">
                      Tamaño {detail.size}
                    </span>
                  )}
                  {detail.tags.map((t) => (
                    <TagChip key={t.id} tag={t} />
                  ))}
                </div>
              )}

              {detail.reviewNote && (detail.status === "TODO" || detail.status === "IN_PROGRESS") && (
                <ReviewNoteBanner note={detail.reviewNote} />
              )}
              {detail.status !== "DONE" && <BlockedBanner task={detail} />}

              <dl className="grid grid-cols-2 gap-x-4 gap-y-3 rounded-lg bg-slate-50 p-3 text-sm sm:grid-cols-4">
                <div>
                  <dt className={labelCls}>Estado</dt>
                  <dd>
                    <StatusBadge status={detail.status as Status} />
                  </dd>
                </div>
                <div>
                  <dt className={labelCls}>Prioridad</dt>
                  <dd>
                    <span className={`rounded px-1.5 py-0.5 text-xs font-medium ${PRIORITY_STYLES[detail.priority]}`}>
                      {PRIORITY_LABELS[detail.priority]}
                    </span>
                  </dd>
                </div>
                <div>
                  <dt className={labelCls}>Vencimiento</dt>
                  <dd className={overdue ? "font-medium text-red-600" : ""}>
                    {detail.dueDate ? `${overdue ? "Vencida · " : ""}${formatDate(detail.dueDate)}` : "—"}
                    {detail.startDate && <span className="block text-xs text-slate-500">desde {formatDate(detail.startDate)}</span>}
                  </dd>
                </div>
                {detail.project && (
                  <div className="col-span-2">
                    <dt className={labelCls}>Proyecto</dt>
                    <dd className="flex items-center gap-1.5 truncate">
                      <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: detail.project.color }} aria-hidden />
                      {detail.project.name}
                      {detail.sprint && <span className="text-slate-500">· {detail.sprint.name}</span>}
                    </dd>
                  </div>
                )}
                <div>
                  <dt className={labelCls}>Asignada por</dt>
                  <dd className="flex items-center gap-1.5">
                    <Avatar user={detail.createdBy} size={18} />
                    <span className="truncate">{detail.createdBy?.name ?? "—"}</span>
                  </dd>
                </div>
                {detail.assignees.length > 1 && (
                  <div className="col-span-2">
                    <dt className={labelCls}>Responsables</dt>
                    <dd className="flex items-center gap-1.5">
                      <AvatarStack users={detail.assignees} size={20} max={5} />
                      <span className="truncate text-xs text-slate-600">{detail.assignees.map((u) => u.name.split(" ")[0]).join(", ")}</span>
                    </dd>
                  </div>
                )}
                {(detail.hours.estimate > 0 || detail.hours.logged > 0) && (
                  <div className="col-span-2">
                    <dt className={labelCls}>Tiempo</dt>
                    <dd className="text-sm">
                      {fmtDuration(detail.hours.logged)} reales
                      {detail.hours.estimate > 0 && <span className="text-slate-500"> / {fmtDuration(detail.hours.estimate)} estimadas</span>}
                    </dd>
                  </div>
                )}
              </dl>

              <div>
                <p className={labelCls}>Descripción</p>
                {detail.description.trim() ? (
                  <Markdown>{detail.description}</Markdown>
                ) : (
                  <p className="text-sm text-slate-400">Sin descripción.</p>
                )}
              </div>

              <SubtaskChecklist
                task={detail}
                me={me}
                mode={isAssignee ? "member" : "readonly"}
                onChanged={refresh}
                onError={setError}
              />

              {isAssignee && detail.subtasks.length === 0 && (detail.status === "TODO" || detail.status === "IN_PROGRESS") && (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={submitForReview}
                    disabled={detail.blocked}
                    className="rounded-md bg-indigo-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50"
                  >
                    Marcar como terminada y enviar a revisión
                  </button>
                  <TimerButton taskId={detail.id} onChanged={refresh} onError={setError} />
                </div>
              )}

              <section>
                <h3 className="mb-2 text-sm font-semibold">
                  Archivos {detail.attachments.length > 0 && <span className="font-normal text-slate-500">· {detail.attachments.length}</span>}
                </h3>
                <AttachmentList
                  task={detail}
                  subtaskId={null}
                  me={me}
                  canUpload={isAssignee}
                  onChanged={refresh}
                  onError={setError}
                  pasteTarget
                />
              </section>
              {error && <p className="text-sm text-red-600">{error}</p>}
            </div>
            {sidePanel}
          </div>
        )}
      </Modal>
    );
  }

  // ─── Vista de edición (líder) ───
  return (
    <Modal title={isNew ? "Nueva tarea" : "Editar tarea"} onClose={close} size="xl">
      <div className={isNew ? "" : "grid gap-6 lg:grid-cols-[1fr_300px]"}>
        <form onSubmit={save} className="min-w-0 space-y-4">
          {!isNew && detail && (
            <div className="flex flex-wrap items-center gap-3">
              <StatusBadge status={detail.status as Status} />
              <ProgressBar done={detail._count.subtasksDone} total={detail._count.subtasks} className="min-w-40 flex-1" />
            </div>
          )}
          {isNew && <TemplateSelect onApply={applyTemplate} />}
          {notice && (
            <p className="flex items-start justify-between gap-2 rounded-md bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
              {notice}
              <button type="button" onClick={() => setNotice(null)} aria-label="Cerrar aviso">
                ✕
              </button>
            </p>
          )}
          {!isNew && detail?.status === "REVIEW" && <ReviewPanel task={detail} onDone={refresh} onError={setError} />}
          {!isNew && detail && detail.status !== "DONE" && <BlockedBanner task={detail} />}
          {!isNew && detail?.reviewNote && detail.status !== "REVIEW" && detail.status !== "DONE" && (
            <p className="rounded-md bg-slate-50 px-3 py-2 text-xs text-slate-600">
              <span className="font-medium">Último rechazo:</span> {detail.reviewNote}
            </p>
          )}
          <div>
            <label className={labelCls}>Título</label>
            <input
              autoFocus={isNew}
              className={`${inputCls} text-base font-medium`}
              value={form.title}
              onChange={(e) => set("title", e.target.value)}
              placeholder="¿Qué hay que hacer?"
            />
          </div>

          {projectChoices.length > 0 && (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className={labelCls}>Proyecto</label>
                <select
                  className={inputCls}
                  value={form.projectId}
                  onChange={(e) => {
                    setForm((f) => ({ ...f, projectId: e.target.value, sprintId: "" }));
                    setDirty(true);
                  }}
                >
                  {projectChoices.map((p) => (
                    <option key={p.id} value={p.id} disabled={!p.canManage}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className={labelCls}>Sprint</label>
                <select className={inputCls} value={form.sprintId} onChange={(e) => set("sprintId", e.target.value)}>
                  <option value="">Backlog (sin sprint)</option>
                  {sprintChoices.map((x) => (
                    <option key={x.id} value={x.id} disabled={x.status === "CLOSED"}>
                      {x.name}
                      {x.status === "ACTIVE" ? " · en curso" : x.status === "CLOSED" ? " · cerrado" : " · planeado"}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          )}

          <div>
            <label className={labelCls}>
              Responsables{" "}
              <span className="font-normal normal-case text-slate-400">
                {form.assigneeIds.length > 1 ? `· ${form.assigneeIds.length} personas: reparte las subtareas abajo` : "· puedes elegir varias"}
              </span>
            </label>
            <AssigneePicker users={users} value={form.assigneeIds} onChange={(ids) => set("assigneeIds", ids)} />
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div>
              <label className={labelCls}>Prioridad</label>
              <select
                className={inputCls}
                value={form.priority}
                onChange={(e) => set("priority", e.target.value as Priority)}
              >
                {PRIORITIES.map((p) => (
                  <option key={p} value={p}>
                    {PRIORITY_LABELS[p]}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelCls}>Tamaño</label>
              <select className={inputCls} value={form.size} onChange={(e) => set("size", e.target.value as Size | "")}>
                <option value="">Sin estimar</option>
                {SIZES.map((z) => (
                  <option key={z} value={z}>
                    {SIZE_LABELS[z]} ({SIZE_POINTS[z]} pt)
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelCls} title="Opcional: para el cronograma">Inicio</label>
              <input
                type="date"
                className={inputCls}
                value={form.startDate}
                max={form.dueDate || undefined}
                onChange={(e) => set("startDate", e.target.value)}
              />
            </div>
            <div>
              <label className={labelCls}>Vencimiento</label>
              <input type="date" className={inputCls} value={form.dueDate} min={form.startDate || undefined} onChange={(e) => set("dueDate", e.target.value)} />
            </div>
          </div>

          <div>
            <label className={labelCls}>Etiquetas</label>
            <TagPicker
              value={form.tagIds}
              onChange={(ids) => set("tagIds", ids)}
              allTags={allTags}
              onTagCreated={(t) => setAllTags((a) => [...a, t].sort((x, y) => x.name.localeCompare(y.name)))}
            />
          </div>

          <div>
            <label className={labelCls}>Depende de</label>
            <DependencyPicker taskId={taskId} value={form.dependsOn} onChange={(ids) => set("dependsOn", ids)} />
          </div>

          {isNew && (
            <div>
              <label className={labelCls}>Repetir</label>
              <RepeatPicker value={repeat} onChange={setRepeat} />
            </div>
          )}

          {isNew ? (
            <>
              <AiSubtaskSuggest
                title={form.title}
                description={form.description}
                people={people}
                existing={drafts.map((d) => d.title)}
                onAdd={(list) =>
                  setDrafts((d) => [
                    ...d,
                    ...list.map((x) => ({
                      key: crypto.randomUUID(),
                      title: x.title,
                      description: x.description,
                      dueDate: "",
                      assigneeId: x.assigneeId ?? "",
                      estimateHours: x.estimateHours != null ? String(x.estimateHours) : "",
                    })),
                  ])
                }
              />
              <SubtaskDraftEditor drafts={drafts} people={people} onChange={setDrafts} />
            </>
          ) : (
            detail && (
              <>
                {dirty && form.assigneeIds.join() !== detail.assignees.map((u) => u.id).join() && (
                  <p className="rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-800">
                    Guarda los cambios de responsables para poder repartirles subtareas.
                  </p>
                )}
                <SubtaskChecklist task={detail} me={me} mode="leader" onChanged={refresh} onError={setError} />
                {detail.status !== "DONE" && (
                  <AiSubtaskSuggest
                    title={detail.title}
                    description={detail.description}
                    people={detail.assignees}
                    existing={detail.subtasks.map((x) => x.title)}
                    onAdd={async (list) => {
                      for (const x of list)
                        await api(`/api/tasks/${detail.id}/subtasks`, { method: "POST", body: JSON.stringify(x) });
                      await refresh();
                    }}
                  />
                )}
                {(detail.hours.estimate > 0 || detail.hours.logged > 0) && (
                  <p className="text-xs text-slate-500">
                    ⏱ {fmtDuration(detail.hours.logged)} registradas
                    {detail.hours.estimate > 0 && ` de ${fmtDuration(detail.hours.estimate)} estimadas`}
                    {detail.hours.estimate > 0 && detail.hours.logged > detail.hours.estimate && (
                      <span className="font-medium text-[var(--bad-text)]"> · por encima de lo estimado</span>
                    )}
                  </p>
                )}
                <section>
                  <h3 className="mb-2 text-sm font-semibold">
                    Archivos {detail.attachments.length > 0 && <span className="font-normal text-slate-500">· {detail.attachments.length}</span>}
                  </h3>
                  <AttachmentList task={detail} subtaskId={null} me={me} canUpload onChanged={refresh} onError={setError} pasteTarget />
                </section>
              </>
            )
          )}

          <div>
            <label className={labelCls}>Descripción</label>
            <MarkdownEditor value={form.description} onChange={(v) => set("description", v)} />
          </div>


          {error && <p className="text-sm text-red-600">{error}</p>}

          <div className="flex items-center justify-between">
            <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
              {!isNew && (
                <button type="button" onClick={remove} className="text-red-600 hover:underline">
                  Eliminar
                </button>
              )}
              {!isNew && (
                <button type="button" onClick={duplicate} className="text-slate-600 hover:underline">
                  Duplicar
                </button>
              )}
              <button
                type="button"
                onClick={saveAsTemplate}
                disabled={!form.title.trim()}
                className="text-slate-600 hover:underline disabled:opacity-40"
              >
                Guardar como plantilla
              </button>
            </div>
            <div className="flex gap-2">
              <button type="button" onClick={close} className="rounded-md px-3 py-1.5 text-sm hover:bg-slate-100">
                {isNew ? "Cancelar" : "Cerrar"}
              </button>
              <button
                type="submit"
                disabled={saving || (!isNew && !dirty)}
                className="rounded-md bg-indigo-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50"
              >
                {saving ? "Guardando…" : isNew ? (repeat.frequency ? "Crear y repetir" : "Crear y asignar") : "Guardar cambios"}
              </button>
            </div>
          </div>
          {!isNew && detail && (
            <p className="text-xs text-slate-400">
              Creada {timeAgo(detail.createdAt)}
              {detail.createdBy ? ` por ${detail.createdBy.name}` : ""}
            </p>
          )}
        </form>
        {sidePanel}
      </div>
    </Modal>
  );
}
