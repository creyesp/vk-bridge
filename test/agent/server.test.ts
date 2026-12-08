import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import http from "node:http";
import { startAgentServer, deliverToSession } from "../../src/agent/server.ts";
import { PendingRegistry } from "../../src/agent/pending.ts";
import { State } from "../../src/state.ts";
import { VerifiedMessages } from "../../src/agent/verified.ts";
import type { MachineMode } from "../../src/types.ts";
import type { PublicSession } from "../../src/public-session.ts";

const J = { "content-type": "application/json" };
const ENV = { entrypoint: "cli", messagingSocket: "/tmp/s.sock", messagingToken: "tok" };
const sleep = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
/** Espera una condición en lugar de un tiempo fijo: con la máquina ocupada, 30 ms no alcanzan. */
const until = async (f: () => boolean, ms = 2000) => { const t = Date.now(); while (!f()) { if (Date.now() - t > ms) throw new Error("timeout esperando la condición"); await sleep(5); } };

async function boot(o: { mode?: MachineMode; waitAwayMs?: number; hubConnected?: boolean; verified?: VerifiedMessages } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "vka-"));
  const state = State.load(join(dir, "state.json"));
  const pending = new PendingRegistry();
  const changes: PublicSession[] = [];
  let mode: MachineMode = o.mode ?? "present";
  const s = await startAgentServer({
    port: 0, state, pending, verified: o.verified, getMode: () => mode, waitAwayMs: o.waitAwayMs ?? 5000, hubConnected: () => o.hubConnected ?? true,
    deps: { state, branchOf: () => "main", resolveProjectName: () => "repo" },
    onChange: (x) => changes.push(x),
  });
  const base = `http://127.0.0.1:${s.address.port}`;
  const post = (path: string, body: object, headers: Record<string, string> = {}) =>
    fetch(`${base}${path}`, { method: "POST", headers: { ...J, ...headers }, body: JSON.stringify(body) });
  const ev = (o: object) => post("/events", { agent: "claude", session_id: "S1", cwd: "/x", env: ENV, ...o });
  const decision = (o: object, init: RequestInit = {}) =>
    fetch(`${base}/decision`, { method: "POST", headers: J, body: JSON.stringify({ agent: "claude", session_id: "S1", cwd: "/x", env: ENV, ...o }), ...init });
  return { s, base, state, pending, changes, post, ev, decision, setMode: (m: MachineMode) => (mode = m) };
}

const PERM = { hook_event_name: "PermissionRequest", tool_name: "Bash", tool_input: { command: "touch a.txt" } };
const ASK = { hook_event_name: "PreToolUse", tool_name: "AskUserQuestion", tool_input: { questions: [{ question: "¿A o B?", multiSelect: false, options: [{ label: "A" }, { label: "B" }] }] } };

test("/events registra la sesión y avisa el cambio sin token ni socket", async () => {
  const a = await boot();
  try {
    assert.equal((await a.ev({ hook_event_name: "UserPromptSubmit", prompt: "hola" })).status, 202);
    await until(() => a.state.get("S1")?.token === "tok");
    assert.equal(a.state.get("S1")!.token, "tok");
    const last = a.changes.at(-1)!;
    assert.equal(last.sessionId, "S1");
    assert.ok(!JSON.stringify(last).includes("tok"));
    assert.ok(!JSON.stringify(last).includes("s.sock"));
  } finally { await a.s.close(); }
});

test("el agente ya no sirve tablero ni API", async () => {
  const a = await boot();
  try {
    assert.equal((await fetch(`${a.base}/`)).status, 404);
    assert.equal((await fetch(`${a.base}/api/board`)).status, 404);
    assert.equal((await fetch(`${a.base}/health`)).status, 200);
  } finally { await a.s.close(); }
});

test("/decision con Origin → 403; Host ajeno → 403", async () => {
  const a = await boot();
  try {
    assert.equal((await a.decision(PERM, { headers: { ...J, origin: "http://evil" } })).status, 403);
    const code = await new Promise<number>((ok) => http.get({ host: "127.0.0.1", port: a.s.address.port, path: "/health", headers: { host: "evil.com" } }, (r) => { r.resume(); ok(r.statusCode!); }));
    assert.equal(code, 403);
  } finally { await a.s.close(); }
});

