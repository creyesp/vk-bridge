import { test } from "node:test";
import assert from "node:assert/strict";
import { toolLabel, duration, stepsSummary, planState } from "../src/web/conversation.js";

test("toolLabel nombra la acción en castellano y deja el nombre corto de las MCP", () => {
  assert.equal(toolLabel("Bash"), "Ejecutó");
  assert.equal(toolLabel("Read"), "Leyó");
  assert.equal(toolLabel("Edit"), "Editó");
  assert.equal(toolLabel("Write"), "Escribió");
  assert.equal(toolLabel("Grep"), "Buscó");
  assert.equal(toolLabel("mcp__claude-in-chrome__computer"), "computer");
  assert.equal(toolLabel("Raro"), "Raro");
});

test("duration en s, min y h", () => {
  assert.equal(duration(900), "1 s");
  assert.equal(duration(27_000), "27 s");
  assert.equal(duration(133_000), "2 min 13 s");
  assert.equal(duration(3_720_000), "1 h 2 min");
});

test("stepsSummary dice qué hizo, como la app: «Ejecutó 2 comandos, leyó un archivo»", () => {
  assert.equal(stepsSummary([]), "Pensando");
  assert.equal(stepsSummary([{ kind: "thinking" }]), "Pensó");
  assert.equal(stepsSummary([{ kind: "tool", name: "Bash" }]), "Ejecutó un comando");
  assert.equal(stepsSummary([{ kind: "tool", name: "Bash" }, { kind: "result" }, { kind: "tool", name: "Read" }, { kind: "tool", name: "Bash" }]), "Ejecutó 2 comandos, leyó un archivo");
  assert.equal(stepsSummary([{ kind: "tool", name: "Edit" }, { kind: "tool", name: "Edit" }, { kind: "tool", name: "mcp__ccd_turn__update_plan" }]), "Editó 2 archivos, actualizó el plan");
  assert.equal(stepsSummary([{ kind: "tool", name: "Grep" }, { kind: "tool", name: "WebFetch" }, { kind: "tool", name: "Agent" }, { kind: "tool", name: "mcp__x__notion-search" }]),
    "Hizo una búsqueda, leyó una página, lanzó un subagente y una acción más");
  assert.equal(stepsSummary([{ kind: "tool", name: "mcp__x__notion-search" }, { kind: "tool", name: "mcp__x__notion-search" }]), "Usó notion-search 2 veces");
});

test("planState rearma la lista de tareas: items la reemplaza, advance y done/start la mueven", () => {
  const up = (input: object) => ({ kind: "tool", name: "mcp__ccd_turn__update_plan", input: JSON.stringify(input) });
  assert.equal(planState([{ kind: "tool", name: "Bash", input: "{}" }]), undefined);
  const items = [{ content: "A", status: "in_progress" }, { content: "B", status: "pending" }, { content: "C", status: "pending" }];
  assert.deepEqual(planState([up({ items })]).map((x: any) => x.status), ["in_progress", "pending", "pending"]);
  assert.deepEqual(planState([up({ items }), up({ advance: true })]).map((x: any) => x.status), ["completed", "in_progress", "pending"]);
  assert.deepEqual(planState([up({ items }), up({ done: [1, 2], start: 3 })]).map((x: any) => x.status), ["completed", "completed", "in_progress"]);
  assert.deepEqual(planState([up({ items }), up({ advance: true }), up({ advance: true }), up({ advance: true })]).map((x: any) => x.status), ["completed", "completed", "completed"]);
  // Un wrap_up cierra la lista.
  assert.deepEqual(planState([up({ items }), { kind: "tool", name: "mcp__ccd_turn__wrap_up", input: "{}" }]).map((x: any) => x.status), ["completed", "completed", "completed"]);
  // Una entrada recortada o rota no rompe nada.
  assert.deepEqual(planState([up({ items }), { kind: "tool", name: "mcp__ccd_turn__update_plan", input: "{\"items\": [" }]).map((x: any) => x.content), ["A", "B", "C"]);
});

