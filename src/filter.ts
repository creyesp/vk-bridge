import type { HookEvent } from "./types.ts";

const INTERACTIVE_CLAUDE = new Set(["cli", "claude-desktop"]);

/** Solo sesiones interactivas: Claude en terminal o app, Codex abierto en terminal. */
export function shouldTrack(e: HookEvent): boolean {
  if (e.env.ignore === "1") return false;
  // Con varios usuarios en la máquina, cada uno tiene su agente: lo de otro usuario no entra.
  if (e.env.uid && typeof process.getuid === "function" && e.env.uid !== String(process.getuid())) return false;
  if (e.agent_id) return false;
  if (e.cwd.includes("/vibe-kanban/worktrees/")) return false;
  if (e.agent === "claude") return INTERACTIVE_CLAUDE.has(e.env.entrypoint ?? "");
  return e.env.claudecode !== "1" && e.env.codexExec !== "1";
}