test("permiso en present espera con botones y la decisión vuelve como JSON del hook", async () => {
  const a = await boot({ mode: "present" });
  try {
    await a.ev({ hook_event_name: "UserPromptSubmit", prompt: "hola" });
    const resP = a.decision(PERM);
    await until(() => !!a.pending.current("S1"));
    const p = a.pending.current("S1")!;
    assert.equal(p.kind, "permission");
    assert.equal(p.actionable, true);
    assert.equal(a.changes.at(-1)!.pending?.requestId, p.requestId);
    a.pending.resolve(p.requestId, { kind: "permission", behavior: "allow" });
    const res = await resP;
    assert.equal(res.status, 200);
    assert.equal((await res.json()).hookSpecificOutput.decision.behavior, "allow");
    await until(() => a.changes.at(-1)?.pending === undefined);
    assert.equal(a.changes.at(-1)!.pending, undefined);
  } finally { await a.s.close(); }
});

test("permiso sin respuesta vence con 204", async () => {
  const a = await boot({ waitAwayMs: 50 });
  try {
    const res = await a.decision(PERM);
    assert.equal(res.status, 204);
    assert.equal(a.pending.current("S1"), undefined);
  } finally { await a.s.close(); }
});

test("pregunta en present no espera: 204 y queda visible sin botones", async () => {
  const a = await boot({ mode: "present" });
  try {
    const t0 = Date.now();
    const res = await a.decision(ASK);
    assert.equal(res.status, 204);
    assert.ok(Date.now() - t0 < 500);
    assert.equal(a.pending.current("S1")?.actionable, false);
    await a.ev({ hook_event_name: "Stop" });
    await until(() => a.pending.current("S1") === undefined);
    assert.equal(a.pending.current("S1"), undefined);
  } finally { await a.s.close(); }
});

test("pregunta en away espera y devuelve answers", async () => {
  const a = await boot({ mode: "away" });
  try {
    const resP = a.decision(ASK);
    await until(() => !!a.pending.current("S1"));
    const p = a.pending.current("S1")!;
    assert.equal(p.actionable, true);
    a.pending.resolve(p.requestId, { kind: "question", answers: { "¿A o B?": "B" } });
    const out = await (await resP).json();
    assert.deepEqual(out.hookSpecificOutput.updatedInput.answers, { "¿A o B?": "B" });
  } finally { await a.s.close(); }
});

test("PermissionRequest de AskUserQuestion → 204 sin pedido", async () => {
  const a = await boot({ mode: "away" });
  try {
    const res = await a.decision({ hook_event_name: "PermissionRequest", tool_name: "AskUserQuestion", tool_input: {} });
    assert.equal(res.status, 204);
    assert.equal(a.pending.current("S1"), undefined);
  } finally { await a.s.close(); }
});

test("si el hook corta la conexión, el pedido se borra", async () => {
  const a = await boot();
  try {
    const ctl = new AbortController();
    const resP = a.decision(PERM, { signal: ctl.signal }).catch(() => null);
    await until(() => !!a.pending.current("S1"));
    assert.ok(a.pending.current("S1"));
    ctl.abort();
    await resP;
    await until(() => a.pending.current("S1") === undefined && a.changes.at(-1)?.pending === undefined);
    assert.equal(a.pending.current("S1"), undefined);
    assert.equal(a.changes.at(-1)!.pending, undefined);
  } finally { await a.s.close(); }
});

test("un PostToolUse no corta un permiso cuyo hook sigue esperando (otro pedido en paralelo de la misma herramienta)", async () => {
  const a = await boot();
  try {
    const p1 = a.decision(PERM); await until(() => a.pending.count("S1") === 1);
    const p2 = a.decision(PERM); await until(() => a.pending.count("S1") === 2);
    assert.equal(a.pending.count("S1"), 2);
    const first = a.pending.current("S1")!;
    a.pending.resolve(first.requestId, { kind: "permission", behavior: "allow" });
    assert.equal((await p1).status, 200);
    await a.ev({ hook_event_name: "PostToolUse", tool_name: "Bash" });
    await sleep(30);
    assert.equal(a.pending.count("S1"), 1);
    assert.equal(a.changes.at(-1)!.pending!.requestId, a.pending.current("S1")!.requestId);
    assert.equal(a.changes.at(-1)!.pendingCount, 1);
    a.pending.clear("S1");
    assert.equal((await p2).status, 204);
  } finally { await a.s.close(); }
});

test("un PostToolUse borra la pregunta que solo se mostraba (sin espera)", async () => {
  const a = await boot();
  try {
    assert.equal((await a.decision(ASK)).status, 204);
    assert.ok(a.pending.current("S1"));
    await a.ev({ hook_event_name: "PostToolUse", tool_name: "AskUserQuestion" });
    assert.equal(a.pending.current("S1"), undefined);
  } finally { await a.s.close(); }
});

