// Registro de una sesión que el tablero acaba de crear en tmux.
// Se ve desde que nace: si un diálogo (confiar en la carpeta, un permiso) la frena antes del primer prompt,
// la tarjeta y su terminal ya están para contestarlo.
import { handleEvent, type HandlerDeps } from "../handler.ts";
import type { SessionRecord } from "../state.ts";

export type Created = { sessionId: string; cwd: string; name?: string; parent?: string };

export function registerCreated(c: Created, tmux: string, d: HandlerDeps): SessionRecord | undefined {
  handleEvent({ agent: "claude", hook_event_name: "SessionStart", session_id: c.sessionId, cwd: c.cwd, env: { entrypoint: "cli" } }, d);
  const rec = d.state.get(c.sessionId);
  if (!rec) return undefined;
  rec.tmux = tmux;
  rec.engaged = true;
  const name = c.name?.trim();
  if (name && rec.titleGeneric) { rec.title = name.slice(0, 100); rec.titleGeneric = false; }
  // Una hija creada desde el tablero nace con su madre (no hay «derived-from» en su conversación).
  if (c.parent && /^[A-Za-z0-9_-]{1,100}$/.test(c.parent)) rec.parentSessionId = c.parent;
  d.state.set(c.sessionId, rec);
  d.state.save();
  return rec;
}
