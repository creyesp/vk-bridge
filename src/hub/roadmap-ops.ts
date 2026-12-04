// Única puerta de escritura del roadmap: el tablero (/api/roadmap) y las
// máquinas (/agent/roadmap) llaman a applyOp con { op, ...args }.
import type { RoadmapStore } from "./roadmap-store.ts";
import { cleanName, cleanText, isDay, newId, oneOf, parseWho, HORIZONS, KINDS, INITIATIVE_LOCKABLE, LOCKABLE, TASK_STATUSES, TASK_TYPES, MILESTONE_STATUSES, type Initiative, type Milestone, type Task, type TaskSource, type Objective, type Product, type SessionRef, type WaitingOn } from "./roadmap-model.ts";

export type OpRequest = { op: string; [k: string]: unknown };
export type OpResult = { ok: true; [k: string]: unknown };
export type OpContext = { hasWorkspace(id: string): boolean };
export class NotFound extends Error {}

type Env = { s: RoadmapStore; actor: string; now: string; ctx: OpContext };
type Handler = (a: OpRequest, e: Env) => Record<string, unknown>;

const stamp = (e: Env) => ({ createdAt: e.now, updatedAt: e.now, updatedBy: e.actor });
const touch = (x: { updatedAt: string; updatedBy: string }, e: Env) => { x.updatedAt = e.now; x.updatedBy = e.actor; };
const has = (a: OpRequest, k: string) => Object.prototype.hasOwnProperty.call(a, k);
const strList = (v: unknown, max = 60): string[] => {
  if (!Array.isArray(v)) throw new Error("se esperaba una lista");
  return [...new Set(v.map((x) => String(x).trim().slice(0, max)).filter(Boolean))];
};
function need<T>(x: T | undefined, what: string): T {
  if (!x) throw new NotFound(`no existe ${what}`);
  return x;
}

// ── Productos y frentes
const productOps: Record<string, Handler> = {
  "product.create": (a, e) => {
    const workspace = String(a.workspace ?? "");
    if (!e.ctx.hasWorkspace(workspace)) throw new Error("ese workspace no existe");
    const p: Product = {
      id: newId(), name: cleanName(a.name), workspace, projects: has(a, "projects") ? strList(a.projects) : [],
      fronts: has(a, "fronts") ? strList(a.fronts, 30) : [], color: cleanText(a.color, 20), archived: false, sources: [], ...stamp(e),
    };
    e.s.data.products.push(p);
    return { product: p };
  },
  "product.update": (a, e) => {
    const p = need(e.s.product(String(a.id)), "ese producto");
    if (has(a, "name")) p.name = cleanName(a.name);
    if (has(a, "projects")) p.projects = strList(a.projects);
    // Un frente que sale de la lista no se borra de lo que ya lo usa.
    if (has(a, "fronts")) p.fronts = strList(a.fronts, 30);
    if (has(a, "color")) p.color = cleanText(a.color, 20);
    touch(p, e);
    return { product: p };
  },
  "product.archive": (a, e) => {
    const p = need(e.s.product(String(a.id)), "ese producto");
    p.archived = a.archived !== false;
    touch(p, e);
    return { product: p };
  },
};

const day = (v: unknown): string | null => {
  if (v == null || v === "") return null;
  if (!isDay(v)) throw new Error("fecha inválida (YYYY-MM-DD)");
  return v;
};
const liveProduct = (e: Env, id: unknown) => need(e.s.product(String(id)), "ese producto");

// ── Objetivos e ideas
const objectiveOps: Record<string, Handler> = {
  "objective.create": (a, e) => {
    const p = liveProduct(e, a.productId);
    const o: Objective = { id: newId(), productId: p.id, name: cleanName(a.name), desc: cleanText(a.desc, 2000) ?? "", targetDate: day(a.targetDate), archived: false, ideas: [], ...stamp(e) };
    e.s.data.objectives.push(o);
    return { objective: o };
  },
  "objective.update": (a, e) => {
    const o = need(e.s.objective(String(a.id)), "ese objetivo");
    if (has(a, "name")) o.name = cleanName(a.name);
    if (has(a, "desc")) o.desc = cleanText(a.desc, 2000) ?? "";
    if (has(a, "targetDate")) o.targetDate = day(a.targetDate);
    touch(o, e);
    return { objective: o };
  },
  "objective.archive": (a, e) => {
    const o = need(e.s.objective(String(a.id)), "ese objetivo");
    o.archived = a.archived !== false;
    touch(o, e);
    return { objective: o };
  },
  "objective.addIdea": (a, e) => {
    const o = need(e.s.objective(String(a.id)), "ese objetivo");
    const idea = { id: newId(), text: cleanName(a.text, 200), createdAt: e.now };
    o.ideas.push(idea);
    touch(o, e);
    return { idea };
  },
};

