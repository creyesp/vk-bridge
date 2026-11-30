import type { SessionRecord, SentMessage } from "./state.ts";
import type { Agent } from "./types.ts";

export type Card = {
  sessionId: string; agent: Agent; origin?: "terminal" | "app"; project: string; title: string; branch?: string;
  updatedAt: string; lastMessage?: string; error?: string; resume: string; canMessage: boolean; messages: SentMessage[];
};
export type Column = { key: "working" | "yours" | "done"; label: string; cards: Card[] };

const DAY = 24 * 3600e3;
const shq = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;

export function resumeCommand(r: Pick<SessionRecord, "agent" | "cwd" | "sessionId">): string {
  return `cd ${shq(r.cwd)} && ${r.agent === "claude" ? "claude --resume" : "codex resume"} ${r.sessionId}`;
}

export function canMessage(r: SessionRecord): boolean {
  return r.agent === "claude" && !r.ended && r.status !== "Done" && !!r.socket;
}

function toCard(r: SessionRecord): Card {
  return {
    sessionId: r.sessionId, agent: r.agent, origin: r.origin, project: r.project, title: r.title, branch: r.branch,
    updatedAt: r.updatedAt, lastMessage: r.lastMessage, error: r.error, resume: resumeCommand(r),
    canMessage: canMessage(r), messages: r.messages,
  };
}

/** Arma el tablero: columnas, filtros, ventana de 24 h para terminadas y lista de proyectos. */
export function boardView(records: SessionRecord[], now: Date, f: { project?: string; agent?: string }) {
  const visible = records.filter((r) => r.engaged && !r.archived && (r.status !== "Done" || now.getTime() - Date.parse(r.updatedAt) < DAY));
  const projects = [...new Set(visible.map((r) => r.project))].sort((a, b) => a.localeCompare(b));
  const shown = visible.filter((r) => (!f.project || r.project === f.project) && (!f.agent || r.agent === f.agent));
  const byStatus = (s: SessionRecord["status"]) =>
    shown.filter((r) => r.status === s).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).map(toCard);
  const columns: Column[] = [
    { key: "working", label: "Trabajando", cards: byStatus("In progress") },
    { key: "yours", label: "Te toca", cards: byStatus("In review") },
    { key: "done", label: "Terminadas", cards: byStatus("Done") },
  ];
  return { columns, projects };
}