test("splitAttachments separa las líneas «Adjunto:» y deja el nombre sin la fecha", async () => {
  const { splitAttachments } = await import("../src/web/conversation.js");
  assert.deepEqual(splitAttachments("mirá\n\nAdjunto: /x/inbox/S1/20261201T014054-cuadro rojo.png\nAdjunto: /x/doc.pdf"), {
    text: "mirá", files: [{ path: "/x/inbox/S1/20261201T014054-cuadro rojo.png", name: "cuadro rojo.png" }, { path: "/x/doc.pdf", name: "doc.pdf" }],
  });
  assert.deepEqual(splitAttachments("sin nada"), { text: "sin nada", files: [] });
});

test("wrapInfo: el cuadro de cierre de la app con su resumen, su pregunta y botones que mandan una respuesta", async () => {
  const { wrapInfo } = await import("../src/web/conversation.js");
  const inp = JSON.stringify({ recap: "Quedó subido a la PR 77.", ask: "¿A qué space querés que llegue?", actions: [
    { label: "Te paso el space" }, { action: "commit", label: "ignorado" }, { action: "archive" }, { action: "create_pr" }, { label: "" },
  ] });
  assert.deepEqual(wrapInfo(inp), {
    recap: "Quedó subido a la PR 77.", ask: "¿A qué space querés que llegue?",
    buttons: [{ label: "Te paso el space", text: "Te paso el space" }, { label: "Hacer commit", text: "Hacé el commit." }, { label: "Crear PR", text: "Creá la PR." }],
  });
  assert.deepEqual(wrapInfo(JSON.stringify({ recap: "Listo." })), { recap: "Listo.", ask: "", buttons: [] });
  assert.equal(wrapInfo("{roto"), undefined);
  assert.equal(wrapInfo(JSON.stringify({})), undefined);
});

// UX etapa 5: la conversación en el panel de la sesión.
const U = (i: number) => ({ kind: "user", text: `u${i}`, at: `2026-12-07T10:${String(i % 60).padStart(2, "0")}:00Z` });
const A = (i: number) => ({ kind: "assistant", text: `a${i}`, at: "2026-12-07T10:00:00Z" });
const turns = (n: number) => Array.from({ length: n }, (_, i) => [U(i), { kind: "tool", name: "Bash", toolUseId: `t${i}` }, { kind: "result", toolUseId: `t${i}` }, A(i)]).flat();

test("messageWindow: con 60 mensajes o menos se dibuja todo", async () => {
  const { messageWindow } = await import("../src/web/conversation.js");
  assert.deepEqual(messageWindow([], 60), { start: 0, hidden: 0 });
  assert.deepEqual(messageWindow(turns(30), 60), { start: 0, hidden: 0 }); // 30 turnos = 60 mensajes
});

test("messageWindow: los últimos 60 mensajes, cortando en un mensaje tuyo y con los pasos del turno", async () => {
  const { messageWindow } = await import("../src/web/conversation.js");
  const es = turns(45); // 90 mensajes, 4 entradas por turno
  // Quedan 60: los últimos 30 turnos, desde el user del turno 15.
  assert.deepEqual(messageWindow(es, 60), { start: 15 * 4, hidden: 30 });
  assert.equal(es[messageWindow(es, 60).start].kind, "user");
  // «Cargar anteriores» pide 60 más.
  assert.deepEqual(messageWindow(es, 120), { start: 0, hidden: 0 });
  // Las entradas laterales (side) no cuentan como mensajes.
  const side = [...turns(31), { kind: "assistant", side: true, text: "x" }];
  assert.equal(messageWindow(side, 60).hidden, 2);
});

test("messageWindow: si el corte cae en una respuesta, retrocede hasta el mensaje tuyo de ese turno", async () => {
  const { messageWindow } = await import("../src/web/conversation.js");
  // Un turno con dos respuestas: el corte en la segunda vuelve al user.
  const es = [U(0), A(0), U(1), A(1), A(2), U(2), A(3)];
  // 7 mensajes, mostrar 4: el 4.º desde el final es A(1) → el turno arranca en U(1), índice 2, y quedan ocultos U(0) y A(0).
  assert.deepEqual(messageWindow(es, 4), { start: 2, hidden: 2 });
});