// ── Reglas compartidas por iniciativas, tareas e hitos
// Un frente nuevo tiene que estar en la lista; el que ya tenía (aunque se haya quitado de la lista) se conserva.
const front = (p: Product, v: unknown, current: string | null = null): string | null => {
  if (v == null || v === "") return null;
  const f = String(v).trim();
  if (f !== current && !p.fronts.includes(f)) throw new Error("ese frente no está en el producto");
  return f;
};
const objectiveOf = (e: Env, p: Product, v: unknown): string | null => {
  if (v == null || v === "") return null;
  const o = e.s.objective(String(v));
  if (!o || o.productId !== p.id) throw new Error("ese objetivo no es del producto");
  return o.id;
};
// «espera a»: llega { who } o null; since se conserva si no cambia quién.
const waiting = (prev: WaitingOn | null, v: unknown, e: Env): WaitingOn | null => {
  if (v == null) return null;
  const who = parseWho((v as { who?: unknown }).who);
  return prev && prev.who === who ? prev : { who, since: e.now };
};
const blocked = (e: Env, productId: string, v: unknown, self?: string): string[] => {
  if (v == null) return [];
  if (!Array.isArray(v)) throw new Error("«bloqueada por» tiene que ser una lista");
  const ids = [...new Set(v.map(String))];
  for (const id of ids) {
    const x = e.s.task(id) ?? e.s.initiative(id);
    if (!x || x.productId !== productId || id === self) throw new Error(`«bloqueada por»: ${id} no es de este producto`);
  }
  return ids;
};
// Lo que cambia por una edición a mano queda bloqueado para las sincronizaciones.
function lock(x: { locked: string[] }, fields: string[]) {
  for (const f of fields) if (!x.locked.includes(f)) x.locked.push(f);
}
const nextOrder = (e: Env, productId: string, horizon: string) =>
  e.s.data.initiatives.filter((i) => i.productId === productId && i.horizon === horizon).reduce((m, i) => Math.max(m, i.order), -1) + 1;

// ── Iniciativas, métrica y sesiones
function createInitiative(a: OpRequest, e: Env): Initiative {
  const p = liveProduct(e, a.productId);
  const horizon = has(a, "horizon") ? oneOf(HORIZONS, a.horizon, "horizonte") : "later";
  const i: Initiative = {
    id: newId(), productId: p.id, objectiveId: objectiveOf(e, p, a.objectiveId), front: front(p, a.front), name: cleanName(a.name),
    desc: cleanText(a.desc, 2000) ?? "", horizon, kind: has(a, "kind") ? oneOf(KINDS, a.kind, "tipo de iniciativa") : "project",
    order: nextOrder(e, p.id, horizon), metric: null, metricHistory: [], waitingOn: waiting(null, a.waitingOn, e),
    blockedBy: blocked(e, p.id, a.blockedBy), targetDate: day(a.targetDate), sessions: [], ref: cleanText(a.ref, 200), locked: [], archived: false, ...stamp(e),
  };
  if (i.ref && e.s.data.initiatives.some((x) => x.productId === p.id && x.ref === i.ref)) throw new Error("ya hay una iniciativa con esa referencia");
  e.s.data.initiatives.push(i);
  return i;
}
// Aplica los campos presentes en a; devuelve los que cambiaron.
function patchInitiative(i: Initiative, a: OpRequest, e: Env, skip: string[] = []): string[] {
  const p = liveProduct(e, i.productId), changed: string[] = [];
  const set = (k: string, v: unknown) => { if (skip.includes(k)) return; if (JSON.stringify((i as any)[k]) !== JSON.stringify(v)) { (i as any)[k] = v; changed.push(k); } };
  // Lo que se salta (bloqueado) ni se valida: un valor viejo de una fuente no rompe el lote.
  const has = (o: OpRequest, k: string) => !skip.includes(k) && Object.prototype.hasOwnProperty.call(o, k);
  if (has(a, "name")) set("name", cleanName(a.name));
  if (has(a, "desc")) set("desc", cleanText(a.desc, 2000) ?? "");
  if (has(a, "objectiveId")) set("objectiveId", objectiveOf(e, p, a.objectiveId));
  if (has(a, "front")) set("front", front(p, a.front, i.front));
  if (has(a, "horizon")) set("horizon", oneOf(HORIZONS, a.horizon, "horizonte"));
  if (has(a, "kind")) set("kind", oneOf(KINDS, a.kind, "tipo de iniciativa"));
  if (has(a, "waitingOn")) set("waitingOn", waiting(i.waitingOn, a.waitingOn, e));
  if (has(a, "blockedBy")) set("blockedBy", blocked(e, p.id, a.blockedBy, i.id));
  if (has(a, "targetDate")) set("targetDate", day(a.targetDate));
  return changed;
}
const sessionList = (v: unknown): SessionRef[] => {
  if (!Array.isArray(v) || !v.length) throw new Error("faltan las sesiones");
  return v.map((x: any) => {
    const machine = String(x?.machine ?? ""), sessionId = String(x?.sessionId ?? "");
    if (!/^[\w.-]{1,60}$/.test(machine) || !/^[\w.-]{1,80}$/.test(sessionId)) throw new Error("sesión inválida");
    return { machine, sessionId };
  });
};
const sameSession = (a: SessionRef, b: SessionRef) => a.machine === b.machine && a.sessionId === b.sessionId;

