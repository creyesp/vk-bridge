import type { Status } from "./types.ts";

const MAP: Record<string, Status> = {
  UserPromptSubmit: "In progress",
  Notification: "In review",
  Stop: "In review",
  StopFailure: "In review",
  SessionEnd: "Done",
};

/**
 * Columna a la que mueve un evento; null si el evento no mueve la tarjeta.
 * SessionStart no mueve: la app reabre sesiones sin que trabajen (al reconectar, al reiniciar la máquina).
 */
export function statusFor(eventName: string): Status | null {
  return MAP[eventName] ?? null;
}
