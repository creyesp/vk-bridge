import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { RoadmapStore } from "../../src/hub/roadmap-store.ts";
import { applyOp, NotFound } from "../../src/hub/roadmap-ops.ts";

const T0 = new Date("2026-12-03T12:00:00Z"), T1 = new Date("2026-12-03T13:00:00Z");
const ctx = { hasWorkspace: (id: string) => id === "main" || id === "plauz" };
const fresh = () => { const p = join(mkdtempSync(join(tmpdir(), "vko-")), "hub-roadmap.json"); return { p, s: RoadmapStore.load(p) }; };
const op = (s: RoadmapStore, req: any, now = T0, actor = "board:cesar") => applyOp(s, req, actor, now, ctx);
const product = (s: RoadmapStore, extra: object = {}) => op(s, { op: "product.create", workspace: "plauz", name: "Plauz", fronts: ["desarrollo", "lanzamiento"], ...extra }).product as any;

// ── Task 3: productos y frentes
test("crea un producto con frentes y deja quién y cuándo", () => {
  const { p, s } = fresh();
  const pr = product(s);
  assert.deepEqual(pr.fronts, ["desarrollo", "lanzamiento"]);
  assert.equal(pr.updatedBy, "board:cesar");
  assert.equal(pr.createdAt, T0.toISOString());
  assert.equal(RoadmapStore.load(p).product(pr.id)?.name, "Plauz");
});

test("workspace inexistente y op desconocida tiran, y no guardan", () => {
  const { p, s } = fresh();
  assert.throws(() => op(s, { op: "product.create", workspace: "nada", name: "X" }), /workspace no existe/);
  assert.throws(() => op(s, { op: "volar" }), /operación desconocida/);
  assert.equal(existsSync(p), false);
});

test("sacar un frente de la lista no se lo borra a lo que ya lo usa", () => {
  const { s } = fresh();
  const pr = product(s);
  s.data.initiatives.push({ id: "i1", productId: pr.id, front: "lanzamiento" } as any);
  const up = op(s, { op: "product.update", id: pr.id, fronts: ["desarrollo"] }, T1).product as any;
  assert.deepEqual(up.fronts, ["desarrollo"]);
  assert.equal(up.updatedAt, T1.toISOString());
  assert.equal(s.initiative("i1")?.front, "lanzamiento");
});

test("archivar y restaurar un producto; id inexistente es NotFound", () => {
  const { s } = fresh();
  const pr = product(s);
  assert.equal((op(s, { op: "product.archive", id: pr.id }).product as any).archived, true);
  assert.equal((op(s, { op: "product.archive", id: pr.id, archived: false }).product as any).archived, false);
  assert.throws(() => op(s, { op: "product.update", id: "zz", name: "x" }), NotFound);
});

// ── Task 4: objetivos e ideas
test("objetivo con fecha o siempre activo; una fecha inválida tira", () => {
  const { s } = fresh();
  const pr = product(s);
  const o1 = op(s, { op: "objective.create", productId: pr.id, name: "Cobrar antes del fin de la prueba", targetDate: "2027-02-23" }).objective as any;
  const o2 = op(s, { op: "objective.create", productId: pr.id, name: "Demanda orgánica" }).objective as any;
  assert.equal(o1.targetDate, "2027-02-23");
  assert.equal(o2.targetDate, null);
  assert.throws(() => op(s, { op: "objective.create", productId: pr.id, name: "x", targetDate: "23/02" }), /fecha/);
  assert.throws(() => op(s, { op: "objective.create", productId: "zz", name: "x" }), NotFound);
  assert.equal((op(s, { op: "objective.update", id: o1.id, targetDate: null }).objective as any).targetDate, null);
  assert.equal((op(s, { op: "objective.archive", id: o2.id }).objective as any).archived, true);
});

test("sumar ideas: texto obligatorio y cortado a 200", () => {
  const { s } = fresh();
  const o = op(s, { op: "objective.create", productId: product(s).id, name: "O" }).objective as any;
  assert.throws(() => op(s, { op: "objective.addIdea", id: o.id, text: " " }), /falta/);
  const idea = op(s, { op: "objective.addIdea", id: o.id, text: "x".repeat(300) }).idea as any;
  assert.equal(idea.text.length, 200);
  assert.equal(s.objective(o.id)?.ideas.length, 1);
});

// ── Task 5: iniciativas, métrica y sesiones
const ini = (s: RoadmapStore, productId: string, extra: object = {}, now = T0) => op(s, { op: "initiative.create", productId, name: "CLI y MCP", ...extra }, now).initiative as any;

