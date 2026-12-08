import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { launchArgs, tmuxName, cleanEnv, resumeArgs, lastModel } from "../../src/agent/launch.ts";

const home = mkdtempSync(join(tmpdir(), "home-"));
const repo = join(home, "Projects", "repo"); mkdirSync(repo, { recursive: true });
writeFileSync(join(home, "archivo.txt"), "x");
const outside = mkdtempSync(join(tmpdir(), "fuera-"));
symlinkSync(outside, join(home, "atajo"));
const SID = "0b9f6c1e-2d3a-4b5c-8d7e-9f0a1b2c3d4e";
const ok = { sessionId: SID, cwd: repo, prompt: "hola; rm -rf / \"$(x)\"", permissionMode: "default", model: "", name: "" };
const bins = { tmux: "/usr/bin/tmux", claude: "/home/x/.local/bin/claude" };

test("arma tmux + claude sin shell: el mensaje va como un solo argumento", () => {
  const r = launchArgs({ ...ok, model: "claude-opus-5-5", name: "Mi sesión", permissionMode: "acceptEdits" }, home, { ...bins, agentUrl: "http://127.0.0.1:13302" });
  assert.ok(r.ok);
  assert.equal(r.file, "/usr/bin/tmux");
  assert.deepEqual(r.args, ["new-session", "-d", "-s", "vkb-0b9f6c1e", "-c", repo, "-e", "VK_BRIDGE_AGENT_URL=http://127.0.0.1:13302", "--", "/home/x/.local/bin/claude",
    "--session-id", SID, "--permission-mode", "acceptEdits", "--model", "claude-opus-5-5", "-n", "Mi sesión", "--", "hola; rm -rf / \"$(x)\""]);
  assert.equal(tmuxName(SID), "vkb-0b9f6c1e");
});

test("sin modelo ni nombre no agrega esas opciones", () => {
  const r = launchArgs(ok, home, bins);
  assert.ok(r.ok);
  assert.deepEqual(r.args.slice(7), ["/home/x/.local/bin/claude", "--session-id", SID, "--permission-mode", "default", "--", ok.prompt]);
});

test("rechaza carpetas fuera del home, relativas, inexistentes o que no son carpetas, también por symlink", () => {
  for (const cwd of ["Projects/repo", outside, join(home, "nada"), join(home, "archivo.txt"), join(home, "atajo"), join(repo, "..", "..", "..")]) {
    const r = launchArgs({ ...ok, cwd }, home, bins);
    assert.equal(r.ok, false, cwd);
  }
});

test("rechaza modo, modelo, id y mensaje inválidos, y sin tmux o claude", () => {
  assert.deepEqual(launchArgs({ ...ok, permissionMode: "bypassPermissions" }, home, bins), { ok: false, reason: "modo de permisos inválido" });
  assert.deepEqual(launchArgs({ ...ok, model: "gpt" }, home, bins), { ok: false, reason: "modelo inválido" });
  assert.deepEqual(launchArgs({ ...ok, sessionId: "x" }, home, bins), { ok: false, reason: "id inválido" });
  assert.deepEqual(launchArgs({ ...ok, prompt: "  " }, home, bins), { ok: false, reason: "falta el primer mensaje" });
  assert.deepEqual(launchArgs(ok, home, { tmux: undefined, claude: "c" }), { ok: false, reason: "no está tmux en esta máquina" });
  assert.deepEqual(launchArgs(ok, home, { tmux: "t", claude: undefined }), { ok: false, reason: "no está claude en esta máquina" });
  assert.equal(launchArgs({ ...ok, name: "x".repeat(101) }, home, bins).ok, false);
});

test("cleanEnv saca las variables de otra sesión de Claude y suma rutas al PATH", () => {
  const e = cleanEnv({ HOME: "/h", PATH: "/usr/bin", CLAUDECODE: "1", CLAUDE_CODE_ENTRYPOINT: "claude-desktop", CLAUDE_CODE_MESSAGING_SOCKET: "/s", CLAUDE_CONFIG_DIR: "/c" }, ["/opt/homebrew/bin"]);
  assert.deepEqual(e, { HOME: "/h", PATH: "/opt/homebrew/bin:/usr/bin", CLAUDE_CONFIG_DIR: "/c" });
});

test("con systemd-run, tmux arranca en su propio scope: reiniciar el servicio del agente no lo cierra", () => {
  const r = launchArgs(ok, home, { ...bins, scope: "/usr/bin/systemd-run" });
  assert.ok(r.ok);
  assert.equal(r.file, "/usr/bin/systemd-run");
  assert.deepEqual(r.args.slice(0, 6), ["--user", "--scope", "--quiet", "--collect", "--", "/usr/bin/tmux"]);
  assert.deepEqual(r.args.slice(6, 10), ["new-session", "-d", "-s", "vkb-0b9f6c1e"]);
});

