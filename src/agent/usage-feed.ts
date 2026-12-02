import { existsSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { readNew } from "./transcript-feed.ts";
import { UsageTally, type UsageRow } from "../usage.ts";
import type { State } from "../state.ts";

const BATCH_BYTES = 4 * 1024 * 1024;

export type UsageFeedOpts = {
  state: State;
  /** Manda el total de la sesión; devuelve el status HTTP del centro. */
  post: (b: { sessionId: string; rows: UsageRow[] }) => Promise<number>;
  log?: (m: string) => void;
};

type Track = { tally: UsageTally; offsets: Map<string, number>; dirty: boolean };

/**
 * Lleva la cuenta de los tokens de cada sesión de Claude leyendo su JSONL y el de sus subagentes
 * (`<sesión>/subagents/*.jsonl`), y le manda al centro el total cada vez que cambia.
 * Al arrancar el agente lee cada archivo entero una vez: así lo viejo también cuenta.
 */
export class UsageFeed {
  private o: UsageFeedOpts;
  private tracks = new Map<string, Track>();
  private busy = false;
  constructor(o: UsageFeedOpts) { this.o = o; }

  /** Al reconectar con el centro: se vuelve a mandar todo. */
  resend(): void { for (const t of this.tracks.values()) t.dirty = true; }

  async sync(): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    try {
      for (const rec of this.o.state.all()) {
        if (rec.agent !== "claude" || !rec.transcriptPath || !existsSync(rec.transcriptPath)) continue;
        const t = this.tracks.get(rec.sessionId) ?? { tally: new UsageTally(), offsets: new Map(), dirty: true };
        this.tracks.set(rec.sessionId, t);
        await this.read(t, rec.transcriptPath);
        if (!t.dirty) continue;
        const status = await this.o.post({ sessionId: rec.sessionId, rows: t.tally.rows() }).catch(() => 0);
        if (status === 200) t.dirty = false;
        else this.o.log?.(`uso ${rec.sessionId.slice(0, 8)}: el centro respondió ${status}, se reintenta`);
      }
    } catch (err) { this.o.log?.(`uso: ${(err as Error).message}`); }
    finally { this.busy = false; }
  }

  private files(path: string): string[] {
    const sub = join(path.replace(/\.jsonl$/, ""), "subagents");
    const extra = existsSync(sub) ? readdirSync(sub).filter((f) => f.endsWith(".jsonl")).sort().map((f) => join(sub, f)) : [];
    return [path, ...extra];
  }

  private async read(t: Track, path: string): Promise<void> {
    const files = this.files(path);
    // Un archivo que se achicó (la sesión se reescribió): se cuenta todo de nuevo.
    if (files.some((f) => statSync(f).size < (t.offsets.get(f) ?? 0))) { t.tally = new UsageTally(); t.offsets.clear(); t.dirty = true; }
    for (const f of files) {
      let from = t.offsets.get(f) ?? 0;
      for (;;) {
        const { lines, to } = readNew(f, from, BATCH_BYTES);
        if (to === from) break;
        for (const l of lines) if (t.tally.add(l)) t.dirty = true;
        from = to;
        t.offsets.set(f, from);
        await new Promise((r) => setImmediate(r)); // no trabar al agente con un archivo grande
      }
    }
  }
}
