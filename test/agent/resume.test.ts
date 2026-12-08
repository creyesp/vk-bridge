import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, utimesSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { State } from "../../src/state.ts";
import { resumeSession } from "../../src/agent/resume.ts";
import { deliverToSession } from "../../src/agent/server.ts";
import { MessageQueue } from "../../src/agent/queue.ts";

const SID = "0b9f6c1e-2d3a-4b5c-8d7e-9f0a1b2c3d4e";
const now = () => new Date("2026-12-07T12:00:00Z");

function setup(o: { ps?: string | null; launchErr?: string | null; account?: string; transcript?: boolean; alive?: boolean; mtimeAgoMs?: number } = {}) {
  const home = mkdtempSync(join(tmpdir(), "home-"));
  const repo = join(home, "repo"); mkdirSync(repo);
  const acct = join(home, o.account ?? ".claude", "projects", "x"); mkdirSync(acct, { recursive: true });
  const tp = join(acct, `${SID}.jsonl`);
  if (o.transcript !== false) {
    writeFileSync(tp, [JSON.stringify({ type: "assistant", message: { model: "claude-sonnet-5-5" } })].join("\n") + "\n");
    const t = (now().getTime() - (o.mtimeAgoMs ?? 10 * 60_000)) / 1000; utimesSync(tp, t, t);
  }
  const state = State.load(join(home, "state.json"));
  state.set(SID, { sessionId: SID, agent: "claude", cwd: repo, project: "x", title: "t", titleGeneric: false, status: "Done", ended: true, endedAt: "2026-12-07T10:00:00Z",
    updatedAt: "2026-12-07T10:00:00Z", createdAt: "2026-12-07T09:00:00Z", archived: false, engaged: true, messages: [], tmux: "vkb-0b9f6c1e", transcriptPath: tp });
  const launched: { file: string; args: string[] }[] = [];
  const deps = {
    home, now, bins: { tmux: "/usr/bin/tmux", claude: "/bin/claude", agentUrl: "http://127.0.0.1:13302" },
    ps: async () => { if (o.ps === null) throw new Error("ps falló"); return o.ps ?? "  1 /sbin/launchd\n"; },
    alive: async () => o.alive ?? true, sleep: async () => {},
    launch: async (file: string, args: string[]) => { launched.push({ file, args }); return o.launchErr ?? null; },
  };
  return { state, deps, launched, repo, home };
}

test("retoma en tmux con el último modelo, y la sesión deja de estar cerrada", async () => {
  const { state, deps, launched } = setup();
  assert.deepEqual(await resumeSession(state, SID, "seguí", deps), { ok: true });
  assert.equal(launched.length, 1);
  assert.ok(launched[0].args.includes("--resume"));
  assert.deepEqual(launched[0].args.slice(launched[0].args.indexOf("--model"), launched[0].args.indexOf("--model") + 2), ["--model", "claude-sonnet-5-5"]);
  const r = state.get(SID)!;
  assert.equal(r.ended, false); assert.equal(r.tmux, "vkb-0b9f6c1e");
  assert.deepEqual([r.messages.at(-1)!.text, r.messages.at(-1)!.ok], ["seguí", true]);
});

test("con otra cuenta pasa su carpeta de configuración", async () => {
  const { state, deps, launched, home } = setup({ account: ".claude-personal" });
  await resumeSession(state, SID, "hola", deps);
  assert.ok(launched[0].args.includes(`CLAUDE_CONFIG_DIR=${join(home, ".claude-personal")}`));
});

test("si un proceso de claude sigue con ese id, no lanza nada", async () => {
  const { state, deps, launched } = setup({ ps: `  42 /home/x/.local/bin/claude --resume ${SID}\n` });
  assert.deepEqual(await resumeSession(state, SID, "hola", deps), { ok: false, reason: "la sesión sigue abierta en otro lado" });
  assert.equal(launched.length, 0);
});

test("sin transcript no se retoma", async () => {
  const { state, deps, launched } = setup({ transcript: false });
  assert.deepEqual(await resumeSession(state, SID, "hola", deps), { ok: false, reason: "no está la conversación de esta sesión" });
  assert.equal(launched.length, 0);
});

test("si tmux falla, queda el error y la sesión sigue cerrada", async () => {
  const { state, deps } = setup({ launchErr: "duplicate session" });
  const r = await resumeSession(state, SID, "hola", deps);
  assert.equal(r.ok, false);
  assert.equal(state.get(SID)!.ended, true);
  assert.equal(state.get(SID)!.messages.at(-1)!.ok, false);
});

test("deliverToSession: tmux de vk muerto va a retomar, no al socket", async () => {
  const { state, deps, launched } = setup();
  const run = async (_f: string, args: string[]) => ({ code: args[0] === "has-session" ? 1 : 0, stdout: "" });
  const q = new MessageQueue({ state, pending: { count: () => 0 }, run, tmuxBin: "tmux", now, onChange: () => {} });
  const sock = async () => { throw new Error("no debería usar el socket"); };
  assert.deepEqual(await deliverToSession(state, SID, "seguí", sock as any, now, undefined, q, (id, t) => resumeSession(state, id, t, deps)), { ok: true });
  assert.equal(launched.length, 1);
});

test("si claude se cierra enseguida después de retomar, queda el error y la sesión sigue cerrada", async () => {
  const { state, deps } = setup({ alive: false });
  const r = await resumeSession(state, SID, "hola", deps);
  assert.deepEqual(r, { ok: false, reason: "no se pudo retomar: Claude se cerró al arrancar" });
  assert.equal(state.get(SID)!.ended, true);
  assert.equal(state.get(SID)!.messages.at(-1)!.ok, false);
});

test("con -r <id> en otro proceso, tampoco retoma", async () => {
  const { state, deps, launched } = setup({ ps: `  42 /home/x/.local/bin/claude -r ${SID}\n` });
  assert.deepEqual(await resumeSession(state, SID, "hola", deps), { ok: false, reason: "la sesión sigue abierta en otro lado" });
  assert.equal(launched.length, 0);
});

test("si el transcript cambió hace menos de 2 minutos, no retoma (puede estar abierta con -c o el selector)", async () => {
  const { state, deps, launched } = setup({ mtimeAgoMs: 30_000 });
  assert.deepEqual(await resumeSession(state, SID, "hola", deps), { ok: false, reason: "la sesión sigue abierta en otro lado" });
  assert.equal(launched.length, 0);
});

test("si ps falla, no retoma", async () => {
  const { state, deps, launched } = setup({ ps: null });
  assert.deepEqual(await resumeSession(state, SID, "hola", deps), { ok: false, reason: "no se pudo ver si la sesión sigue abierta" });
  assert.equal(launched.length, 0);
});