test("messageWindow: nunca separa una acción de su resultado (un resultado que llega después de un mensaje tuyo)", async () => {
  const { messageWindow } = await import("../src/web/conversation.js");
  const es = [U(0), A(0), U(1), { kind: "tool", name: "Bash", toolUseId: "x" }, U(2), { kind: "result", toolUseId: "x" }, A(2), U(3), A(3)];
  // Mostrar 3 cortaría en U(2), pero el resultado de «x» quedaría sin su acción: retrocede hasta la acción.
  assert.deepEqual(messageWindow(es, 3), { start: 3, hidden: 3 });
});

test("messageWindow: un turno largo (un mensaje tuyo y 200 respuestas) también se corta en 60", async () => {
  const { messageWindow } = await import("../src/web/conversation.js");
  const es: any[] = [U(0)];
  for (let i = 0; i < 200; i++) es.push({ kind: "tool", name: "Bash", toolUseId: `t${i}` }, { kind: "result", toolUseId: `t${i}` }, A(i));
  const w = messageWindow(es, 60);
  assert.equal(w.hidden, 141);
  // Arranca con los pasos que llevan al primer mensaje que se ve.
  assert.equal(es[w.start].kind, "tool");
  assert.equal(es.slice(w.start).filter((e) => e.kind === "assistant").length, 60);
});

test("dockFor: el permiso se acopla al composer con Y y N; la pregunta, sin atajos", async () => {
  const { dockFor } = await import("../src/web/conversation.js");
  assert.equal(dockFor({ machineConnected: true }), null);
  const perm = { requestId: "r1", kind: "permission", actionable: true, tool: "Bash", description: "Empujar la rama", inputPreview: "git push -u origin feat/x" };
  assert.deepEqual(dockFor({ machineConnected: true, pending: perm, pendingCount: 3 }), {
    kind: "permission", requestId: "r1", title: "Pide permiso para ejecutar", count: "1 de 3", detail: "Empujar la rama", code: "git push -u origin feat/x", actionable: true, keys: true, note: "",
  });
  const d = dockFor({ machineConnected: true, pending: { ...perm, tool: "Edit", description: undefined, inputPreview: undefined } });
  assert.equal(d.title, "Pide permiso para editar"); assert.equal(d.count, ""); assert.equal(d.detail, ""); assert.equal(d.code, "");
  assert.equal(dockFor({ machineConnected: true, pending: { ...perm, tool: "mcp__x__notion-search" } }).title, "Pide permiso para usar notion-search");
  const q = dockFor({ machineConnected: true, pending: { requestId: "r2", kind: "question", actionable: true, tool: "AskUserQuestion", questions: [{ question: "¿Squash o merge?", options: [] }] } });
  assert.equal(q.kind, "question"); assert.equal(q.title, "Te hace una pregunta"); assert.equal(q.actionable, true); assert.equal(q.keys, false);
});

test("dockFor: sin poder contestar desde acá, se acopla igual y dice por qué (y no hay atajos)", async () => {
  const { dockFor } = await import("../src/web/conversation.js");
  const perm = { requestId: "r1", kind: "permission", actionable: true, tool: "Bash" };
  const off = dockFor({ machineConnected: false, pending: perm });
  assert.equal(off.actionable, false); assert.equal(off.keys, false); assert.equal(off.note, "La máquina está desconectada.");
  const present = dockFor({ machineConnected: true, pending: { ...perm, actionable: false } });
  assert.equal(present.actionable, false); assert.equal(present.note, "Contestala en la sesión: la máquina está en modo Presente.");
});