const initiativeOps: Record<string, Handler> = {
  "initiative.create": (a, e) => ({ initiative: createInitiative(a, e) }),
  "initiative.update": (a, e) => {
    const i = need(e.s.initiative(String(a.id)), "esa iniciativa");
    const changed = patchInitiative(i, a, e);
    lock(i, changed.filter((k) => (INITIATIVE_LOCKABLE as readonly string[]).includes(k)));
    touch(i, e);
    return { initiative: i };
  },
  "initiative.move": (a, e) => {
    const i = need(e.s.initiative(String(a.id)), "esa iniciativa");
    const horizon = oneOf(HORIZONS, a.horizon, "horizonte");
    if (horizon !== i.horizon) { i.horizon = horizon; lock(i, ["horizon"]); }
    i.order = typeof a.order === "number" && Number.isFinite(a.order) ? a.order : nextOrder(e, i.productId, horizon);
    touch(i, e);
    return { initiative: i };
  },
  "initiative.archive": (a, e) => {
    const i = need(e.s.initiative(String(a.id)), "esa iniciativa");
    i.archived = a.archived !== false;
    touch(i, e);
    return { initiative: i };
  },
  "initiative.setMetric": (a, e) => {
    const i = need(e.s.initiative(String(a.id)), "esa iniciativa");
    const value = cleanName(a.value, 60);
    if (i.metric) i.metricHistory = [...i.metricHistory, i.metric].slice(-50);
    i.metric = { name: cleanName(a.name), value, at: e.now, ...(cleanText(a.note, 200) ? { note: cleanText(a.note, 200)! } : {}) };
    touch(i, e);
    return { initiative: i };
  },
  "session.link": (a, e) => {
    const i = need(e.s.initiative(String(a.initiativeId)), "esa iniciativa");
    const list = sessionList(a.sessions);
    // Una sesión va en una sola iniciativa: se saca de cualquier otra.
    for (const x of e.s.data.initiatives) {
      const kept = x.sessions.filter((r) => !list.some((l) => sameSession(l, r)));
      if (kept.length !== x.sessions.length && x !== i) { x.sessions = kept; touch(x, e); }
    }
    for (const l of list) if (!i.sessions.some((r) => sameSession(l, r))) i.sessions.push(l);
    touch(i, e);
    return { initiative: i };
  },
  "session.unlink": (a, e) => {
    const i = need(e.s.initiative(String(a.initiativeId)), "esa iniciativa");
    const list = sessionList(a.sessions);
    i.sessions = i.sessions.filter((r) => !list.some((l) => sameSession(l, r)));
    touch(i, e);
    return { initiative: i };
  },
};
objectiveOps["objective.promoteIdea"] = (a, e) => {
  const o = need(e.s.objective(String(a.id)), "ese objetivo");
  const k = o.ideas.findIndex((x) => x.id === String(a.ideaId));
  if (k < 0) throw new NotFound("no existe esa idea");
  const [idea] = o.ideas.splice(k, 1);
  touch(o, e);
  return { initiative: createInitiative({ op: "", productId: o.productId, name: idea.text.slice(0, 60), objectiveId: o.id }, e) };
};