test("los modelos son los de la plataforma, con su versión; un alias viejo ya no se acepta", async () => {
  const { MODEL_OPTIONS, MODELS } = await import("../../src/agent/launch.ts");
  assert.deepEqual(MODEL_OPTIONS.map((m: any) => m.label), ["Por defecto", "Fable 5.2", "Opus 5.5", "Sonnet 5.5", "Haiku 5.5"]);
  assert.deepEqual(MODELS, ["", "claude-fable-5-2", "claude-opus-5-5", "claude-sonnet-5-5", "claude-haiku-5-5"]);
  assert.deepEqual(launchArgs({ ...ok, model: "opus" }, home, bins), { ok: false, reason: "modelo inválido" });
});

test("bifurcar: retoma la conversación original como copia con el id nuevo; un id raro se rechaza", () => {
  const FROM = "11111111-2222-4333-8444-555555555555";
  const r = launchArgs({ ...ok, forkFrom: FROM }, home, bins);
  assert.ok(r.ok);
  assert.deepEqual(r.args.slice(7), ["/home/x/.local/bin/claude", "--resume", FROM, "--fork-session", "--session-id", SID, "--permission-mode", "default", "--", ok.prompt]);
  assert.deepEqual(launchArgs({ ...ok, forkFrom: "../x" }, home, bins), { ok: false, reason: "id inválido" });
});

test("resumeArgs: retoma la misma sesión en tmux, con el modelo y el agente", () => {
  const r = resumeArgs({ sessionId: SID, cwd: repo, prompt: "seguí; rm -rf /", model: "claude-opus-5-5" }, home, { ...bins, agentUrl: "http://127.0.0.1:13302" });
  assert.ok(r.ok);
  assert.equal(r.tmux, "vkb-0b9f6c1e");
  assert.deepEqual(r.args, ["new-session", "-d", "-s", "vkb-0b9f6c1e", "-c", repo, "-e", "VK_BRIDGE_AGENT_URL=http://127.0.0.1:13302", "--", "/home/x/.local/bin/claude",
    "--resume", SID, "--permission-mode", "default", "--model", "claude-opus-5-5", "--", "seguí; rm -rf /"]);
});

test("resumeArgs: con otra cuenta pasa CLAUDE_CONFIG_DIR; sin modelo no agrega --model; con scope envuelve", () => {
  const r = resumeArgs({ sessionId: SID, cwd: repo, prompt: "hola", configDir: "/home/x/.claude-personal" }, home, bins);
  assert.ok(r.ok);
  assert.deepEqual(r.args.slice(6, 8), ["-e", "CLAUDE_CONFIG_DIR=/home/x/.claude-personal"]);
  assert.ok(!r.args.includes("--model"));
  const s = resumeArgs({ sessionId: SID, cwd: repo, prompt: "hola" }, home, { ...bins, scope: "/usr/bin/systemd-run" });
  assert.ok(s.ok);
  assert.equal(s.file, "/usr/bin/systemd-run");
  assert.deepEqual(s.args.slice(0, 6), ["--user", "--scope", "--quiet", "--collect", "--", "/usr/bin/tmux"]);
});

test("resumeArgs rechaza id, carpeta y mensaje inválidos con los motivos de launchArgs", () => {
  assert.deepEqual(resumeArgs({ sessionId: "x", cwd: repo, prompt: "hola" }, home, bins), { ok: false, reason: "id inválido" });
  assert.equal(resumeArgs({ sessionId: SID, cwd: outside, prompt: "hola" }, home, bins).ok, false);
  assert.deepEqual(resumeArgs({ sessionId: SID, cwd: repo, prompt: "  " }, home, bins), { ok: false, reason: "falta el primer mensaje" });
  assert.deepEqual(resumeArgs({ sessionId: SID, cwd: repo, prompt: "hola" }, home, { claude: bins.claude }), { ok: false, reason: "no está tmux en esta máquina" });
});

test("lastModel: el modelo del último mensaje del asistente, solo si es uno de la lista", () => {
  const a = (model: string) => JSON.stringify({ type: "assistant", message: { model } });
  assert.equal(lastModel([a("claude-haiku-5-5"), a("claude-opus-5-5"), JSON.stringify({ type: "user", message: {} })]), "claude-opus-5-5");
  assert.equal(lastModel([a("claude-opus-5-5"), a("<synthetic>")]), undefined);
  assert.equal(lastModel(["no es json", ""]), undefined);
});