test("sesión que no se sigue (claude -p) → 204 sin pedido", async () => {
  const a = await boot();
  try {
    const res = await a.decision({ ...PERM, env: { entrypoint: "sdk-ts" } });
    assert.equal(res.status, 204);
    assert.equal(a.pending.current("S1"), undefined);
  } finally { await a.s.close(); }
});

test("deliverToSession entrega, guarda los últimos 5 y marca cerrada", async () => {
  const dir = mkdtempSync(join(tmpdir(), "vkd-"));
  const state = State.load(join(dir, "state.json"));
  const now = () => new Date("2026-11-30T12:00:00Z");
  state.set("S1", { sessionId: "S1", agent: "claude", cwd: "/x", project: "x", title: "t", titleGeneric: false, status: "In review",
    socket: "/tmp/s.sock", token: "tok", ended: false, updatedAt: "2026-11-30T11:00:00Z", createdAt: "2026-11-30T11:00:00Z", archived: false, engaged: true, messages: [] });
  const sent: string[] = [];
  const ok = async (_s: string, _t: string, text: string) => { sent.push(text); return { ok: true as const }; };
  for (let i = 0; i < 6; i++) assert.deepEqual(await deliverToSession(state, "S1", `m${i}`, ok, now), { ok: true });
  assert.equal(state.get("S1")!.messages.length, 5);
  assert.deepEqual(await deliverToSession(state, "NOPE", "x", ok, now), { ok: false, reason: "sesión inexistente" });
  assert.deepEqual(await deliverToSession(state, "S1", "", ok, now), { ok: false, reason: "mensaje vacío o demasiado largo" });
  const closed = async () => ({ ok: false as const, reason: "sesión cerrada" });
  await deliverToSession(state, "S1", "hola", closed, now);
  assert.equal(state.get("S1")!.ended, true);
  assert.deepEqual(await deliverToSession(state, "S1", "hola", ok, now), { ok: false, reason: "la sesión no acepta mensajes" });
});

test("I2: sin conexión con el centro, el hook sale enseguida sin decisión", async () => {
  const a = await boot({ mode: "away", hubConnected: false });
  try {
    const t0 = Date.now();
    assert.equal((await a.decision(ASK)).status, 204);
    assert.equal((await a.decision(PERM)).status, 204);
    assert.ok(Date.now() - t0 < 500);
    assert.equal(a.pending.current("S1"), undefined);
  } finally { await a.s.close(); }
});

test("I3: un PostToolUse de otra herramienta o de un subagente no borra el permiso que espera", async () => {
  const a = await boot();
  try {
    const resP = a.decision(PERM);
    await until(() => !!a.pending.current("S1"));
    await a.ev({ hook_event_name: "PostToolUse", tool_name: "Read" });
    await a.ev({ hook_event_name: "PostToolUse", tool_name: "Bash", agent_id: "sub-1" });
    await a.ev({ hook_event_name: "Stop", agent_id: "sub-1" });
    await sleep(30);
    const p = a.pending.current("S1");
    assert.ok(p, "el pedido se borró");
    a.pending.resolve(p!.requestId, { kind: "permission", behavior: "allow" });
    assert.equal((await resP).status, 200);
  } finally { await a.s.close(); }
});

test("una pregunta que solo se mostraba se borra con cualquier acción posterior de la sesión", async () => {
  const a = await boot();
  try {
    assert.equal((await a.decision(ASK)).status, 204);
    await a.ev({ hook_event_name: "PostToolUse", tool_name: "Bash" });
    assert.equal(a.pending.current("S1"), undefined);
    assert.equal(a.changes.at(-1)!.pending, undefined);
  } finally { await a.s.close(); }
});

test("/health dice si el agente está conectado al centro", async () => {
  const a = await boot({ hubConnected: false });
  try { assert.deepEqual(await (await fetch(`${a.base}/health`)).json(), { ok: true, hub: false }); } finally { await a.s.close(); }
});

test("deliverToSession con registro entrega con la marca y guarda el texto sin ella", async () => {
  const dir = mkdtempSync(join(tmpdir(), "vkd-"));
  const state = State.load(join(dir, "state.json"));
  const now = () => new Date("2026-11-30T12:00:00Z");
  state.set("S1", { sessionId: "S1", agent: "claude", cwd: "/x", project: "x", title: "t", titleGeneric: false, status: "In review",
    socket: "/tmp/s.sock", token: "tok", ended: false, updatedAt: "2026-11-30T11:00:00Z", createdAt: "2026-11-30T11:00:00Z", archived: false, engaged: true, messages: [] });
  const verified = VerifiedMessages.load(join(dir, "verified-messages.json"));
  const sent: string[] = [];
  const ok = async (_s: string, _t: string, text: string) => { sent.push(text); return { ok: true as const }; };
  await deliverToSession(state, "S1", "  sí, mergealo  ", ok, now, verified);
  assert.match(sent[0], /^\[vk n=[0-9a-f]{16}\]\nsí, mergealo$/);
  assert.equal(state.get("S1")!.messages.at(-1)!.text, "sí, mergealo");
  assert.equal(verified.check("S1", sent[0], now()), "valid");
});

