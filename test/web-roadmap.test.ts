import { test } from "node:test";
import assert from "node:assert/strict";
import { pct, attention, nextTasks, notStarted, barRange, plannedMarks, timelineGroups, horizonColumns, trayFor, frontLabel, daysLeft, milestoneState, suggestClose, whoParts, whoFrom, initiativesForSession, changedOnly, createLoader, holdRedraw } from "../src/web/roadmap.js";

const T = (id: string, status: string, extra: object = {}): any => ({ id, initiativeId: "i1", status, archived: false, createdAt: "2026-11-01T10:00:00Z", closedAt: null, targetDate: null, waitingOn: null, ...extra });
const I = (extra: object = {}): any => ({ id: "i1", kind: "project", horizon: "now", archived: false, objectiveId: null, front: null, order: 0, waitingOn: null, ...extra });

test("pct: continuas sin %, dark no suma y cancelled no cuenta", () => {
  assert.equal(pct(I({ kind: "continuous" }), []), null);
  assert.equal(pct(I(), []), 0);
  assert.equal(pct(I(), [T("a", "done"), T("b", "done"), T("c", "dark"), T("d", "cancelled")]), 67);
  assert.equal(pct(I(), [T("a", "done"), T("b", "done", { archived: true }), T("c", "todo")]), 50);
});

test("attention: espera a César, listo para prender y terceros, lo más viejo primero", () => {
  const tasks = [
    T("a", "doing", { waitingOn: { who: "person:cesar", since: "2026-12-02T00:00:00Z" } }),
    T("b", "hold", { waitingOn: { who: "person:cesar", since: "2026-11-28T00:00:00Z" } }),
    T("c", "done", { waitingOn: { who: "person:cesar", since: "2026-11-01T00:00:00Z" } }),
    T("d", "dark", { closedAt: null, updatedAt: "2026-12-01T00:00:00Z" }),
    T("e", "review", { waitingOn: { who: "external:OpenAI", since: "2026-12-01T00:00:00Z" } }),
  ];
  const inis = [I({ id: "i2", waitingOn: { who: "person:cesar", since: "2026-11-20T00:00:00Z" } })];
  const a = attention(tasks, inis);
  assert.deepEqual(a.waiting.map((r: any) => r.id), ["i2", "b", "a"]);
  assert.equal(a.waiting[0].kind, "initiative");
  assert.deepEqual(a.ready.map((r: any) => r.id), ["d"]);
  assert.deepEqual(a.external.map((r: any) => r.id), ["e"]);
});

test("nextTasks: abiertas, primero lo que espera, después por fecha", () => {
  const ts = [T("a", "todo", { targetDate: "2026-12-20" }), T("b", "todo"), T("c", "doing", { waitingOn: { who: "person:cesar", since: "x" } }), T("d", "done"), T("e", "todo", { targetDate: "2026-12-10" })];
  assert.deepEqual(nextTasks(I(), ts).map((t: any) => t.id), ["c", "e", "a"]);
});

test("barRange: de la tarea más vieja a hoy, con objetivo; sin arrancar es fantasma", () => {
  const ts = [T("a", "done", { createdAt: "2026-11-01T10:00:00Z", closedAt: "2026-11-10T10:00:00Z" }), T("b", "doing", { createdAt: "2026-11-05T10:00:00Z", targetDate: "2026-12-28" })];
  assert.deepEqual(barRange(I(), ts, "2026-12-03"), { start: "2026-11-01", end: "2026-12-03", target: "2026-12-28", ghost: false });
  assert.deepEqual(barRange(I(), [T("a", "done", { closedAt: "2026-11-10T10:00:00Z" })], "2026-12-03"), { start: "2026-11-01", end: "2026-11-10", target: null, ghost: false });
  assert.deepEqual(barRange(I(), [], "2026-12-03"), { start: "2026-12-03", end: "2026-12-31", target: null, ghost: true });
  assert.deepEqual(barRange(I(), [T("a", "todo", { targetDate: "2027-01-15" })], "2026-12-03"), { start: "2026-12-03", end: "2027-01-15", target: null, ghost: true });
  assert.equal(notStarted(I(), [T("a", "todo"), T("b", "cancelled")]), true);
  assert.equal(notStarted(I(), [T("a", "doing")]), false);
});

