import { lstatSync } from "node:fs";
import { shouldTrack } from "./filter.ts";
import { statusFor } from "./mapping.ts";
import { titleFor, meaningfulText } from "./card.ts";
import type { State, SessionRecord } from "./state.ts";
import type { HookEvent } from "./types.ts";

export type HandlerDeps = {
  state: State;
  branchOf: (cwd: string) => string | undefined;
  resolveProjectName: (cwd: string) => string;
  now?: () => Date;
  /** Si se puede usar este socket de mensajería; sin esto se acepta cualquiera (tests). */
  socketOk?: (path: string) => boolean;
};

/** Un socket de mensajería que creó este mismo usuario: otro usuario de la máquina no puede desviar los mensajes a uno suyo. */
export function socketOwnedByMe(path: string): boolean {
  try { const s = lstatSync(path); return s.isSocket() && s.uid === process.getuid?.(); } catch { return false; }
}

const originOf = (e: HookEvent): "terminal" | "app" | undefined =>
  e.agent === "codex" ? "terminal" : e.env.entrypoint === "claude-desktop" ? "app" : e.env.entrypoint === "cli" ? "terminal" : undefined;

/** Aplica un evento de hook al registro de su sesión (sin red). */
export function handleEvent(e: HookEvent, d: HandlerDeps): void {
  if (!shouldTrack(e)) return;
  const now = (d.now ?? (() => new Date()))().toISOString();
  const sid = e.session_id;
  const target = statusFor(e.hook_event_name);
  let rec = d.state.get(sid);
  if (!rec) {
    rec = {
      sessionId: sid, agent: e.agent, cwd: e.cwd, project: d.resolveProjectName(e.cwd),
      title: titleFor({ agent: e.agent, session_title: e.session_title, prompt: e.prompt, session_id: sid }),
      titleGeneric: !meaningfulText(e.session_title) && !meaningfulText(e.prompt), status: target ?? "In review",
      branch: d.branchOf(e.cwd), origin: originOf(e), ended: false,
      updatedAt: now, createdAt: now, archived: false, engaged: false, messages: [],
    } satisfies SessionRecord;
  }
  delete rec.detected; // ya avisa por hooks
  if (["UserPromptSubmit", "Stop", "StopFailure", "Notification"].includes(e.hook_event_name)) rec.engaged = true;
  // Socket y token cambian juntos, y solo hacia un socket aceptable: así nadie desvía los mensajes del tablero.
  if (e.env.messagingSocket && (d.socketOk ?? (() => true))(e.env.messagingSocket)) {
    rec.socket = e.env.messagingSocket;
    if (e.env.messagingToken) rec.token = e.env.messagingToken;
  } else if (!e.env.messagingSocket && e.env.messagingToken && !rec.socket) rec.token = e.env.messagingToken;
  if (e.transcript_path && !e.agent_id) rec.transcriptPath = e.transcript_path;
  if (e.hook_event_name === "SessionStart") {
    // Una terminada que se vuelve a abrir queda esperándote; las demás conservan su columna.
    if (rec.status === "Done") { rec.status = "In review"; rec.updatedAt = now; }
    rec.ended = false; rec.endedAt = undefined;
    rec.branch = d.branchOf(e.cwd) ?? rec.branch;
    rec.origin = originOf(e) ?? rec.origin;
  }
  if (e.hook_event_name === "SessionEnd") { rec.ended = true; rec.endedAt = now; }
  if (e.last_assistant_message) rec.lastMessage = e.last_assistant_message;
  if (e.hook_event_name === "StopFailure") rec.error = e.error ?? "error desconocido";
  else if (e.hook_event_name === "Stop") rec.error = undefined;
  if (rec.titleGeneric && (meaningfulText(e.session_title) || meaningfulText(e.prompt))) {
    rec.title = titleFor({ agent: e.agent, session_title: e.session_title, prompt: e.prompt, session_id: sid });
    rec.titleGeneric = false;
  }
  // Si la sesión vuelve a moverse, la tarjeta reaparece aunque se haya archivado.
  if (target) { rec.status = target; rec.updatedAt = now; rec.archived = false; }
  d.state.set(sid, rec);
  d.state.save();
}