test("liveStatus: mientras trabaja, el paso en curso y cuánto lleva; sin botón de detener (el centro no sabe interrumpir)", async () => {
  const { liveStatus } = await import("../src/web/conversation.js");
  const now = Date.parse("2026-12-07T10:03:10Z");
  const es = [{ kind: "user", at: "2026-12-07T10:00:00Z", text: "x" }, { kind: "tool", name: "Read", toolUseId: "a", summary: "src/a.ts" }, { kind: "result", toolUseId: "a" },
    { kind: "tool", name: "Bash", toolUseId: "b", summary: "pnpm test" }];
  assert.deepEqual(liveStatus({ col: "working" }, es, now), { text: "Ejecutando pnpm test", elapsed: "3 min 10 s", stop: false });
  // Con el resultado ya llegado, piensa; sin conversación, trabaja.
  assert.equal(liveStatus({ col: "working" }, [...es, { kind: "result", toolUseId: "b" }], now).text, "Pensando");
  assert.equal(liveStatus({ col: "working" }, [...es, { kind: "thinking" }], now).text, "Pensando");
  assert.deepEqual(liveStatus({ col: "working" }, [], now), { text: "Trabajando", elapsed: "", stop: false });
  assert.equal(liveStatus({ col: "working" }, [es[0], { kind: "tool", name: "Edit", toolUseId: "c", summary: "a.ts" }], now).text, "Editando a.ts");
  assert.equal(liveStatus({ col: "working" }, [es[0], { kind: "tool", name: "mcp__x__notion-search", toolUseId: "c", summary: "" }], now).text, "Usando notion-search");
  // Con la máquina desconectada no se sabe qué hace: sin barra.
  assert.equal(liveStatus({ col: "working", machineConnected: false }, es, now), null);
  // Solo mientras trabaja, y nunca con un pedido abierto (eso se acopla aparte).
  assert.equal(liveStatus({ col: "yours" }, es, now), null);
  assert.equal(liveStatus({ col: "working", pending: { kind: "permission" } }, es, now), null);
  assert.equal(liveStatus({ col: "working", error: "x" }, es, now), null);
});

test("dockKey: Y aprueba y N rechaza solo un permiso que se puede contestar, y nunca mientras escribís", async () => {
  const { dockKey } = await import("../src/web/conversation.js");
  const dock = { kind: "permission", actionable: true, keys: true };
  const ok = { typing: false, field: false, menu: false, dialog: false, busy: false, shownMs: 2000, dock };
  assert.equal(dockKey({ key: "y" }, ok), "allow");
  assert.equal(dockKey({ key: "Y" }, ok), "allow");
  assert.equal(dockKey({ key: "n" }, ok), "deny");
  assert.equal(dockKey({ key: "x" }, ok), null);
  for (const mod of ["metaKey", "ctrlKey", "altKey", "repeat"]) assert.equal(dockKey({ key: "y", [mod]: true }, ok), null, mod);
  for (const k of ["typing", "field", "menu", "dialog"]) assert.equal(dockKey({ key: "y" }, { ...ok, [k]: true }), null, k);
  // Con una respuesta en camino, o un pedido que recién apareció (el siguiente de «1 de 3»), una tecla de más no aprueba lo que no viste.
  assert.equal(dockKey({ key: "y" }, { ...ok, busy: true }), null);
  assert.equal(dockKey({ key: "y" }, { ...ok, shownMs: 200 }), null);
  assert.equal(dockKey({ key: "y" }, { ...ok, shownMs: 700 }), "allow");
  assert.equal(dockKey({ key: "y" }, { ...ok, dock: null }), null);
  assert.equal(dockKey({ key: "y" }, { ...ok, dock: { ...dock, keys: false } }), null);
});

