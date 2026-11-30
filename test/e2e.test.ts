import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const SRC = join(dirname(fileURLToPath(import.meta.url)), "../src");
const sleep = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
const until = async (f: () => Promise<boolean>, ms = 5000) => { const t = Date.now(); while (!(await f())) { if (Date.now() - t > ms) throw new Error("timeout"); await sleep(50); } };

test("punta a punta: hook → agente → centro → tablero, y un mensaje de vuelta", async () => {
  const hubDir = mkdtempSync(join(tmpdir(), "vke-hub-")), agentDir = mkdtempSync(join(tmpdir(), "vke-ag-"));
  const hubPort = 20000 + Math.floor(Math.random() * 20000), agentPort = hubPort + 1;
  const tok = spawnSync(process.execPath, [join(SRC, "hub/cli.ts"), "add-machine", "mac"], { encoding: "utf8", env: { ...process.env, VK_BRIDGE_HUB_DIR: hubDir } })
    .stdout.match(/vkm_[A-Za-z0-9_-]+/)![0];
  writeFileSync(join(agentDir, "agent-token"), tok, { mode: 0o600 });
  writeFileSync(join(agentDir, "agent.json"), JSON.stringify({ machine: "mac", hubUrl: `http://127.0.0.1:${hubPort}`, mode: "present" }));
  const procs: ChildProcess[] = [
    spawn(process.execPath, [join(SRC, "hub/main.ts")], { env: { ...process.env, VK_BRIDGE_HUB_DIR: hubDir, VK_BRIDGE_HUB_PORT: String(hubPort), VK_BRIDGE_ALLOWED_USERS: "yo@x.com" }, stdio: "ignore" }),
    spawn(process.execPath, [join(SRC, "agent/main.ts")], { env: { ...process.env, VK_BRIDGE_AGENT_DIR: agentDir, VK_BRIDGE_AGENT_PORT: String(agentPort) }, stdio: "ignore" }),
  ];
  const board = async () => (await fetch(`http://127.0.0.1:${hubPort}/api/board`, { headers: { "tailscale-user-login": "yo@x.com" } })).json();
  try {
    await until(async () => { try { return (await board()).machines?.[0]?.connected === true; } catch { return false; } });
    const ev = { agent: "claude", hook_event_name: "UserPromptSubmit", session_id: "E2E", cwd: "/tmp", prompt: "hola desde la prueba", env: { entrypoint: "cli" } };
    const r = await fetch(`http://127.0.0.1:${agentPort}/events`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(ev) });
    assert.equal(r.status, 202);
    await until(async () => (await board()).columns[0].cards.some((c: any) => c.sessionId === "E2E"));
    const card = (await board()).columns[0].cards.find((c: any) => c.sessionId === "E2E");
    assert.equal(card.machine, "mac");
    // Sin socket no acepta mensajes: el centro lo sabe sin ver el socket.
    assert.equal(card.canMessage, false);
    // El mensaje viaja centro → agente → y vuelve el motivo del agente.
    const m = await fetch(`http://127.0.0.1:${hubPort}/api/sessions/mac/E2E/message`, {
      method: "POST", headers: { "content-type": "application/json", "tailscale-user-login": "yo@x.com" }, body: JSON.stringify({ text: "hola" }) });
    assert.deepEqual(await m.json(), { ok: false, reason: "la sesión no acepta mensajes" });
  } finally { for (const p of procs) p.kill(); }
});
