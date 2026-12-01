import type { SessionRecord } from "./state.ts";
import type { Pending } from "./types.ts";

/** Lo que una sesión le cuenta al centro: nunca el socket ni el token de mensajería. */
export type PublicSession = Omit<SessionRecord, "socket" | "token" | "archived" | "transcriptPath"> & { pending?: Pending; pendingCount?: number; canMessage: boolean };

/** Sesión viva de Claude con socket: se le puede escribir. */
export function canMessage(r: Pick<SessionRecord, "agent" | "ended" | "status" | "socket">): boolean {
  return r.agent === "claude" && !r.ended && r.status !== "Done" && !!r.socket;
}

export function publicOf(rec: SessionRecord & { pending?: Pending; pendingCount?: number }): PublicSession {
  const { socket: _s, token: _t, archived: _a, transcriptPath: _p, ...rest } = rec;
  return { ...rest, canMessage: canMessage(rec) };
}
