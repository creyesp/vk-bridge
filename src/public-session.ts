import type { SessionRecord } from "./state.ts";
import type { Pending } from "./types.ts";

/** Lo que una sesión le cuenta al centro: nunca el socket ni el token de mensajería. */
export type PublicSession = Omit<SessionRecord, "socket" | "token" | "archived" | "transcriptPath"> & { pending?: Pending; pendingCount?: number; canMessage: boolean; account?: string;
  /** Su carpeta no existe en la máquina que la reporta (una sesión de otra máquina vista desde la app): no sirve para lanzar ahí. */ remoteCwd?: true };

/** La cuenta de Claude con la que corre: el nombre de su carpeta de configuración (~/.claude, ~/.claude-personal). */
export function accountOf(transcriptPath: string | undefined): string | undefined {
  const m = /\/(\.claude[\w.-]*)\/projects\//.exec(transcriptPath ?? "");
  return m?.[1];
}

/** Sesión viva de Claude con socket: se le puede escribir. */
export function canMessage(r: Pick<SessionRecord, "agent" | "ended" | "status" | "socket" | "tmux">): boolean {
  if (r.agent !== "claude") return false;
  // Una sesión que lanzó vk y se cerró se retoma con el mensaje (spec 2026-12-07).
  if (r.ended && r.tmux) return true;
  return !r.ended && r.status !== "Done" && !!r.socket;
}

/** `cwdExists` lo pasa el agente para marcar las carpetas que no están en su máquina; sin él no se marca nada. */
export function publicOf(rec: SessionRecord & { pending?: Pending; pendingCount?: number }, cwdExists?: (path: string) => boolean): PublicSession {
  const { socket: _s, token: _t, archived: _a, transcriptPath: _p, ...rest } = rec;
  const account = accountOf(rec.transcriptPath);
  const remote = !!rec.cwd && !!cwdExists && !cwdExists(rec.cwd);
  return { ...rest, canMessage: canMessage(rec), ...(account ? { account } : {}), ...(remote ? { remoteCwd: true as const } : {}) };
}