test("crea una iniciativa con defaults y valida horizonte y objetivo", () => {
  const { s } = fresh();
  const pr = product(s), other = product(s, { name: "Otro" });
  const i = ini(s, pr.id);
  assert.equal(i.horizon, "later");
  assert.equal(i.kind, "project");
  assert.deepEqual(i.sessions, []);
  assert.equal(ini(s, pr.id).order, i.order + 1);
  assert.throws(() => ini(s, pr.id, { horizon: "soon" }), /horizonte/);
  const oOther = op(s, { op: "objective.create", productId: other.id, name: "O" }).objective as any;
  assert.throws(() => ini(s, pr.id, { objectiveId: oOther.id }), /objetivo/);
  assert.throws(() => ini(s, pr.id, { front: "ventas" }), /frente/);
});

test("métrica: guarda el último valor y un historial de 50", () => {
  const { s } = fresh();
  const i = ini(s, product(s).id, { kind: "continuous" });
  for (const v of ["1", "2", "3"]) op(s, { op: "initiative.setMetric", id: i.id, name: "Impresiones", value: v });
  assert.equal(s.initiative(i.id)?.metric?.value, "3");
  assert.deepEqual(s.initiative(i.id)?.metricHistory.map((m) => m.value), ["1", "2"]);
  for (let k = 0; k < 60; k++) op(s, { op: "initiative.setMetric", id: i.id, name: "Impresiones", value: String(k) });
  assert.equal(s.initiative(i.id)?.metricHistory.length, 50);
});

test("«espera a» conserva since si no cambia quién, y lo renueva si cambia", () => {
  const { s } = fresh();
  const i = ini(s, product(s).id);
  op(s, { op: "initiative.update", id: i.id, waitingOn: { who: "person:cesar" } }, T0);
  op(s, { op: "initiative.update", id: i.id, waitingOn: { who: "person:cesar" }, desc: "x" }, T1);
  assert.equal(s.initiative(i.id)?.waitingOn?.since, T0.toISOString());
  op(s, { op: "initiative.update", id: i.id, waitingOn: { who: "external:OpenAI" } }, T1);
  assert.equal(s.initiative(i.id)?.waitingOn?.since, T1.toISOString());
  op(s, { op: "initiative.update", id: i.id, waitingOn: null }, T1);
  assert.equal(s.initiative(i.id)?.waitingOn, null);
  assert.throws(() => op(s, { op: "initiative.update", id: i.id, waitingOn: { who: "cesar" } }), /espera a/);
});

test("mover y archivar; lo editado a mano queda bloqueado", () => {
  const { s } = fresh();
  const i = ini(s, product(s).id);
  op(s, { op: "initiative.move", id: i.id, horizon: "now" });
  assert.equal(s.initiative(i.id)?.horizon, "now");
  assert.ok(s.initiative(i.id)?.locked.includes("horizon"));
  assert.equal((op(s, { op: "initiative.archive", id: i.id }).initiative as any).archived, true);
});

test("pasar una idea a iniciativa la saca de la lista", () => {
  const { s } = fresh();
  const pr = product(s);
  const o = op(s, { op: "objective.create", productId: pr.id, name: "O", targetDate: "2027-02-23" }).objective as any;
  const idea = op(s, { op: "objective.addIdea", id: o.id, text: "Aviso por correo" }).idea as any;
  const i = op(s, { op: "objective.promoteIdea", id: o.id, ideaId: idea.id }).initiative as any;
  assert.equal(i.name, "Aviso por correo");
  assert.equal(i.horizon, "later");
  assert.equal(i.objectiveId, o.id);
  assert.equal(s.objective(o.id)?.ideas.length, 0);
  assert.throws(() => op(s, { op: "objective.promoteIdea", id: o.id, ideaId: "nada" }), NotFound);
});

test("una sesión va en una sola iniciativa (foco 2)", () => {
  const { s } = fresh();
  const pr = product(s), a = ini(s, pr.id), b = ini(s, pr.id);
  const ses = [{ machine: "mac", sessionId: "abc" }];
  op(s, { op: "session.link", initiativeId: a.id, sessions: ses });
  op(s, { op: "session.link", initiativeId: b.id, sessions: ses });
  assert.deepEqual(s.initiative(a.id)?.sessions, []);
  assert.deepEqual(s.initiative(b.id)?.sessions, ses);
  op(s, { op: "session.unlink", initiativeId: b.id, sessions: ses });
  assert.deepEqual(s.initiative(b.id)?.sessions, []);
  assert.throws(() => op(s, { op: "session.link", initiativeId: b.id, sessions: [{ machine: "mac" }] }), /sesión/);
});

