import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startServer } from "../src/server.ts";
import { State } from "../src/state.ts";

const J = { "content-type": "application/json" };
async function boot() {
  const dir = mkdtempSync(join(tmpdir(), "vks-"));
  const state = State.load(join(dir, "state.json"));
  const sent: [string, string, string][] = [];
  const s = await startServer({
    port: 0, dir, state,
    deps: { state, branchOf: () => "main", resolveProjectName: () => "repo" },
    deliver: async (sock, tok, text) => { sent.push([sock, tok, text]); return { ok: true }; },
  });
  const base = `http://127.0.0.1:${s.address.port}`;
  const ev = (o: object) => fetch(`${base}/events`, { method: "POST", headers: J, body: JSON.stringify({ agent: "claude", session_id: "S1", cwd: "/x", env: { entrypoint: "cli", messagingSocket: "/tmp/s.sock", messagingToken: "tok" }, ...o }) });
  return { s, base, state, sent, ev };
}

test("eventos: 202, 415 sin JSON, 403 con Origin, 400 mal formado", async () => {
  const { s, base, ev } = await boot();
  try {
    assert.equal((await ev({ hook_event_name: "SessionStart" })).status, 202);
    assert.equal((await fetch(`${base}/events`, { method: "POST", headers: { "content-type": "text/plain" }, body: "{}" })).status, 415);
    assert.equal((await fetch(`${base}/events`, { method: "POST", headers: { ...J, origin: "http://127.0.0.1:1" }, body: "{}" })).status, 403);
    assert.equal((await fetch(`${base}/events`, { method: "POST", headers: J, body: "no" })).status, 400);
    assert.equal(s.address.address, "127.0.0.1");
  } finally { await s.close(); }
});

test("página, tablero, mensaje y archivar", async () => {
  const { s, base, state, sent, ev } = await boot();
  try {
    await ev({ hook_event_name: "SessionStart" });
    await ev({ hook_event_name: "UserPromptSubmit", prompt: "hola" });
    await new Promise((ok) => setTimeout(ok, 50));
    const page = await fetch(`${base}/`);
    assert.equal(page.status, 200);
    assert.match(page.headers.get("content-type")!, /text\/html/);
    const board = await (await fetch(`${base}/api/board`)).json();
    assert.equal(board.columns[0].cards[0].sessionId, "S1");
    assert.ok(!JSON.stringify(board).includes("tok"));

    const post = (path: string, body: object, headers: Record<string, string> = {}) =>
      fetch(`${base}${path}`, { method: "POST", headers: { ...J, ...headers }, body: JSON.stringify(body) });
    const m = await post("/api/sessions/S1/message", { text: "hola" });
    assert.equal(m.status, 200);
    assert.deepEqual(await m.json(), { ok: true });
    assert.deepEqual(sent, [["/tmp/s.sock", "tok", "hola"]]);
    assert.equal(state.get("S1")!.messages[0].text, "hola");
    for (let i = 0; i < 6; i++) await post("/api/sessions/S1/message", { text: `m${i}` });
    assert.equal(state.get("S1")!.messages.length, 5);

    assert.equal((await post("/api/sessions/S1/message", { text: "" })).status, 400);
    assert.equal((await post("/api/sessions/S1/message", { text: "x".repeat(20_001) })).status, 400);
    assert.equal((await post("/api/sessions/NOPE/message", { text: "x" })).status, 404);
    assert.equal((await post("/api/sessions/S1/message", { text: "x" }, { origin: "https://evil.example" })).status, 403);
    assert.equal((await post("/api/sessions/S1/message", { text: "ok" }, { origin: base })).status, 200);

    await ev({ hook_event_name: "SessionEnd" });
    await new Promise((ok) => setTimeout(ok, 50));
    const late = await post("/api/sessions/S1/message", { text: "tarde" });
    assert.equal(late.status, 409);
    assert.deepEqual(await late.json(), { ok: false, reason: "la sesión no acepta mensajes" });

    assert.equal((await post("/api/sessions/S1/archive", {})).status, 200);
    assert.equal(state.get("S1")!.archived, true);
  } finally { await s.close(); }
});

test("Host ajeno da 403 (DNS rebinding)", async () => {
  const { s } = await boot();
  try {
    const http = await import("node:http");
    const code = await new Promise<number>((ok) => {
      http.get({ host: "127.0.0.1", port: s.address.port, path: "/api/board", headers: { host: `evil.com:${s.address.port}` } }, (res) => { res.resume(); ok(res.statusCode!); });
    });
    assert.equal(code, 403);
  } finally { await s.close(); }
});

test("entrega con «sesión cerrada» marca la sesión como terminada", async () => {
  const dir = mkdtempSync(join(tmpdir(), "vks-"));
  const state = State.load(join(dir, "state.json"));
  const s = await startServer({
    port: 0, dir, state, deps: { state, branchOf: () => "main", resolveProjectName: () => "repo" },
    deliver: async () => ({ ok: false, reason: "sesión cerrada" }),
  });
  try {
    const base = `http://127.0.0.1:${s.address.port}`;
    await fetch(`${base}/events`, { method: "POST", headers: J, body: JSON.stringify({ agent: "claude", hook_event_name: "UserPromptSubmit", prompt: "hola", session_id: "S1", cwd: "/x", env: { entrypoint: "cli", messagingSocket: "/tmp/s.sock", messagingToken: "t" } }) });
    await new Promise((ok) => setTimeout(ok, 50));
    const r = await fetch(`${base}/api/sessions/S1/message`, { method: "POST", headers: J, body: JSON.stringify({ text: "hola" }) });
    assert.deepEqual(await r.json(), { ok: false, reason: "sesión cerrada" });
    assert.equal(state.get("S1")!.ended, true);
    assert.ok(state.get("S1")!.endedAt);
  } finally { await s.close(); }
});

test("un carácter multibyte partido entre chunks no se corrompe", async () => {
  const { s, state } = await boot();
  try {
    const http = await import("node:http");
    const buf = Buffer.from(JSON.stringify({ agent: "claude", hook_event_name: "Stop", session_id: "U1", cwd: "/x", last_assistant_message: "acción ñandú 🚀", env: { entrypoint: "cli" } }));
    const cut = buf.indexOf(Buffer.from("ñ")) + 1; // parte la ñ al medio
    await new Promise<void>((ok) => {
      const req = http.request({ host: "127.0.0.1", port: s.address.port, path: "/events", method: "POST", headers: { "content-type": "application/json", "content-length": buf.length } }, (res) => { res.resume(); res.on("end", ok); });
      req.write(buf.subarray(0, cut));
      setTimeout(() => req.end(buf.subarray(cut)), 30);
    });
    await new Promise((ok) => setTimeout(ok, 50));
    assert.equal(state.get("U1")!.lastMessage, "acción ñandú 🚀");
  } finally { await s.close(); }
});
