import { existsSync, readFileSync, writeFileSync, chmodSync } from "node:fs";
import { hostname } from "node:os";
import { join } from "node:path";
import type { MachineMode } from "../types.ts";

export type AgentConfig = { machine: string; hubUrl?: string; mode: MachineMode };

export function loadAgentConfig(dir: string): AgentConfig {
  const def: AgentConfig = { machine: hostname().split(".")[0], mode: "present" };
  const p = join(dir, "agent.json");
  if (!existsSync(p)) return def;
  try {
    const raw = JSON.parse(readFileSync(p, "utf8"));
    return { machine: typeof raw.machine === "string" && raw.machine ? raw.machine : def.machine,
      hubUrl: typeof raw.hubUrl === "string" ? raw.hubUrl : undefined, mode: raw.mode === "away" ? "away" : "present" };
  } catch { return def; }
}

export function saveAgentConfig(dir: string, c: AgentConfig): void {
  const p = join(dir, "agent.json");
  writeFileSync(p, JSON.stringify(c, null, 2), { mode: 0o600 });
  chmodSync(p, 0o600);
}

export function readAgentToken(dir: string): string | undefined {
  const p = join(dir, "agent-token");
  if (!existsSync(p)) return undefined;
  const t = readFileSync(p, "utf8").trim();
  return t || undefined;
}

/**
 * El puerto del agente: VK_BRIDGE_AGENT_PORT, o el archivo `agent-port` del clon (uno por usuario cuando
 * varios usuarios de la misma máquina tienen su agente), o 13302. Los hooks y `vk-bridge` leen el mismo archivo.
 */
export function agentPort(dir: string, env: Record<string, string | undefined>): number {
  const ok = (v: unknown) => { const n = Number(String(v ?? "").trim()); return Number.isInteger(n) && n > 1024 && n < 65536 ? n : undefined; };
  const fromEnv = ok(env.VK_BRIDGE_AGENT_PORT);
  if (fromEnv) return fromEnv;
  const p = join(dir, "agent-port");
  return (existsSync(p) && ok(readFileSync(p, "utf8"))) || 13302;
}