test("/verify contesta el veredicto del mensaje entregado", async () => {
  const verified = VerifiedMessages.load(join(mkdtempSync(join(tmpdir(), "vkv-")), "v.json"));
  const a = await boot({ verified });
  try {
    const prompt = verified.issue("S1", "apruebo", new Date());
    const verify = (body: object, h: Record<string, string> = {}) => a.post("/verify", body, h);
    const r1 = await verify({ session_id: "S1", prompt });
    assert.equal(r1.status, 200);
    const b1 = await r1.json();
    assert.equal(b1.verdict, "valid");
    assert.match(b1.context, /VÁLIDA/);
    assert.equal((await (await verify({ session_id: "S1", prompt })).json()).verdict, "reused");
    assert.equal((await (await verify({ session_id: "S2", prompt })).json()).verdict, "mismatch");
    assert.equal((await verify({ session_id: "S1", prompt: "hola" })).status, 204);
    assert.equal((await verify({ session_id: "S1", prompt }, { origin: "http://x" })).status, 403);
    assert.equal((await verify({ prompt })).status, 400);
  } finally { await a.s.close(); }
});

test("/verify sin registro → 204", async () => {
  const a = await boot();
  try { assert.equal((await a.post("/verify", { session_id: "S1", prompt: "[vk n=0123456789abcdef]\nx" })).status, 204); } finally { await a.s.close(); }
});

test("deliverToSession: con tmux de vk vivo, va a la cola y no al socket", async () => {
  const { MessageQueue } = await import("../../src/agent/queue.ts");
  const dir = mkdtempSync(join(tmpdir(), "vkd-"));
  const state = State.load(join(dir, "state.json"));
  const now = () => new Date("2026-12-07T12:00:00Z");
  const base = { agent: "claude" as const, cwd: "/x", project: "x", title: "t", titleGeneric: false, status: "In review" as const,
    socket: "/tmp/s.sock", token: "tok", ended: false, updatedAt: "2026-12-07T11:00:00Z", createdAt: "2026-12-07T11:00:00Z", archived: false, engaged: true, messages: [] };
  state.set("T1", { ...base, sessionId: "T1", tmux: "vkb-T1" });
  state.set("S1", { ...base, sessionId: "S1" });
  const run = async (_f: string, args: string[]) => ({ code: args[0] === "has-session" ? 0 : 0, stdout: "" });
  const q = new MessageQueue({ state, pending: { count: () => 1 }, run, tmuxBin: "tmux", now, onChange: () => {} });
  const sent: string[] = [];
  const sock = async (_s: string, _t: string, text: string) => { sent.push(text); return { ok: true as const }; };
  const verified = VerifiedMessages.load(join(dir, "verified-messages.json"));
  assert.deepEqual(await deliverToSession(state, "T1", "hola", sock, now, verified, q), { ok: true, queued: true });
  assert.deepEqual(sent, []);
  assert.equal(state.get("T1")!.queued!.length, 1);
  assert.deepEqual(await deliverToSession(state, "S1", "hola", sock, now, verified, q), { ok: true });
  assert.match(sent[0], /^\[vk n=[0-9a-f]{16}\]\nhola$/);
});

test("deliverToSession por el socket: una sesión cerrada sin socket no lo intenta, aunque se pueda retomar", async () => {
  const dir = mkdtempSync(join(tmpdir(), "vkd-"));
  const state = State.load(join(dir, "state.json"));
  const now = () => new Date("2026-12-07T12:00:00Z");
  state.set("S1", { sessionId: "S1", agent: "claude", cwd: "/x", project: "x", title: "t", titleGeneric: false, status: "Done", tmux: "vkb-x",
    ended: true, updatedAt: "2026-12-07T11:00:00Z", createdAt: "2026-12-07T11:00:00Z", archived: false, engaged: true, messages: [] });
  let called = false;
  const sock = async () => { called = true; return { ok: true as const }; };
  assert.deepEqual(await deliverToSession(state, "S1", "hola", sock, now), { ok: false, reason: "la sesión no acepta mensajes" });
  assert.equal(called, false);
});