// ── Tareas
const CLOSED = ["done", "cancelled"];
const iso = (v: unknown, what: string): string => {
  const d = new Date(String(v));
  if (v == null || Number.isNaN(d.getTime())) throw new Error(`${what}: fecha inválida`);
  return d.toISOString();
};
const initiativeOf = (e: Env, p: Product, v: unknown): string | null => {
  if (v == null || v === "") return null;
  const i = e.s.initiative(String(v));
  if (!i || i.productId !== p.id) throw new Error("esa iniciativa no es del producto");
  return i.id;
};
const taskSource = (v: unknown): TaskSource => {
  if (v == null) return { kind: "manual" };
  const x = v as Record<string, unknown>;
  const kind = oneOf(["manual", "github", "notion"] as const, x.kind ?? "manual", "origen");
  const ref = cleanText(x.ref, 200), url = cleanText(x.url, 500);
  return { kind, ...(ref ? { ref } : {}), ...(url ? { url } : {}) };
};
const refTaken = (e: Env, productId: string, ref: string | undefined, self?: string) =>
  !!ref && e.s.data.tasks.some((t) => t.productId === productId && t.source.ref === ref && t.id !== self);

// Aplica los campos presentes en a (salvo los de skip); devuelve los que cambiaron.
function patchTask(t: Task, a: Record<string, unknown>, e: Env, skip: readonly string[] = []): string[] {
  const p = liveProduct(e, t.productId), changed: string[] = [];
  const set = (k: string, v: unknown) => { if (skip.includes(k)) return; if (JSON.stringify((t as any)[k]) !== JSON.stringify(v)) { (t as any)[k] = v; changed.push(k); } };
  // Lo que se salta (bloqueado) ni se valida: un valor viejo de una fuente no rompe el lote.
  const h = (k: string) => !skip.includes(k) && Object.prototype.hasOwnProperty.call(a, k);
  if (h("title")) set("title", cleanName(a.title, 200));
  if (h("initiativeId")) set("initiativeId", initiativeOf(e, p, a.initiativeId));
  if (h("front")) set("front", front(p, a.front, t.front));
  if (h("type")) set("type", a.type == null ? null : oneOf(TASK_TYPES, a.type, "tipo"));
  if (h("note")) set("note", cleanText(a.note, 200));
  if (h("waitingOn")) set("waitingOn", waiting(t.waitingOn, a.waitingOn, e));
  if (h("blockedBy")) set("blockedBy", blocked(e, p.id, a.blockedBy, t.id));
  if (h("targetDate")) set("targetDate", day(a.targetDate));
  if (h("createdAt")) set("createdAt", iso(a.createdAt, "creada"));
  if (h("status") && !skip.includes("status")) {
    const st = oneOf(TASK_STATUSES, a.status, "estado");
    if (st !== t.status) {
      t.status = st; changed.push("status");
      if (!CLOSED.includes(st)) t.closedAt = null;
      else if (!t.closedAt || !h("closedAt")) t.closedAt = h("closedAt") && a.closedAt ? iso(a.closedAt, "cerrada") : e.now;
    }
  }
  if (h("closedAt") && a.closedAt && CLOSED.includes(t.status) && !skip.includes("status")) set("closedAt", iso(a.closedAt, "cerrada"));
  return changed;
}
function createTask(p: Product, a: Record<string, unknown>, e: Env): Task {
  const source = taskSource(a.source);
  if (refTaken(e, p.id, source.ref)) throw new Error("ya hay una tarea con esa referencia");
  const t: Task = {
    id: newId(), productId: p.id, initiativeId: null, front: null, title: cleanName(a.title, 200), status: "todo", type: null, note: null,
    waitingOn: null, blockedBy: [], targetDate: null, closedAt: null, source, locked: [], archived: false, ...stamp(e),
  };
  e.s.data.tasks.push(t);
  patchTask(t, a, e);
  if (t.closedAt === null && CLOSED.includes(t.status)) t.closedAt = e.now;
  return t;
}

const taskOps: Record<string, Handler> = {
  "task.create": (a, e) => ({ task: createTask(liveProduct(e, a.productId), a, e) }),
  "task.update": (a, e) => {
    const t = need(e.s.task(String(a.id)), "esa tarea");
    const changed = patchTask(t, a, e);
    lock(t, changed.filter((k) => (LOCKABLE as readonly string[]).includes(k)));
    if (has(a, "unlock")) t.locked = t.locked.filter((k) => !strList(a.unlock).includes(k));
    touch(t, e);
    return { task: t };
  },
  "task.archive": (a, e) => {
    const t = need(e.s.task(String(a.id)), "esa tarea");
    t.archived = a.archived !== false;
    touch(t, e);
    return { task: t };
  },
  // Lote por source.ref: crea lo nuevo y actualiza lo existente sin tocar lo bloqueado.
  "task.upsert": (a, e) => {
    const p = liveProduct(e, a.productId);
    if (!Array.isArray(a.tasks)) throw new Error("faltan las tareas");
    if (a.tasks.length > 500) throw new Error("hasta 500 tareas por llamada");
    let created = 0, updated = 0;
    const out: Task[] = [];
    for (const raw of a.tasks as Record<string, unknown>[]) {
      const ref = taskSource(raw?.source).ref;
      if (!ref) throw new Error("cada tarea necesita su referencia (source.ref)");
      const t = e.s.data.tasks.find((x) => x.productId === p.id && x.source.ref === ref);
      if (!t) { out.push(createTask(p, raw, e)); created++; continue; }
      // Una fuente que cancela gana sobre un estado puesto a mano.
      if (raw.status === "cancelled" && t.locked.includes("status")) t.locked = t.locked.filter((k) => k !== "status");
      const { source: _s, ...rest } = raw;
      if (patchTask(t, rest, e, t.locked).length) { touch(t, e); updated++; }
      out.push(t);
    }
    return { created, updated, tasks: out };
  },
};

