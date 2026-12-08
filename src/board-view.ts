import type { SentMessage, QueuedMessage } from "./state.ts";
import type { Agent, MachineMode, Pending } from "./types.ts";
import type { HubSession, Manual } from "./hub/store.ts";
import type { Machine } from "./hub/machines.ts";

export { canMessage } from "./public-session.ts";

export type Card = {
  sessionId: string; machine: string; machineConnected: boolean; agent: Agent; origin?: "terminal" | "app"; project: string;
  title: string; branch?: string; updatedAt: string; lastMessage?: string; error?: string; resume: string;
  cwd: string; canMessage: boolean; messages: SentMessage[]; pending?: Pending; pendingCount?: number; parentSessionId?: string; manual?: Manual; coordinator?: boolean; priority?: string; archived?: boolean; detected?: boolean; asks?: boolean; pinned?: boolean; unread?: boolean; workspace: string; account?: string; folder?: string; scheduled?: string; loop?: boolean;
  /** Mensajes esperando para pegarse por tmux. */ queued?: QueuedMessage[];
  /** Cerrada, pero lanzada por vk: un mensaje la retoma. */ resumable?: boolean;
  /** Su carpeta no está en esa máquina. */ remoteCwd?: true;
  /** Lanzada por vk en tmux: los mensajes se pegan ahí (o la retoman). */ viaTmux?: true;
};

/** Colores de proyecto: nombres fijos; el tablero los traduce a tonos que se leen en claro y en oscuro. */
export const PALETTE = ["blue", "teal", "green", "lime", "amber", "orange", "red", "pink", "violet", "slate"];
/** Sin color elegido, uno estable según el nombre. */
export function defaultColor(project: string): string {
  let h = 0;
  for (const ch of project) h = (h * 31 + ch.codePointAt(0)!) >>> 0;
  return PALETTE[h % PALETTE.length];
}
export type Column = { key: "working" | "yours" | "waiting" | "done"; label: string; cards: Card[] };
export type MachineView = { name: string; connected: boolean; mode: MachineMode; folders: string[] };

const DAY = 24 * 3600e3;
const shq = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;

export function resumeCommand(r: { agent: Agent; cwd: string; sessionId: string; tmux?: string }): string {
  if (r.tmux && /^vkb-[0-9a-f]{8}$/.test(r.tmux)) return `tmux attach -t ${r.tmux}`;
  return `cd ${shq(r.cwd)} && ${r.agent === "claude" ? "claude --resume" : "codex resume"} ${r.sessionId}`;
}

export function toCard(r: HubSession, connected: boolean): Card {
  return {
    sessionId: r.sessionId, machine: r.machine, machineConnected: connected, agent: r.agent, origin: r.origin, cwd: r.cwd,
    project: r.project, title: r.appTitle ?? r.title, parentSessionId: r.parentSessionId, branch: r.branch, updatedAt: r.updatedAt, lastMessage: r.lastMessage, error: r.error,
    resume: resumeCommand(r), canMessage: r.canMessage && connected, messages: r.messages, pending: r.pending, pendingCount: r.pending ? r.pendingCount ?? 1 : 0,
    manual: r.manual, coordinator: r.coordinator || undefined, priority: r.priority, archived: r.archived || undefined, detected: r.detected || undefined, asks: r.asks || undefined, pinned: r.pinned || undefined, unread: r.unread || undefined, workspace: r.workspace, account: r.account, folder: r.folder, scheduled: r.scheduled, loop: (r.loop && !r.ended) || undefined,
    queued: r.queued, resumable: (r.ended && !!r.tmux) || undefined, remoteCwd: (r as { remoteCwd?: true }).remoteCwd, viaTmux: r.tmux ? true : undefined,
  };
}

/** Arma el tablero del centro: columnas, filtros, ventana de 24 h para terminadas, proyectos y máquinas. */
export function boardView(
  sessions: HubSession[], machines: Machine[], connected: (machine: string) => boolean, now: Date,
  f: { project?: string; agent?: string; machine?: string; archived?: boolean; allDone?: boolean },
  saved: Record<string, string> = {},
) {
  // Un pedido de permiso gana; después, lo que marcó la persona; si no, el estado de la sesión.
  const column = (r: HubSession) => (r.pending?.actionable ? "In review" : r.manual?.state === "waiting" ? "Waiting" : r.manual?.state === "done" ? "Done" : r.status);
  const doneAt = (r: HubSession) => (r.manual?.state === "done" ? r.manual.at : r.updatedAt);
  // Las archivadas se ven aparte y sin límite de fecha.
  const visible = sessions.filter((r) => r.engaged && (f.archived ? r.archived : !r.archived && (column(r) !== "Done" || f.allDone || now.getTime() - Date.parse(doneAt(r)) < DAY)));
  const projects = [...new Set(visible.map((r) => r.project))].sort((a, b) => a.localeCompare(b));
  const shown = visible.filter((r) => (!f.project || r.project === f.project) && (!f.agent || r.agent === f.agent) && (!f.machine || r.machine === f.machine));
  const by = (s: string) => shown.filter((r) => column(r) === s).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).map((r) => toCard(r, connected(r.machine)));
  const columns: Column[] = [
    { key: "working", label: "Trabajando", cards: by("In progress") },
    { key: "yours", label: "Te toca", cards: by("In review") },
    { key: "waiting", label: "Esperando a otros", cards: by("Waiting") },
    { key: "done", label: "Terminadas", cards: by("Done") },
  ];
  // Carpetas donde la máquina ya usó Claude (también de sesiones archivadas), de la más reciente a la más vieja.
  const foldersOf = (name: string) => [...new Set(sessions.filter((r) => r.machine === name && r.agent === "claude" && r.cwd && !(r as { remoteCwd?: true }).remoteCwd)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).map((r) => r.cwd))].slice(0, 50);
  const machineViews: MachineView[] = machines.filter((m) => !m.revoked).map((m) => ({ name: m.name, connected: connected(m.name), mode: m.mode, folders: foldersOf(m.name) }));
  const colors = Object.fromEntries(projects.map((p) => [p, PALETTE.includes(saved[p]) ? saved[p] : defaultColor(p)]));
  return { columns, projects, machines: machineViews, colors, palette: PALETTE };
}
