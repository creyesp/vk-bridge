import { existsSync, openSync, readSync, closeSync, fstatSync, readdirSync } from "node:fs";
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

/** Lee desde el byte `from` solo líneas completas (al menos una si la hay, aunque pase el tope). */
export function readNew(path: string, from: number, maxBytes: number): { lines: string[]; to: number } {
  const fd = openSync(path, "r");
  try {
    const size = fstatSync(fd).size;
    if (size <= from) return { lines: [], to: from };
    let want = Math.min(size - from, maxBytes);
    for (;;) {
      const buf = Buffer.alloc(want);
      const n = readSync(fd, buf, 0, want, from);
      const end = buf.subarray(0, n).lastIndexOf(10);
      if (end >= 0) {
        const text = buf.subarray(0, end).toString("utf8");
        return { lines: text.split("\n").filter(Boolean), to: from + end + 1 };
      }
      if (from + want >= size || want >= LINE_MAX) return { lines: [], to: from };
      want = Math.min(size - from, want * 2, LINE_MAX);
    }
  } finally { closeSync(fd); }
}

export type FeedOpts = {
  state: State;
  /** Raíces de configuración de Claude Code (~/.claude, ~/.claude-personal…) para hallar transcripts viejos. */
  roots: string[];
  cursors: () => Promise<Record<string, number>>;
  post: (b: { sessionId: string; fromBytes: number; toBytes: number; entries: unknown[]; images: unknown[] }) => Promise<{ status: number; bytes: number }>;
  log?: (m: string) => void;
};

/** Manda al centro la conversación de cada sesión de Claude, por tramos de bytes, retomando donde el centro quedó. */
export class TranscriptFeed {
  private o: FeedOpts;
  private cur: Map<string, number> | null = null;
  private busy = false;
  constructor(o: FeedOpts) { this.o = o; }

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

  private async syncOne(sessionId: string, path: string): Promise<void> {
    for (let i = 0; i < 50 && this.cur; i++) {
      const from = this.cur.get(sessionId) ?? 0;
      if (!existsSync(path)) return;
      const { lines, to } = readNew(path, from, BATCH_BYTES);
      if (to === from) return;
      const { entries, images } = parseTranscript(lines);
      const r = await this.o.post({ sessionId, fromBytes: from, toBytes: to, entries, images });
      if (r.status === 200 || r.status === 409) this.cur?.set(sessionId, r.bytes);
      else return;
    }
  }
}
