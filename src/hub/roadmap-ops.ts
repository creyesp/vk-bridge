// Única puerta de escritura del roadmap: el tablero (/api/roadmap) y las
// máquinas (/agent/roadmap) llaman a applyOp con { op, ...args }.
import type { RoadmapStore } from "./roadmap-store.ts";
import { cleanName, cleanText, isDay, newId, type Objective, type Product } from "./roadmap-model.ts";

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

const HANDLERS: Record<string, Handler> = { ...productOps, ...objectiveOps };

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
