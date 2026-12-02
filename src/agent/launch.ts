import { existsSync, realpathSync, statSync } from "node:fs";
import { isAbsolute, sep } from "node:path";

/** Lo que se le puede pedir desde el tablero: listas cerradas, nunca «saltar permisos». */
export const PERMISSION_MODES = ["default", "acceptEdits", "plan", "auto"];
/** Los modelos de la plataforma, por su nombre completo para que la versión quede fija. Se actualiza acá cuando sale uno nuevo. */
export const MODEL_OPTIONS = [
  { id: "", label: "Por defecto" },
  { id: "claude-fable-5-2", label: "Fable 5.2" },
  { id: "claude-opus-5-5", label: "Opus 5.5" },
  { id: "claude-sonnet-5-5", label: "Sonnet 5.5" },
  { id: "claude-haiku-5-5", label: "Haiku 5.5" },
];
export const MODELS = MODEL_OPTIONS.map((m) => m.id);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export const PROMPT_MAX = 20_000;

/** `forkFrom`: retoma esa conversación como copia, con el id nuevo (bifurcar desde el tablero). */
export type LaunchRequest = { sessionId: string; cwd: string; prompt: string; permissionMode: string; model: string; name: string; forkFrom?: string };
export type LaunchArgs = { ok: true; file: string; args: string[]; tmux: string } | { ok: false; reason: string };

export const tmuxName = (sessionId: string) => `vkb-${sessionId.slice(0, 8)}`;

/** Valida el pedido y arma el comando: tmux en segundo plano corriendo claude. Sin shell: cada valor es un argumento. */
export function launchArgs(r: LaunchRequest, home: string, bins: { tmux?: string; claude?: string; agentUrl?: string; scope?: string }): LaunchArgs {
  if (!UUID.test(String(r.sessionId))) return { ok: false, reason: "id inválido" };
  if (r.forkFrom !== undefined && !UUID.test(String(r.forkFrom))) return { ok: false, reason: "id inválido" };
  if (!PERMISSION_MODES.includes(r.permissionMode)) return { ok: false, reason: "modo de permisos inválido" };
  if (!MODELS.includes(r.model ?? "")) return { ok: false, reason: "modelo inválido" };
  const prompt = String(r.prompt ?? "").trim();
  if (!prompt) return { ok: false, reason: "falta el primer mensaje" };
  if (prompt.length > PROMPT_MAX) return { ok: false, reason: "el mensaje es demasiado largo" };
  const name = String(r.name ?? "").trim();
  if (name.length > 100) return { ok: false, reason: "el nombre es demasiado largo" };
  if (typeof r.cwd !== "string" || !isAbsolute(r.cwd) || !existsSync(r.cwd)) return { ok: false, reason: "la carpeta no existe" };
  let real: string; let realHome: string;
  try { real = realpathSync(r.cwd); realHome = realpathSync(home); } catch { return { ok: false, reason: "la carpeta no existe" }; }
  if (real !== realHome && !real.startsWith(realHome + sep)) return { ok: false, reason: "la carpeta tiene que estar dentro del home" };
  if (!statSync(real).isDirectory()) return { ok: false, reason: "no es una carpeta" };
  if (!bins.tmux) return { ok: false, reason: "no está tmux en esta máquina" };
  if (!bins.claude) return { ok: false, reason: "no está claude en esta máquina" };
  const t = tmuxName(r.sessionId);
  // Los hooks de la sesión le hablan al agente que la creó.
  const env = bins.agentUrl ? ["-e", `VK_BRIDGE_AGENT_URL=${bins.agentUrl}`] : [];
  const args = ["new-session", "-d", "-s", t, "-c", r.cwd, ...env, "--", bins.claude, ...(r.forkFrom ? ["--resume", r.forkFrom, "--fork-session"] : []), "--session-id", r.sessionId, "--permission-mode", r.permissionMode];
  if (r.model) args.push("--model", r.model);
  if (name) args.push("-n", name);
  args.push(prompt);
  // En Linux, tmux arrancado por el servicio queda dentro de él y systemd lo cierra al reiniciar el agente.
  // systemd-run --scope lo pone en un scope propio, así la sesión sobrevive a una actualización.
  if (bins.scope) return { ok: true, file: bins.scope, args: ["--user", "--scope", "--quiet", "--collect", "--", bins.tmux, ...args], tmux: t };
  return { ok: true, file: bins.tmux, args, tmux: t };
}

/** El primero que existe: el servicio no siempre tiene el PATH de la terminal. */
export function findBin(candidates: string[]): string | undefined {
  return candidates.find((p) => existsSync(p));
}

/** El entorno para la sesión nueva: sin las variables de otra sesión de Claude (socket, token, entrypoint). */
export function cleanEnv(env: Record<string, string | undefined>, extraPath: string[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(env)) if (v !== undefined && !/^(CLAUDE_CODE_|CLAUDECODE$|CLAUDE_AGENT_SDK|MCP_|VK_BRIDGE_IGNORE$)/.test(k)) out[k] = v;
  out.PATH = [...extraPath, env.PATH ?? "/usr/bin:/bin"].join(":");
  return out;
}
