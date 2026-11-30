import { appendFileSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { State } from "../state.ts";
import { resolveProjectName, realGit } from "../project.ts";
import { deliverMessage } from "../deliver.ts";
import { publicOf } from "../public-session.ts";
import type { HandlerDeps } from "../handler.ts";
import { PendingRegistry } from "./pending.ts";
import { startAgentServer, deliverToSession } from "./server.ts";
import { HubLink, type HubCommand, type CommandResult } from "./link.ts";
import { loadAgentConfig, saveAgentConfig, readAgentToken } from "./config.ts";

/** Arranque del agente de esta máquina: node src/agent/main.ts */
const dir = process.env.VK_BRIDGE_AGENT_DIR ?? join(dirname(fileURLToPath(import.meta.url)), "../..");
mkdirSync(join(dir, "logs"), { recursive: true });
const log = (m: string) => appendFileSync(join(dir, "logs", "agent.log"), `${new Date().toISOString()} ${m}\n`);
let config = loadAgentConfig(dir);
const state = State.load(join(dir, "state.json"), { resolveProjectName: (cwd) => resolveProjectName(cwd) });
const deps: HandlerDeps = {
  state, resolveProjectName: (cwd) => resolveProjectName(cwd),
  branchOf: (cwd) => realGit(["rev-parse", "--abbrev-ref", "HEAD"], cwd) ?? undefined,
};
const pending = new PendingRegistry();
const sessionsNow = () => state.all().map((r) => publicOf({ ...r, pending: pending.current(r.sessionId) }));

const handle = async (c: HubCommand): Promise<CommandResult> => {
  if (c.type === "message") return deliverToSession(state, c.sessionId, c.text, deliverMessage, () => new Date());
  if (c.type === "decision") return pending.resolve(c.requestId, c.decision) === "ok" ? { ok: true } : { ok: false, reason: "el pedido ya no está" };
  if (c.type === "set-mode") { config = { ...config, mode: c.mode }; saveAgentConfig(dir, config); log(`modo: ${c.mode}`); return { ok: true }; }
  return { ok: false, reason: "pedido desconocido" };
};

const token = readAgentToken(dir);
const link = config.hubUrl && token
  ? new HubLink({ hubUrl: config.hubUrl, token, machine: config.machine, snapshot: () => ({ mode: config.mode, sessions: sessionsNow() }), handle, log })
  : undefined;

const s = await startAgentServer({
  port: Number(process.env.VK_BRIDGE_AGENT_PORT ?? 13302), state, deps, pending,
  getMode: () => config.mode, waitAwayMs: Number(process.env.VK_BRIDGE_WAIT_AWAY ?? 540) * 1000,
  onChange: (x) => link?.push(x), hubConnected: () => !!link?.isConnected(), log,
});
log(`agente «${config.machine}» escuchando en http://${s.address.address}:${s.address.port}${link ? ` · centro ${config.hubUrl}` : " · sin centro (falta agent join)"}`);
link?.start();
const stop = async () => { link?.stop(); await s.close(); process.exit(0); };
process.on("SIGTERM", stop);
process.on("SIGINT", stop);