test("bloqueada por: solo ids del mismo producto", () => {
  const { s } = fresh();
  const pr = product(s), a = ini(s, pr.id), b = ini(s, pr.id), other = ini(s, product(s).id);
  assert.deepEqual((op(s, { op: "initiative.update", id: a.id, blockedBy: [b.id] }).initiative as any).blockedBy, [b.id]);
  assert.throws(() => op(s, { op: "initiative.update", id: a.id, blockedBy: [other.id] }), /bloqueada/);
});

// ── Task 6: tareas, locked y upsert
const task = (s: RoadmapStore, productId: string, extra: object = {}, now = T0) => op(s, { op: "task.create", productId, title: "Descripciones del MCP", ...extra }, now).task as any;

test("crea una tarea manual con defaults", () => {
  const { s } = fresh();
  const t = task(s, product(s).id);
  assert.equal(t.status, "todo");
  assert.deepEqual(t.source, { kind: "manual" });
  assert.deepEqual(t.locked, []);
  assert.equal(t.closedAt, null);
  assert.throws(() => task(s, t.productId, { status: "Done" }), /estado/);
  assert.throws(() => task(s, t.productId, { type: "Mejora" }), /tipo/);
  assert.equal(task(s, t.productId, { note: "x".repeat(300) }).note.length, 200);
});

test("ref repetido en el mismo producto tira, en otro producto no (foco 3)", () => {
  const { s } = fresh();
  const a = product(s), b = product(s, { name: "Otro" });
  task(s, a.id, { source: { kind: "github", ref: "github:creyesp/pulso#205" } });
  assert.throws(() => task(s, a.id, { source: { kind: "github", ref: "github:creyesp/pulso#205" } }), /referencia/);
  assert.ok(task(s, b.id, { source: { kind: "github", ref: "github:creyesp/pulso#205" } }));
});

test("editar a mano bloquea el campo; unlock lo libera", () => {
  const { s } = fresh();
  const t = task(s, product(s).id);
  op(s, { op: "task.update", id: t.id, status: "dark", note: "falta prender la bandera" });
  assert.deepEqual(s.task(t.id)?.locked.sort(), ["note", "status"]);
  op(s, { op: "task.update", id: t.id, unlock: ["note"] });
  assert.deepEqual(s.task(t.id)?.locked, ["status"]);
});

test("closedAt: done y cancelled cierran, volver a abrir lo borra, dark no cierra", () => {
  const { s } = fresh();
  const t = task(s, product(s).id);
  op(s, { op: "task.update", id: t.id, status: "dark" }, T1);
  assert.equal(s.task(t.id)?.closedAt, null);
  op(s, { op: "task.update", id: t.id, status: "done" }, T1);
  assert.equal(s.task(t.id)?.closedAt, T1.toISOString());
  op(s, { op: "task.update", id: t.id, status: "doing" }, T1);
  assert.equal(s.task(t.id)?.closedAt, null);
  assert.equal(task(s, t.productId, { status: "done", closedAt: "2026-11-20T10:00:00Z" }).closedAt, "2026-11-20T10:00:00.000Z");
});

test("la iniciativa de una tarea tiene que ser del producto", () => {
  const { s } = fresh();
  const pr = product(s), i = ini(s, product(s, { name: "Otro" }).id);
  assert.throws(() => task(s, pr.id, { initiativeId: i.id }), /iniciativa/);
});

test("upsert no pisa lo bloqueado y cancelled lo desbloquea (foco 1)", () => {
  const { s } = fresh();
  const pr = product(s), a = ini(s, pr.id), b = ini(s, pr.id);
  const ref = "github:creyesp/pulso#205";
  const r1 = op(s, { op: "task.upsert", productId: pr.id, tasks: [{ title: "PR 205", status: "review", source: { kind: "github", ref } }] });
  assert.equal(r1.created, 1);
  const id = (r1.tasks as any)[0].id;
  op(s, { op: "task.update", id, status: "dark", initiativeId: a.id });
  const r2 = op(s, { op: "task.upsert", productId: pr.id, tasks: [{ title: "PR 205: PowerPoint", status: "done", initiativeId: b.id, source: { kind: "github", ref } }] });
  assert.equal(r2.updated, 1);
  const t = s.task(id)!;
  assert.equal(t.title, "PR 205: PowerPoint");
  assert.equal(t.status, "dark");
  assert.equal(t.initiativeId, a.id);
  op(s, { op: "task.upsert", productId: pr.id, tasks: [{ status: "cancelled", source: { kind: "github", ref } }] });
  assert.equal(s.task(id)?.status, "cancelled");
  assert.ok(!s.task(id)?.locked.includes("status"));
  assert.equal(s.data.tasks.length, 1);
});