test("plannedMarks: todo con fecha y cuántas sin fecha", () => {
  assert.deepEqual(plannedMarks(I(), [T("a", "todo", { targetDate: "2026-12-20" }), T("b", "todo"), T("c", "todo"), T("d", "doing")]), { dated: [{ taskId: "a", date: "2026-12-20" }], undated: 2 });
});

test("timelineGroups: por objetivo, archivado va a «Sin objetivo», ideas solo sin filtro", () => {
  const objs = [{ id: "o1", archived: false, ideas: [{ id: "x", text: "idea" }] }, { id: "o2", archived: true, ideas: [] }, { id: "o3", archived: false, ideas: [] }];
  const inis = [I({ id: "a", objectiveId: "o1", front: "desarrollo" }), I({ id: "b", objectiveId: "o2" }), I({ id: "c" }), I({ id: "d", objectiveId: "o1", horizon: "done" })];
  const g = timelineGroups(objs, inis, null);
  assert.deepEqual(g.map((x: any) => [x.objective?.id ?? null, x.initiatives.map((i: any) => i.id), x.ideas.length]), [["o1", ["a"], 1], [null, ["b", "c"], 0]]);
  const f = timelineGroups(objs, inis, "desarrollo");
  assert.deepEqual(f.map((x: any) => [x.objective?.id ?? null, x.initiatives.map((i: any) => i.id), x.ideas.length]), [["o1", ["a"], 0]]);
});

test("horizonColumns ordena por order y deja afuera done y archivadas", () => {
  const c = horizonColumns([I({ id: "a", order: 2 }), I({ id: "b", order: 1 }), I({ id: "c", horizon: "later" }), I({ id: "d", horizon: "done" }), I({ id: "e", archived: true })]);
  assert.deepEqual([c.now.map((i: any) => i.id), c.next, c.later.map((i: any) => i.id)], [["b", "a"], [], ["c"]]);
});

test("trayFor, frontLabel, daysLeft, milestoneState y suggestClose", () => {
  const p = { id: "p1", fronts: ["desarrollo"] };
  const tasks = [T("a", "todo", { productId: "p1", initiativeId: null }), T("b", "todo", { productId: "p1" }), T("c", "todo", { productId: "p2", initiativeId: null })];
  const tray = [{ sessionId: "s1", productId: "p1" }, { sessionId: "s2", productId: "p2" }];
  const t = trayFor(p, tasks, tray);
  assert.deepEqual([t.tasks.map((x: any) => x.id), t.sessions.map((x: any) => x.sessionId)], [["a"], ["s1"]]);
  assert.deepEqual(frontLabel(p, "desarrollo"), { name: "desarrollo", known: true });
  assert.deepEqual(frontLabel(p, "ventas"), { name: "ventas", known: false });
  assert.equal(daysLeft("2026-12-11", "2026-12-03"), 8);
  assert.equal(milestoneState({ status: "planned", date: "2026-12-02" }, "2026-12-03"), "overdue");
  assert.equal(milestoneState({ status: "planned", date: "2026-12-03" }, "2026-12-03"), "planned");
  assert.equal(milestoneState({ status: "done", date: "2026-12-01" }, "2026-12-03"), "done");
  assert.equal(suggestClose(I({ horizon: "later" }), [T("a", "done")]), true);
  assert.equal(suggestClose(I({ horizon: "now" }), [T("a", "done"), T("b", "todo")]), false);
  assert.equal(suggestClose(I({ horizon: "next" }), [...Array.from({ length: 9 }, (_, k) => T("d" + k, "done")), T("x", "todo")]), true);
  assert.equal(suggestClose(I({ kind: "continuous", horizon: "later" }), []), false);
});

test("whoParts y whoFrom: «espera a» ida y vuelta desde el formulario", () => {
  assert.deepEqual(whoParts(null), { kind: "none", name: "" });
  assert.deepEqual(whoParts("person:cesar"), { kind: "cesar", name: "" });
  assert.deepEqual(whoParts("person:Ana"), { kind: "person", name: "Ana" });
  assert.deepEqual(whoParts("external:Tailscale"), { kind: "external", name: "Tailscale" });
  assert.deepEqual(whoParts("front:Centro"), { kind: "front", name: "Centro" });
  assert.equal(whoFrom("none", "x"), null);
  assert.equal(whoFrom("cesar", ""), "person:cesar");
  assert.equal(whoFrom("external", "  Meta  "), "external:Meta");
  assert.equal(whoFrom("person", "   "), null); // sin nombre no hay a quién esperar
});