test("sessionHeader: dos líneas (estado y título; los datos en una línea) y las acciones como íconos que también están en ⋯", async () => {
  const { sessionHeader } = await import("../src/web/conversation.js");
  const c = { col: "yours", pending: { kind: "permission", actionable: true }, machineConnected: true, title: "[Claude] Rollout de flags", project: "billing-web", machine: "mbp-14", agent: "claude",
    origin: "app", branch: "feat/flags", priority: "high", updatedAt: "2026-12-07T10:00:00Z" };
  const h = sessionHeader(c, { archived: false });
  assert.equal(h.state, "decide"); assert.equal(h.stateLabel, "Decidir"); assert.equal(h.title, "Rollout de flags");
  assert.deepEqual(h.meta, [{ k: "project", text: "billing-web" }, { k: "machine", text: "mbp-14" }, { k: "agent", text: "Claude" }, { k: "origin", text: "app" }, { k: "branch", text: "feat/flags" }]);
  assert.deepEqual(h.icons.map((x: any) => x.id), ["priority", "waiting", "done"]);
  assert.equal(h.icons[0].label, "Prioridad: Alta");
  // Todo ícono está también en el menú ⋯ (en el celular los íconos no entran).
  for (const i of h.icons) assert.ok(h.menu.some((m: any) => m.id === i.id), i.id);
  assert.deepEqual(h.menu.map((x: any) => x.id), ["priority", "waiting", "done", "coordinator"]);
});

test("sessionHeader: lo marcado a mano se ve prendido; la nota de espera y las etiquetas raras van en los datos", async () => {
  const { sessionHeader } = await import("../src/web/conversation.js");
  const base = { machineConnected: true, title: "T", project: "p", machine: "m", agent: "codex", updatedAt: "2026-12-07T10:00:00Z" };
  const w = sessionHeader({ ...base, col: "waiting", manual: { state: "waiting", note: "Ana con el contrato", at: "x" }, coordinator: true, detected: true, scheduled: "cada día", loop: true }, { archived: false });
  assert.equal(w.state, "waiting");
  assert.deepEqual(w.meta.map((x: any) => x.text), ["p", "m", "Codex", "sin hooks", "programada: cada día", "con loop", "Espera: Ana con el contrato"]);
  const wi = w.icons.find((x: any) => x.id === "waiting");
  assert.equal(wi.pressed, true); assert.equal(wi.label, "Quitar «Esperando a otros»");
  assert.equal(w.icons.find((x: any) => x.id === "done").pressed, false);
  assert.deepEqual(w.menu.map((x: any) => x.id), ["priority", "waiting", "done", "coordinator", "idea"]);
  assert.equal(w.menu.find((x: any) => x.id === "coordinator").label, "Dejar de coordinar");
  const d = sessionHeader({ ...base, col: "done", manual: { state: "done", at: "x" } }, { archived: false });
  assert.equal(d.icons.find((x: any) => x.id === "done").label, "Quitar «Terminada»");
  // Viendo las archivadas no se cambia la prioridad (como antes).
  const a = sessionHeader({ ...base, col: "done" }, { archived: true });
  assert.ok(!a.icons.some((x: any) => x.id === "priority")); assert.ok(!a.menu.some((x: any) => x.id === "priority"));
  assert.equal(sessionHeader({ ...base, col: "working", error: "boom" }, {}).state, "error");
  // La máquina desconectada se dice en los datos, al lado de la máquina.
  assert.deepEqual(sessionHeader({ ...base, col: "working", machineConnected: false }, {}).meta.slice(1, 3), [{ k: "machine", text: "m" }, { k: "offline", text: "desconectada" }]);
});

test("sessionHeader: una sesión viva en el tmux de vk tiene el ícono Terminal; cerrada, desconectada o sin tmux, no", async () => {
  const { sessionHeader } = await import("../src/web/conversation.js");
  const base = { col: "yours", machineConnected: true, title: "T", project: "p", machine: "m", agent: "claude", updatedAt: "2026-12-07T10:00:00Z" };
  const ids = (c: any) => sessionHeader(c, { archived: false }).icons.map((x: any) => x.id);
  assert.deepEqual(ids({ ...base, viaTmux: true }), ["terminal", "priority", "waiting", "done"]);
  assert.ok(sessionHeader({ ...base, viaTmux: true }, { archived: false }).menu.some((m: any) => m.id === "terminal"));
  assert.ok(!ids({ ...base, viaTmux: true, resumable: true }).includes("terminal"));
  assert.ok(!ids({ ...base, viaTmux: true, machineConnected: false }).includes("terminal"));
  assert.ok(!ids(base).includes("terminal"));
});
