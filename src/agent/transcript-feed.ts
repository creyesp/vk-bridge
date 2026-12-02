import { existsSync, openSync, readSync, closeSync, fstatSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { parseTranscript } from "../transcript.ts";
import type { State } from "../state.ts";

const SID = /^[A-Za-z0-9_-]{1,100}$/;
const BATCH_BYTES = 4 * 1024 * 1024;
const LINE_MAX = 64 * 1024 * 1024;

/** Claude Code guarda cada sesión en <raíz>/projects/<carpeta con todo lo no alfanumérico como «-»>/<id>.jsonl. */
export function findTranscript(sessionId: string, cwd: string, roots: string[]): string | undefined {
  if (!SID.test(sessionId)) return undefined;
  const enc = cwd.replace(/[^A-Za-z0-9]/g, "-");
  for (const r of roots) { const p = join(r, "projects", enc, `${sessionId}.jsonl`); if (existsSync(p)) return p; }
  for (const r of roots) {
    const base = join(r, "projects");
    if (!existsSync(base)) continue;
    for (const d of readdirSync(base)) { const p = join(base, d, `${sessionId}.jsonl`); if (existsSync(p)) return p; }
  }
  return undefined;
}

/**
 * Lee desde el byte `from` solo líneas completas (al menos una si la hay, aunque pase el tope).
 * Una línea más larga que `lineMax` se saltea entera: si no, trabaría todo lo que viene después.
 */
export function readNew(path: string, from: number, maxBytes: number, lineMax = LINE_MAX): { lines: string[]; to: number; skipped?: number } {
  const fd = openSync(path, "r");
  let skipped = 0;
  try {
    const size = fstatSync(fd).size;
    for (;;) {
      if (size <= from) return { lines: [], to: from, ...(skipped ? { skipped } : {}) };
      let want = Math.min(size - from, maxBytes);
      let tooLong = false;
      for (;;) {
        const buf = Buffer.alloc(want);
        const n = readSync(fd, buf, 0, want, from);
        const end = buf.subarray(0, n).lastIndexOf(10);
        if (end >= 0) {
          const lines = buf.subarray(0, end).toString("utf8").split("\n").filter(Boolean);
          return { lines, to: from + end + 1, ...(skipped ? { skipped } : {}) };
        }
        if (from + want >= size) return { lines: [], to: from, ...(skipped ? { skipped } : {}) }; // línea a medio escribir
        if (want >= lineMax) { tooLong = true; break; }
        want = Math.min(size - from, want * 2, lineMax);
      }
      if (!tooLong) continue;
      // Buscar el fin de la línea larga sin guardarla.
      let pos = from + want;
      const chunk = Buffer.alloc(1024 * 1024);
      let found = -1;
      while (pos < size) {
        const n = readSync(fd, chunk, 0, Math.min(chunk.length, size - pos), pos);
        const i = chunk.subarray(0, n).indexOf(10);
        if (i >= 0) { found = pos + i; break; }
        pos += n;
      }
      if (found < 0) return { lines: [], to: from, ...(skipped ? { skipped } : {}) };
      skipped++;
      from = found + 1;
    }
  } finally { closeSync(fd); }
}

export type FeedOpts = {
  state: State;
  /** Raíces de configuración de Claude Code (~/.claude, ~/.claude-personal…) para hallar transcripts viejos. */
  roots: string[];
  cursors: () => Promise<Record<string, number>>;
  post: (b: { sessionId: string; fromBytes: number; toBytes: number; entries: unknown[]; images: unknown[]; reset?: boolean }) => Promise<{ status: number; bytes: number }>;
  /** Secretos propios del agente (su token de máquina) que nunca deben viajar aunque aparezcan en la conversación. */
  secrets?: () => string[];
  /** Se llama cuando cambian la madre o el título de la app de una sesión. */
  onMeta?: (sessionId: string) => void;
  log?: (m: string) => void;
  now?: () => number;
};

const RETRY_MS = 30_000;

/** Manda al centro la conversación de cada sesión de Claude, por tramos de bytes, retomando donde el centro quedó. */
export class TranscriptFeed {
  private o: FeedOpts;
  private cur: Map<string, number> | null = null;
  private busy = false;
  /** Archivo que se mandó por última vez de cada sesión, y hasta cuándo esperar tras un error del centro. */
  private files = new Map<string, string>();
  private waitUntil = new Map<string, number>();
  constructor(o: FeedOpts) { this.o = o; }
  ready(): boolean { return this.cur !== null; }

  /** Los tokens, sockets y rutas que conoce el agente se reemplazan por ••• en todo lo que sale. */
  private scrub<T>(x: T): T {
    const known = new Set<string>(this.o.secrets?.() ?? []);
    for (const r of this.o.state.all()) for (const v of [r.token, r.socket, r.transcriptPath]) if (v) known.add(v);
    let s = JSON.stringify(x);
    for (const k of [...known].filter((v) => v.length >= 6).sort((a, b) => b.length - a.length)) s = s.split(JSON.stringify(k).slice(1, -1)).join("•••");
    return JSON.parse(s);
  }

  async connected(): Promise<void> { this.cur = new Map(Object.entries(await this.o.cursors())); }
  disconnected(): void { this.cur = null; }

  async sync(): Promise<void> {
    if (!this.cur || this.busy) return;
    this.busy = true;
    try {
      for (const rec of this.o.state.all()) {
        if (rec.agent !== "claude" || !this.cur) continue;
        if (!rec.transcriptPath) {
          const found = findTranscript(rec.sessionId, rec.cwd, this.o.roots);
          if (!found) continue;
          rec.transcriptPath = found; this.o.state.save();
        }
        await this.syncOne(rec.sessionId, rec.transcriptPath);
      }
    } catch (err) { this.o.log?.(`conversación: ${(err as Error).message}`); }
    finally { this.busy = false; }
  }

  private applyMeta(sessionId: string, m: { parentSessionId?: string; title?: string; scheduled?: string }): void {
    const rec = this.o.state.get(sessionId);
    if (!rec) return;
    let changed = false;
    if (m.parentSessionId && m.parentSessionId !== sessionId && rec.parentSessionId !== m.parentSessionId) { rec.parentSessionId = m.parentSessionId; changed = true; }
    if (m.title && rec.appTitle !== m.title) { rec.appTitle = m.title; changed = true; }
    if (m.scheduled && rec.scheduled !== m.scheduled) { rec.scheduled = m.scheduled; changed = true; }
    if (changed) { this.o.state.save(); this.o.onMeta?.(sessionId); }
  }

  private async syncOne(sessionId: string, path: string): Promise<void> {
    const now = (this.o.now ?? Date.now)();
    if ((this.waitUntil.get(sessionId) ?? 0) > now) return;
    for (let i = 0; i < 50 && this.cur; i++) {
      if (!existsSync(path)) return;
      let from = this.cur.get(sessionId) ?? 0;
      // El transcript se achicó o la sesión pasó a otro archivo: el centro guarda lo anterior aparte y se empieza de cero.
      const prev = this.files.get(sessionId);
      const reset = (prev !== undefined && prev !== path) || statSync(path).size < from;
      if (reset) from = 0;
      const { lines, to, skipped } = readNew(path, from, BATCH_BYTES);
      if (skipped) this.o.log?.(`conversación ${sessionId.slice(0, 8)}: ${skipped} línea(s) demasiado larga(s), salteada(s)`);
      if (to === from && !reset) return;
      const parsed = parseTranscript(lines);
      this.applyMeta(sessionId, parsed.meta);
      const { entries, images } = this.scrub({ entries: parsed.entries, images: parsed.images });
      const body = { sessionId, fromBytes: from, toBytes: to, entries, images, ...(reset ? { reset: true } : {}) };
      let r = await this.o.post(body);
      if (r.status === 413 && images.length) {
        // Demasiado grande para el centro: el mismo tramo sin imágenes.
        this.o.log?.(`conversación ${sessionId.slice(0, 8)}: tramo muy grande, va sin imágenes`);
        const noImg = (entries as any[]).map((e) => (Array.isArray(e.images) ? { ...e, images: [] } : e));
        r = await this.o.post({ ...body, entries: noImg, images: [] });
      }
      if (r.status === 200 || r.status === 409) { this.cur?.set(sessionId, r.bytes); this.files.set(sessionId, path); continue; }
      this.o.log?.(`conversación ${sessionId.slice(0, 8)}: el centro respondió ${r.status}, se reintenta en ${RETRY_MS / 1000} s`);
      this.waitUntil.set(sessionId, now + RETRY_MS);
      return;
    }
  }
}
