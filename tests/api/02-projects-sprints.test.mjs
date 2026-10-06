import { test, before } from "node:test";
import assert from "node:assert/strict";
import { A, C, L, call, login } from "./helpers.mjs";

let gen, portal, s1, s2, newT;

before(async () => {
  for (const e of [A, C, L]) assert.equal(await login(e), 200);
  const r = await call(A, "GET", "/api/projects");
  [gen, portal] = r.j;
  s1 = portal.sprints.find((s) => s.status === "ACTIVE");
  s2 = portal.sprints.find((s) => s.status === "PLANNED");
});

test("visibilidad por proyecto", async () => {
  assert.ok(gen.isDefault && portal.name === "Portal de clientes");
  assert.equal(s1.stats.total, 4);
  let r = await call(C, "GET", "/api/projects");
  assert.equal(r.j.length, 1);
  assert.ok(r.j[0].canManage);
  r = await call(C, "GET", "/api/tasks");
  assert.ok(r.j.every((t) => t.projectId === portal.id));
  const all = (await call(A, "GET", "/api/tasks")).j;
  const genTask = all.find((t) => t.projectId === gen.id);
  assert.equal((await call(C, "GET", `/api/tasks/${genTask.id}`)).s, 404);
  assert.equal((await call(C, "PATCH", `/api/tasks/${genTask.id}`, { title: "x" })).s, 404);
  assert.equal((await call(C, "POST", "/api/tasks", { title: "En general", projectId: gen.id })).s, 403);
  r = await call(L, "GET", "/api/tasks");
  assert.ok(r.j.every((t) => t.assignees.some((a) => a.email === L)), "miembro solo ve lo suyo");
});

test("crear, mover de proyecto y sprint", async () => {
  let r = await call(C, "POST", "/api/tasks", { title: "Tarea sprint", projectId: portal.id, sprintId: s1.id });
  assert.equal(r.s, 201);
  assert.equal(r.j.sprint?.id, s1.id);
  newT = r.j.id;
  r = await call(A, "PATCH", `/api/tasks/${newT}`, { projectId: gen.id });
  assert.equal(r.j.projectId, gen.id);
  assert.equal(r.j.sprintId, null, "al cambiar de proyecto se quita el sprint");
  assert.equal((await call(C, "GET", `/api/tasks/${newT}`)).s, 404);
  r = await call(A, "PATCH", `/api/tasks/${newT}`, { projectId: portal.id, sprintId: s1.id });
  assert.equal(r.j.sprintId, s1.id);
  r = await call(A, "POST", `/api/projects/${gen.id}/sprints`, { startDate: "2026-10-01", endDate: "2026-10-14" });
  assert.equal(r.s, 201);
  assert.equal((await call(A, "PATCH", `/api/tasks/${newT}`, { sprintId: r.j.id })).s, 400, "sprint de otro proyecto");
  assert.equal((await call(A, "POST", `/api/sprints/${s2.id}/start`)).s, 409, "un solo sprint en curso");
});

test("gestión de proyectos y permisos", async () => {
  let r = await call(C, "POST", "/api/projects", { name: "App móvil", memberIds: [] });
  assert.equal(r.s, 201);
  const app = r.j;
  assert.equal((await call(C, "PATCH", `/api/projects/${app.id}`, { memberIds: [] })).s, 400, "no puede quitarse");
  assert.ok((await call(C, "PATCH", `/api/projects/${app.id}`, { archived: true })).j.archivedAt);
  assert.equal((await call(C, "PATCH", `/api/projects/${gen.id}`, { name: "Otro" })).s, 403);
  assert.equal((await call(C, "DELETE", `/api/projects/${app.id}`)).s, 403);
  assert.equal((await call(A, "DELETE", `/api/projects/${app.id}`)).s, 200);
});

test("cerrar sprints con resumen y traspaso", async () => {
  let r = await call(C, "POST", `/api/sprints/${s1.id}/close`, { moveTo: s2.id });
  assert.equal(r.s, 200);
  assert.equal(r.j.movedTo.name, "Sprint 2");
  assert.equal(r.j.total, 5);
  assert.equal(r.j.movedTasks.length, 4);
  r = await call(C, "GET", "/api/projects");
  const p = r.j.find((x) => x.id === portal.id);
  assert.equal(p.sprints.find((s) => s.id === s1.id).report.done, 1);
  assert.equal(p.sprints.find((s) => s.id === s2.id).stats.total, 4);
  assert.equal((await call(C, "POST", `/api/sprints/${s2.id}/start`)).s, 200);
  r = await call(C, "POST", `/api/sprints/${s2.id}/close`, { moveTo: "new" });
  assert.equal(r.j.movedTo.name, "Sprint 3");
});

test("métricas, burndown, capacidad y papelera por proyecto", async () => {
  let r = await call(C, "GET", `/api/metrics/burndown?kind=sprint&id=${s1.id}&unit=tasks`);
  assert.equal(r.j.scope.name, "Sprint 1");
  assert.equal((await call(C, "GET", `/api/metrics/burndown?kind=project&id=${gen.id}`)).s, 404);
  assert.equal((await call(C, "GET", "/api/metrics?days=30")).s, 200);
  r = await call(C, "GET", "/api/metrics/capacity");
  assert.equal(r.j.length, 4, "solo personas del Portal");
  assert.ok([200, 204].includes((await call(C, "DELETE", `/api/tasks/${newT}`)).s));
  assert.equal((await call(C, "GET", "/api/trash")).j.items.length, 1);
  assert.equal((await call(C, "POST", `/api/trash/${newT}`)).s, 200, "restaurar");
});
