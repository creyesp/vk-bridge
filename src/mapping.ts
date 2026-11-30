import type { Status } from "./types.ts";

const MAP: Record<string, Status> = {
  SessionStart: "In progress",
  UserPromptSubmit: "In progress",
  Notification: "In review",
  Stop: "In review",
  StopFailure: "In review",
  SessionEnd: "Done",
};

/** Columna a la que mueve un evento; null si el evento no mueve la tarjeta. */
export function statusFor(eventName: string): Status | null {
  return MAP[eventName] ?? null;
}
