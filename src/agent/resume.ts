import { existsSync, openSync, readSync, fstatSync, closeSync, statSync } from "node:fs";
import { join } from "node:path";
import type { State } from "../state.ts";
import { accountOf } from "../public-session.ts";
import { parseProcs } from "./detect.ts";
import { resumeArgs, lastModel } from "./launch.ts";

export type ResumeDeps = {
  home: string; now: () => Date;
  bins: { tmux?: string; claude?: string; agentUrl?: string; scope?: string };
  /** La salida de `ps -A -ww -o pid= -o args=`. */
  ps: () => Promise<string>;
  /** Corre el comando armado; devuelve el error o null. */
  launch: (file: string, args: string[]) => Promise<string | null>;
  /** Si el tmux de la sesión sigue vivo (para confirmar que claude no se cerró al arrancar). */
  alive: (tmux: string) => Promise<boolean>;
  sleep?: (ms: number) => Promise<void>;
};

/** Un transcript que cambió hace menos que esto puede estar abierto con -c o con el selector, que no dejan el id en ps. */
export const RECENT_MS = 2 * 60_000;

/** Las últimas líneas del transcript (alcanza con el final para saber el último modelo). */
function tailLines(path: string, bytes = 256 * 1024): string[] {
  const fd = openSync(path, "r");
  try {
    const size = fstatSync(fd).size;
    const len = Math.min(size, bytes);
    const buf = Buffer.alloc(len);
    readSync(fd, buf, 0, len, size - len);
    return buf.toString("utf8").split("\n");
  } finally { closeSync(fd); }
}

/**
 * Retoma una sesión que vk lanzó y cuyo tmux ya no existe, con el mensaje como primer prompt.
 * Antes mira que ningún proceso de Claude tenga ese id abierto: dos procesos con el mismo transcript lo rompen.
 */
export async function resumeSession(state: State, sessionId: string, text: string, d: ResumeDeps): Promise<{ ok: true } | { ok: false; reason: string }> {
  const rec = state.get(sessionId);
  if (!rec) return { ok: false, reason: "sesión inexistente" };
  let ps: string;
  try { ps = await d.ps(); } catch { return { ok: false, reason: "no se pudo ver si la sesión sigue abierta" }; }
  if (parseProcs(ps).some((p) => p.sessionId === sessionId)) return { ok: false, reason: "la sesión sigue abierta en otro lado" };
  if (!rec.transcriptPath || !existsSync(rec.transcriptPath)) return { ok: false, reason: "no está la conversación de esta sesión" };
  if (d.now().getTime() - statSync(rec.transcriptPath).mtimeMs < RECENT_MS) return { ok: false, reason: "la sesión sigue abierta en otro lado" };
  const account = accountOf(rec.transcriptPath);
  const configDir = account && account !== ".claude" ? join(d.home, account) : undefined;
  const a = resumeArgs({ sessionId, cwd: rec.cwd, prompt: text, model: lastModel(tailLines(rec.transcriptPath)), configDir }, d.home, d.bins);
  const at = d.now().toISOString();
  let err = a.ok ? await d.launch(a.file, a.args) : a.reason;
  // tmux arrancado no es claude retomado: si claude se cierra enseguida (opción inválida, sin conversación), el tmux muere.
  if (!err && a.ok) { await (d.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms))))(1500); if (!await d.alive(a.tmux)) err = "Claude se cerró al arrancar"; }
  const after = state.get(sessionId)!;
  if (err) {
    after.messages = [...after.messages, { at, text, ok: false, reason: `no se pudo retomar: ${err}` }].slice(-5);
    state.save();
    return { ok: false, reason: `no se pudo retomar: ${err}` };
  }
  after.ended = false; after.endedAt = undefined; after.tmux = (a as { tmux: string }).tmux;
  after.messages = [...after.messages, { at, text, ok: true }].slice(-5);
  state.save();
  return { ok: true };
}
