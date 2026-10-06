import { test, before } from "node:test";
import assert from "node:assert/strict";
import { A, B, C, L, call, cookie, login } from "./helpers.mjs";

before(async () => {
  for (const e of [A, C, L]) assert.equal(await login(e), 200);
});

/** Abre el canal en vivo y junta los eventos que llegan */
async function listen(email) {
  const ctrl = new AbortController();
  const res = await fetch(B + "/api/events", { headers: { cookie: cookie(email) }, signal: ctrl.signal });
  assert.equal(res.status, 200);
  assert.match(res.headers.get("content-type"), /text\/event-stream/);
  const events = [];
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = "";
  (async () => {
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let i;
        while ((i = buf.indexOf("\n\n")) >= 0) {
          const block = buf.slice(0, i);
          buf = buf.slice(i + 2);
          const ev = block.match(/^event: (.+)$/m)?.[1];
          const data = block.match(/^data: (.+)$/m)?.[1];
          if (ev) events.push({ ev, data: data ? JSON.parse(data) : {} });
        }
      }
    } catch {
      /* cerrado */
    }
  })();
  return { events, close: () => ctrl.abort() };
}

const waitFor = async (fn, ms = 4000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    if (fn()) return true;
    await new Promise((r) => setTimeout(r, 50));
  }
  return false;
};

test("sin sesión no hay canal en vivo", async () => {
  const r = await fetch(B + "/api/events");
  assert.equal(r.status, 401);
});

test("los cambios llegan al instante y los avisos solo a su destinatario", async () => {
  const carlos = await listen(C);
  const luis = await listen(L);
  assert.ok(await waitFor(() => carlos.events.some((e) => e.ev === "ready")), "conectado");
  const projects = (await call(A, "GET", "/api/projects")).j;
  const portal = projects.find((p) => p.name === "Portal de clientes");
  const luisId = (await call(A, "GET", "/api/users")).j.find((u) => u.email === L).id;
  const r = await call(A, "POST", "/api/tasks", { title: "En vivo", projectId: portal.id, assigneeIds: [luisId] });
  assert.equal(r.s, 201);
  assert.ok(await waitFor(() => carlos.events.some((e) => e.ev === "tasks" && e.data.taskIds.includes(r.j.id))), "carlos recibe el cambio");
  assert.ok(await waitFor(() => luis.events.some((e) => e.ev === "notifications")), "luis recibe su aviso");
  assert.ok(!carlos.events.some((e) => e.ev === "notifications"), "carlos no recibe el aviso de luis");
  await call(C, "POST", `/api/projects/${portal.id}/sprints`, { startDate: "2026-12-01", endDate: "2026-12-14" });
  assert.ok(await waitFor(() => luis.events.some((e) => e.ev === "projects")), "cambios de proyectos");
  carlos.close();
  luis.close();
});