// ── Hitos
function patchMilestone(m: Milestone, a: OpRequest, e: Env) {
  const p = liveProduct(e, m.productId);
  if (has(a, "name")) m.name = cleanName(a.name);
  if (has(a, "date")) { const d = day(a.date); if (!d) throw new Error("fecha inválida (YYYY-MM-DD)"); m.date = d; }
  if (has(a, "initiativeId")) m.initiativeId = initiativeOf(e, p, a.initiativeId);
  if (has(a, "status")) m.status = oneOf(MILESTONE_STATUSES, a.status, "estado del hito");
  if (has(a, "waitingOn")) m.waitingOn = waiting(m.waitingOn, a.waitingOn, e);
  if (has(a, "note")) m.note = cleanText(a.note, 200);
}
const milestoneOps: Record<string, Handler> = {
  "milestone.create": (a, e) => {
    const p = liveProduct(e, a.productId);
    const m: Milestone = { id: newId(), productId: p.id, initiativeId: null, name: "", date: "", status: "planned", waitingOn: null, note: null, archived: false, ...stamp(e) };
    patchMilestone(m, { status: "planned", ...a, name: a.name, date: a.date }, e);
    if (!m.date) throw new Error("fecha inválida (YYYY-MM-DD)");
    e.s.data.milestones.push(m);
    return { milestone: m };
  },
  "milestone.update": (a, e) => {
    const m = need(e.s.milestone(String(a.id)), "ese hito");
    patchMilestone(m, a, e);
    touch(m, e);
    return { milestone: m };
  },
  "milestone.archive": (a, e) => {
    const m = need(e.s.milestone(String(a.id)), "ese hito");
    m.archived = a.archived !== false;
    touch(m, e);
    return { milestone: m };
  },
};
// Lote de iniciativas por ref (importación): no pisa lo editado a mano.
initiativeOps["initiative.upsert"] = (a, e) => {
  const p = liveProduct(e, a.productId);
  if (!Array.isArray(a.initiatives)) throw new Error("faltan las iniciativas");
  if (a.initiatives.length > 200) throw new Error("hasta 200 iniciativas por llamada");
  let created = 0, updated = 0;
  const out: Initiative[] = [];
  for (const raw of a.initiatives as OpRequest[]) {
    const ref = cleanText(raw?.ref, 200);
    if (!ref) throw new Error("cada iniciativa necesita su referencia (ref)");
    const i = e.s.data.initiatives.find((x) => x.productId === p.id && x.ref === ref);
    if (!i) { out.push(createInitiative({ ...raw, productId: p.id, ref }, e)); created++; continue; }
    if (patchInitiative(i, raw, e, i.locked).length) { touch(i, e); updated++; }
    out.push(i);
  }
  return { created, updated, initiatives: out };
};

const HANDLERS: Record<string, Handler> = { ...productOps, ...objectiveOps, ...initiativeOps, ...taskOps, ...milestoneOps };

export function applyOp(store: RoadmapStore, req: OpRequest, actor: string, now: Date, ctx: OpContext = { hasWorkspace: () => true }): OpResult {
  const h = HANDLERS[String(req?.op)];
  if (!h) throw new Error("operación desconocida");
  // Se trabaja sobre una copia: si la operación tira a mitad de camino, no queda nada a medias.
  const backup = structuredClone(store.data);
  try {
    const out = h(req, { s: store, actor, now: now.toISOString(), ctx });
    store.save();
    return { ok: true, ...out };
  } catch (err) {
    for (const k of Object.keys(backup) as (keyof typeof backup)[]) (store.data as any)[k] = backup[k];
    throw err;
  }
}