test("upsert exige ref y tiene un tope de 500", () => {
  const { s } = fresh();
  const pr = product(s);
  assert.throws(() => op(s, { op: "task.upsert", productId: pr.id, tasks: [{ title: "x" }] }), /referencia/);
  const many = Array.from({ length: 501 }, (_, k) => ({ title: "x", source: { kind: "manual", ref: `manual:t${k}` } }));
  assert.throws(() => op(s, { op: "task.upsert", productId: pr.id, tasks: many }), /500/);
});

test("archivar una tarea", () => {
  const { s } = fresh();
  const t = task(s, product(s).id);
  assert.equal((op(s, { op: "task.archive", id: t.id }).task as any).archived, true);
});

// ── Task 7: hitos e initiative.upsert
test("hitos: fecha obligatoria y válida", () => {
  const { s } = fresh();
  const pr = product(s);
  const m = op(s, { op: "milestone.create", productId: pr.id, name: "Fin de la prueba: cobro listo", date: "2027-02-23" }).milestone as any;
  assert.equal(m.status, "planned");
  assert.throws(() => op(s, { op: "milestone.create", productId: pr.id, name: "x", date: "mañana" }), /fecha/);
  assert.equal((op(s, { op: "milestone.update", id: m.id, status: "done" }).milestone as any).status, "done");
  assert.throws(() => op(s, { op: "milestone.update", id: m.id, status: "hecho" }), /estado/);
  assert.equal((op(s, { op: "milestone.archive", id: m.id }).milestone as any).archived, true);
});

test("initiative.upsert por ref no duplica y no pisa lo editado a mano", () => {
  const { s } = fresh();
  const pr = product(s);
  const one = { ref: "manual:desarrollo/cli-mcp", name: "CLI y MCP", horizon: "next", front: "desarrollo" };
  assert.equal(op(s, { op: "initiative.upsert", productId: pr.id, initiatives: [one] }).created, 1);
  const id = s.data.initiatives[0].id;
  op(s, { op: "initiative.move", id, horizon: "now" });
  const r = op(s, { op: "initiative.upsert", productId: pr.id, initiatives: [{ ...one, horizon: "later", desc: "nueva" }] });
  assert.equal(r.created, 0);
  assert.equal(s.data.initiatives.length, 1);
  assert.equal(s.initiative(id)?.horizon, "now");
  assert.equal(s.initiative(id)?.desc, "nueva");
  assert.throws(() => op(s, { op: "initiative.upsert", productId: pr.id, initiatives: [{ name: "sin ref" }] }), /referencia/);
});

// ── Revisión final
test("foco 5: lo que conserva un frente quitado se sigue guardando, y un upsert con ese frente no rompe el lote", () => {
  const { s } = fresh();
  const pr = product(s);
  const t = op(s, { op: "task.create", productId: pr.id, title: "x", front: "lanzamiento", source: { kind: "github", ref: "PR#1" } }).task as any;
  const i = op(s, { op: "initiative.create", productId: pr.id, name: "I", front: "lanzamiento" }).initiative as any;
  op(s, { op: "product.update", id: pr.id, fronts: ["desarrollo"] });
  assert.equal((op(s, { op: "task.update", id: t.id, title: "y", front: "lanzamiento" }).task as any).front, "lanzamiento");
  assert.equal((op(s, { op: "initiative.update", id: i.id, name: "J", front: "lanzamiento" }).initiative as any).front, "lanzamiento");
  // el título quedó bloqueado por la edición a mano; lo que importa es que el lote no falla por el frente
  assert.doesNotThrow(() => op(s, { op: "task.upsert", productId: pr.id, tasks: [{ source: { kind: "github", ref: "PR#1" }, title: "z", front: "lanzamiento", note: "n" }] }));
  assert.equal(s.task(t.id)!.note, "n");
  // un frente nuevo que no está en la lista sigue rechazado
  assert.throws(() => op(s, { op: "task.update", id: t.id, front: "otro" }), /frente/);
});

test("upsert: un campo bloqueado no se valida (un frente quitado bloqueado no rompe el lote)", () => {
  const { s } = fresh();
  const pr = product(s);
  const t = op(s, { op: "task.create", productId: pr.id, title: "x", front: "desarrollo", source: { kind: "github", ref: "PR#2" } }).task as any;
  op(s, { op: "task.update", id: t.id, front: "lanzamiento" }); // bloquea front
  op(s, { op: "product.update", id: pr.id, fronts: ["desarrollo"] });
  op(s, { op: "task.upsert", productId: pr.id, tasks: [{ source: { kind: "github", ref: "PR#2" }, title: "w", front: "inexistente" }] });
  assert.equal(s.task(t.id)!.front, "lanzamiento");
  assert.equal(s.task(t.id)!.title, "w");
});
