// Modelo del roadmap: productos, objetivos con ideas, iniciativas, tareas e hitos.
// Lo que valida un valor suelto vive acá; las reglas entre entidades, en roadmap-ops.ts.
import { randomUUID } from "node:crypto";

export const HORIZONS = ["now", "next", "later", "done"] as const;
export const KINDS = ["project", "continuous"] as const;
export const TASK_STATUSES = ["todo", "doing", "review", "hold", "dark", "done", "cancelled"] as const;
export const TASK_TYPES = ["feature", "improvement", "fix", "refactor", "chore", "docs"] as const;
export const MILESTONE_STATUSES = ["planned", "done", "missed"] as const;
// Lo que una persona edita a mano y una sincronización no pisa.
export const LOCKABLE = ["title", "status", "type", "initiativeId", "front", "waitingOn", "blockedBy", "targetDate", "note"] as const;
export const INITIATIVE_LOCKABLE = ["name", "desc", "horizon", "objectiveId", "front", "kind", "waitingOn", "blockedBy", "targetDate"] as const;

export type Horizon = (typeof HORIZONS)[number];
export type Kind = (typeof KINDS)[number];
export type TaskStatus = (typeof TASK_STATUSES)[number];
export type TaskType = (typeof TASK_TYPES)[number];
export type MilestoneStatus = (typeof MILESTONE_STATUSES)[number];

export type WaitingOn = { who: string; since: string };
export type SessionRef = { machine: string; sessionId: string };
export type Metric = { name: string; value: string; at: string; note?: string };
export type Source = { kind: "github"; repo: string; machine: string; frontRules?: { match: "branch" | "title" | "label"; pattern: string; front: string }[] }
  | { kind: "notion"; product: string };
type Stamp = { createdAt: string; updatedAt: string; updatedBy: string };

export type Product = Stamp & { id: string; name: string; workspace: string; projects: string[]; fronts: string[]; color: string | null; archived: boolean; sources: Source[] };
export type Idea = { id: string; text: string; createdAt: string };
export type Objective = Stamp & { id: string; productId: string; name: string; desc: string; targetDate: string | null; archived: boolean; ideas: Idea[] };
export type Initiative = Stamp & {
  id: string; productId: string; objectiveId: string | null; front: string | null; name: string; desc: string; horizon: Horizon; kind: Kind;
  order: number; metric: Metric | null; metricHistory: Metric[]; waitingOn: WaitingOn | null; blockedBy: string[]; targetDate: string | null;
  sessions: SessionRef[]; ref: string | null; locked: string[]; archived: boolean;
};
export type TaskSource = { kind: "manual" | "github" | "notion"; ref?: string; url?: string };
export type Task = Stamp & {
  id: string; productId: string; initiativeId: string | null; front: string | null; title: string; status: TaskStatus; type: TaskType | null;
  note: string | null; waitingOn: WaitingOn | null; blockedBy: string[]; targetDate: string | null; closedAt: string | null;
  source: TaskSource; locked: string[]; archived: boolean;
};
export type Milestone = Stamp & { id: string; productId: string; initiativeId: string | null; name: string; date: string; status: MilestoneStatus; waitingOn: WaitingOn | null; note: string | null; archived: boolean };

export type RoadmapData = { version: 1; products: Product[]; objectives: Objective[]; initiatives: Initiative[]; tasks: Task[]; milestones: Milestone[] };
export const emptyRoadmap = (): RoadmapData => ({ version: 1, products: [], objectives: [], initiatives: [], tasks: [], milestones: [] });

export const newId = (): string => randomUUID().replace(/-/g, "").slice(0, 12);

export function isDay(s: unknown): s is string {
  if (typeof s !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
}

export function parseWho(s: unknown): string {
  if (typeof s !== "string" || !/^(person|external|front):\S.{0,59}$/.test(s)) throw new Error("«espera a» inválido");
  return s;
}

export function oneOf<T>(list: readonly T[], v: unknown, what: string): T {
  if (!list.includes(v as T)) throw new Error(`${what} inválido`);
  return v as T;
}

export function cleanName(v: unknown, max = 60): string {
  const s = typeof v === "string" ? v.trim().slice(0, max) : "";
  if (!s) throw new Error("falta el nombre");
  return s;
}

// Texto opcional: vacío o ausente es null.
export function cleanText(v: unknown, max: number): string | null {
  if (v == null) return null;
  const s = String(v).trim().slice(0, max);
  return s || null;
}
