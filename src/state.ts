import { existsSync, readFileSync, writeFileSync, renameSync, chmodSync } from "node:fs";
import { basename } from "node:path";
import type { Agent, Status } from "./types.ts";
import { titleFor } from "./card.ts";

export type SentMessage = { at: string; text: string; ok: boolean; reason?: string };
/** Un mensaje del tablero que espera a que la sesión esté libre para pegarse por tmux. */
export type QueuedMessage = { id: string; text: string; at: string; /** Ya está escrito en el cuadro; falta el Enter. */ pasted?: boolean };

export type SessionRecord = {
  sessionId: string;
  agent: Agent;
  cwd: string;
  project: string;
  title: string;
  titleGeneric: boolean;
  status: Status;
  branch?: string;
  origin?: "terminal" | "app";
  lastMessage?: string;
  error?: string;
  socket?: string;
  token?: string;
  ended: boolean;
  endedAt?: string;
  updatedAt: string;
  createdAt: string;
  archived: boolean;
  /** Tuvo al menos un prompt o una respuesta; las sesiones internas de la app no. */
  engaged: boolean;
  messages: SentMessage[];
  /** Mensajes del tablero esperando para pegarse por tmux, en orden. */
  queued?: QueuedMessage[];
  /** Ruta local del transcript de Claude Code; nunca viaja al centro. */
  transcriptPath?: string;
  /** La sesión que lanzó a esta (línea derived-from del transcript). */
  parentSessionId?: string;
  /** El título que le pone la app de Claude (línea agent-name del transcript). */
  appTitle?: string;
  /** Sesión creada desde el tablero: el nombre de su sesión tmux en esta máquina. */
  tmux?: string;
  /** Encontrada corriendo sin hooks (arrancó antes del plugin): sin mensajes ni permisos hasta que se reinicie. */
  detected?: boolean;
  /** Lanzada por una tarea programada: su nombre. */
  scheduled?: string;
  /** Tiene un loop (/loop) o un cron prendido. */
  loop?: boolean;
};

const STATUSES: Status[] = ["In progress", "In review", "Done"];

/** Completa defaults para registros guardados por versiones anteriores. */
function normalize(sessionId: string, raw: any, nowIso: string, resolveProjectName?: (cwd: string) => string): SessionRecord {
  const agent: Agent = raw.agent === "codex" ? "codex" : "claude";
  // Títulos viejos armados con el texto interno de la app: vuelven a ser genéricos hasta el próximo prompt.
  const dirty = typeof raw.title === "string" && raw.title.includes("<system-reminder>");
  return {
    ...raw,
    sessionId,
    agent,
    cwd: String(raw.cwd ?? ""),
    project: raw.project && raw.project !== "Sin repo" ? raw.project : (resolveProjectName ? resolveProjectName(String(raw.cwd ?? "")) : basename(String(raw.cwd ?? "")) || "Sin repo"),
    title: dirty || !raw.title ? titleFor({ agent, session_id: sessionId }) : raw.title,
    titleGeneric: dirty ? true : raw.titleGeneric ?? !raw.title,
    status: STATUSES.includes(raw.status) ? raw.status : "In progress",
    ended: !!raw.ended,
    updatedAt: raw.updatedAt ?? nowIso,
    createdAt: raw.createdAt ?? nowIso,
    archived: !!raw.archived,
    engaged: raw.engaged ?? (raw.titleGeneric === false || !!raw.lastMessage),
    messages: Array.isArray(raw.messages) ? raw.messages : [],
    queued: Array.isArray(raw.queued) ? raw.queued.filter((m: any) => m && typeof m.id === "string" && typeof m.text === "string") : undefined,
  };
}

/** Sesiones conocidas por el puente, persistidas en un JSON con permisos 600. */
export class State {
  private data: Record<string, SessionRecord>;
  private path: string;
  private constructor(path: string, data: Record<string, SessionRecord>) { this.path = path; this.data = data; }

  static load(path: string, opts: { resolveProjectName?: (cwd: string) => string } = {}): State {
    let raw: Record<string, unknown> = {};
    if (existsSync(path)) {
      try { raw = JSON.parse(readFileSync(path, "utf8")); } catch { raw = {}; }
    }
    const nowIso = new Date().toISOString();
    const data: Record<string, SessionRecord> = {};
    for (const [k, v] of Object.entries(raw)) if (v && typeof v === "object") data[k] = normalize(k, v, nowIso, opts.resolveProjectName);
    return new State(path, data);
  }
  get(sessionId: string): SessionRecord | undefined { return this.data[sessionId]; }
  set(sessionId: string, rec: SessionRecord): void { this.data[sessionId] = rec; }
  delete(sessionId: string): void { delete this.data[sessionId]; }
  all(): SessionRecord[] { return Object.values(this.data); }
  save(): void {
    const tmp = `${this.path}.tmp`;
    writeFileSync(tmp, JSON.stringify(this.data, null, 2), { mode: 0o600 });
    chmodSync(tmp, 0o600);
    renameSync(tmp, this.path);
  }
}
