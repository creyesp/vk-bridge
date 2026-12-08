import { openSync, readSync, closeSync, fstatSync, statSync, existsSync } from "node:fs";
import { findTranscript } from "./transcript-feed.ts";
import { titleFor } from "../card.ts";
import { scheduledName } from "../transcript.ts";
import type { State, SessionRecord } from "../state.ts";

// Sesiones de Claude que corren en la máquina sin avisar por hooks: arrancaron antes de que se instalara el
// plugin (Claude Code lo carga solo al arrancar). Se ven en el tablero con su conversación, pero sin mensajes
// ni permisos, hasta que la sesión se reinicie y los hooks tomen el relevo.

const SID = /(?:--resume|--session-id|\s-r)[= ]([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\b/;
/** Quieta más que esto: terminó de responder. */
export const ACTIVE_MS = 120e3;
/** Sin movimiento en el archivo por esto, una sesión «Trabajando» con el turno cerrado se corrige. */
export const IDLE_GRACE_MS = 60e3;
const idleCache = new Map<string, "idle" | "working" | undefined>();
const HEAD = 256 * 1024, TAIL = 512 * 1024;

/** Los procesos de Claude Code (CLI o el de la app) con la sesión que retoman, de la salida de `ps -A -ww -o pid= -o args=`. */
export function parseProcs(ps: string): { pid: number; sessionId: string }[] {
  const out: { pid: number; sessionId: string }[] = [];
  for (const l of ps.split("\n")) {
    const m = /^\s*(\d+)\s+(\S+)(.*)$/.exec(l);
    if (!m || !/(^|\/)claude$|\/ccd-cli\//.test(m[2])) continue;
    const s = SID.exec(m[3]);
    if (s) out.push({ pid: Number(m[1]), sessionId: s[1] });
  }
  return out;
}

export type TranscriptInfo = { cwd?: string; title?: string; origin?: "app" | "terminal"; engaged: boolean; firstAt?: string; lastAt?: string; scheduled?: string };

/** Lo que hace falta para la tarjeta, de las líneas del JSONL (alcanza con el principio y el final del archivo). */
export function transcriptInfo(lines: string[]): TranscriptInfo {
  const r: TranscriptInfo = { engaged: false };
  for (const l of lines) {
    let o: any;
    try { o = JSON.parse(l); } catch { continue; }
    if (!o || typeof o !== "object") continue;
    if (typeof o.timestamp === "string" && !Number.isNaN(Date.parse(o.timestamp))) { r.firstAt ??= o.timestamp; r.lastAt = o.timestamp; }
    if (typeof o.cwd === "string" && o.cwd) r.cwd = o.cwd;
    if (o.entrypoint === "claude-desktop") r.origin = "app"; else if (o.entrypoint === "cli" && !r.origin) r.origin = "terminal";
    const t = o.type === "agent-name" ? o.agentName : o.type === "custom-title" ? o.customTitle : undefined;
    if (typeof t === "string" && t.trim()) r.title = t.trim().slice(0, 200);
    const sched = scheduledName(o);
    if (sched && !r.scheduled) { r.scheduled = sched; r.engaged = true; }
    if (o.type === "user" && !o.isMeta) {
      const c = o.message?.content;
      if ((typeof c === "string" && c.trim()) || (Array.isArray(c) && c.some((b: any) => b?.type === "text" && String(b.text ?? "").trim()))) r.engaged = true;
    }
  }
  return r;
}

/**
 * Si el último turno quedó abierto o cerrado, mirando el final del JSONL: un pedido tuyo, una acción o su
 * resultado es «trabajando»; la respuesta final (`end_turn`) o el resumen de fin de turno es «quieta».
 */
export function turnState(lines: string[]): "idle" | "working" | undefined {
  for (let i = lines.length - 1; i >= 0; i--) {
    let o: any;
    try { o = JSON.parse(lines[i]); } catch { continue; }
    if (!o || typeof o !== "object") continue;
    if (o.type === "system" && (o.subtype === "stop_hook_summary" || o.subtype === "turn_duration")) return "idle";
    if (o.type === "assistant") return o.message?.stop_reason === "end_turn" ? "idle" : "working";
    if (o.type === "user" && !o.isMeta) return "working";
  }
  return undefined;
}

/** Las últimas líneas completas del archivo. */
function tail(path: string, bytes = 64 * 1024): string[] {
  const fd = openSync(path, "r");
  try {
    const size = fstatSync(fd).size, n = Math.min(size, bytes);
    const b = Buffer.alloc(n); const got = readSync(fd, b, 0, n, size - n);
    const lines = b.subarray(0, got).toString("utf8").split("\n");
    return size > n ? lines.slice(1) : lines;
  } finally { closeSync(fd); }
}

/** El principio y el final del archivo, en líneas completas: un JSONL de varios MB no se lee entero cada vez. */
export function headTail(path: string): string[] {
  const fd = openSync(path, "r");
  try {
    const size = fstatSync(fd).size;
    const read = (from: number, n: number) => { const b = Buffer.alloc(n); const got = readSync(fd, b, 0, n, from); return b.subarray(0, got).toString("utf8"); };
    if (size <= HEAD + TAIL) return read(0, size).split("\n");
    const head = read(0, HEAD).split("\n").slice(0, -1); // la última puede estar cortada
    const tail = read(size - TAIL, TAIL).split("\n").slice(1); // la primera también
    return [...head, ...tail];
  } finally { closeSync(fd); }
}

export type DetectDeps = {
  state: State;
  roots: string[];
  ps: () => string;
  now: () => Date;
  resolveProjectName: (cwd: string) => string;
  branchOf: (cwd: string) => string | undefined;
};

/** Registra o pone al día las sesiones vivas sin hooks, cierra las que se fueron y corrige las trabadas. Devuelve las que cambiaron. */
export function detectSessions(d: DetectDeps): string[] {
  const now = d.now();
  const alive = new Set(parseProcs(d.ps()).map((p) => p.sessionId));
  const changed = new Set<string>();
  for (const sid of alive) {
    const prev = d.state.get(sid);
    if (prev && !prev.detected) continue; // ya avisa por hooks
    const path = prev?.transcriptPath && existsSync(prev.transcriptPath) ? prev.transcriptPath : findTranscript(sid, "", d.roots);
    if (!path) continue;
    const mtime = statSync(path).mtime;
    const quiet = now.getTime() - mtime.getTime() >= ACTIVE_MS;
    const status = quiet || turnState(tail(path)) === "idle" ? "In review" : "In progress";
    const updatedAt = mtime.toISOString();
    if (prev && prev.updatedAt === updatedAt && prev.status === status && !prev.ended) continue;
    const info = transcriptInfo(headTail(path));
    const cwd = info.cwd ?? prev?.cwd ?? "";
    const rec: SessionRecord = {
      ...(prev ?? { messages: [], archived: false, createdAt: info.firstAt ?? updatedAt, project: d.resolveProjectName(cwd), branch: d.branchOf(cwd) }),
      sessionId: sid, agent: "claude", cwd, detected: true, transcriptPath: path,
      title: info.title ?? prev?.title ?? titleFor({ agent: "claude", session_id: sid }), titleGeneric: !info.title && (prev?.titleGeneric ?? true),
      ...(info.title ? { appTitle: info.title } : {}), origin: info.origin ?? prev?.origin,
      engaged: info.engaged || !!prev?.engaged, status, updatedAt, ended: false, endedAt: undefined, ...(info.scheduled ? { scheduled: info.scheduled } : {}),
    } as SessionRecord;
    d.state.set(sid, rec);
    changed.add(sid);
  }
  for (const r of d.state.all()) {
    if (r.detected && !r.ended && !alive.has(r.sessionId)) { r.ended = true; r.endedAt = now.toISOString(); changed.add(r.sessionId); }
  }
  // Con hooks: si quedó en «Trabajando» sin un turno abierto (la app la reabrió, o se perdió el aviso de fin), vuelve a «Te toca».
  for (const r of d.state.all()) {
    if (r.detected || r.status !== "In progress" || !r.transcriptPath || r.agent !== "claude") continue;
    let mtime: number;
    try { mtime = statSync(r.transcriptPath).mtimeMs; } catch { continue; }
    if (now.getTime() - mtime < IDLE_GRACE_MS) continue;
    const k = `${r.transcriptPath}|${mtime}`;
    let st = idleCache.get(k);
    if (st === undefined) { st = turnState(tail(r.transcriptPath)); idleCache.set(k, st); if (idleCache.size > 500) idleCache.clear(); }
    if (st === "idle") { r.status = "In review"; changed.add(r.sessionId); }
  }
  return [...changed];
}