test("initiativesForSession: las del producto del proyecto de la sesión, o del primero del workspace", () => {
  const products = [
    { id: "p1", workspace: "main", projects: ["vk-bridge"], archived: false },
    { id: "p2", workspace: "main", projects: ["wildfi-os"], archived: false },
    { id: "p3", workspace: "otro", projects: ["x"], archived: false },
  ];
  const inis = [
    { id: "a", productId: "p1", archived: false, horizon: "now" },
    { id: "b", productId: "p2", archived: false, horizon: "next" },
    { id: "c", productId: "p2", archived: true, horizon: "now" },
    { id: "d", productId: "p2", archived: false, horizon: "done" },
  ];
  assert.deepEqual(initiativesForSession(products, inis, "wildfi-os", "main").map((i) => i.id), ["b", "d"]);
  assert.deepEqual(initiativesForSession(products, inis, "sin-producto", "main").map((i) => i.id), ["a"]);
  assert.deepEqual(initiativesForSession(products, inis, "vk-bridge", "vacío"), []);
});

test("changedOnly: un formulario manda solo lo que la persona cambió", () => {
  const init = { title: "a", status: "todo", blockedBy: ["x"], waitingOn: null };
  assert.deepEqual(changedOnly(init, { title: "a", status: "todo", blockedBy: ["x"], waitingOn: null }), {});
  assert.deepEqual(changedOnly(init, { title: "b", status: "todo", blockedBy: ["x", "y"], waitingOn: "person:cesar" }), { title: "b", blockedBy: ["x", "y"], waitingOn: "person:cesar" });
});

test("createLoader: un pedido forzado durante otro en vuelo corre después y gana; lo viejo no pisa", async () => {
  const calls = [], done = [];
  let t = 0;
  const fetchJson = (key) => new Promise((resolve) => calls.push({ key, resolve }));
  const L = createLoader({ fetchJson, onDone: (force) => done.push(force), now: () => t });
  L.load("main");                      // pedido 1 en vuelo
  L.load("main", true);                // escritura: forzado mientras el 1 viaja
  assert.equal(calls.length, 1);       // no se dispara en paralelo
  calls[0].resolve({ v: "viejo" }); await new Promise((r) => setTimeout(r));
  assert.equal(calls.length, 2);       // el forzado corre ahora
  calls[1].resolve({ v: "nuevo" }); await new Promise((r) => setTimeout(r));
  assert.deepEqual(L.state.data, { v: "nuevo" });
  assert.equal(done.at(-1), true);
});

test("createLoader: caché de 30 s, otro workspace no muestra datos ajenos, un error conserva lo último", async () => {
  const calls = [];
  let t = 0;
  const L = createLoader({ fetchJson: (key) => new Promise((resolve, reject) => calls.push({ key, resolve, reject })), onDone: () => {}, now: () => t });
  L.load("main"); calls[0].resolve({ v: 1 }); await new Promise((r) => setTimeout(r));
  t = 10_000; L.load("main"); assert.equal(calls.length, 1);
  assert.deepEqual(L.current("main"), { v: 1 });
  assert.equal(L.current("otro"), null);      // otro workspace: se dibuja «buscando», no lo de main
  L.load("otro"); assert.equal(calls.length, 2);
  calls[1].reject(new Error("red")); await new Promise((r) => setTimeout(r));
  assert.equal(L.state.failed, true);
  t = 20_000; L.load("otro"); assert.equal(calls.length, 2); // un error también espera, sin reintentar sin fin
  t = 41_000; L.load("main"); assert.equal(calls.length, 3);
  calls[2].reject(new Error("red")); await new Promise((r) => setTimeout(r));
  assert.deepEqual(L.current("main"), { v: 1 }); // un fallo no borra lo último que se trajo
});

test("holdRedraw: el refresco no redibuja con un formulario abierto, foco en uno o un arrastre; lo forzado sí", () => {
  assert.equal(holdRedraw({ force: false, editing: false, dragging: false, focusInForm: false }), false);
  assert.equal(holdRedraw({ force: false, editing: true, dragging: false, focusInForm: false }), true);
  assert.equal(holdRedraw({ force: false, editing: false, dragging: true, focusInForm: false }), true);
  assert.equal(holdRedraw({ force: false, editing: false, dragging: false, focusInForm: true }), true);
  assert.equal(holdRedraw({ force: true, editing: true, dragging: true, focusInForm: true }), false);
});
