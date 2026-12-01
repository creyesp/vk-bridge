import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { HubLink, type HubCommand } from "../../src/agent/link.ts";
import { writeSse } from "../../src/sse.ts";

const sleep = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
const until = async (f: () => boolean, ms = 2000) => { const t = Date.now(); while (!f()) { if (Date.now() - t > ms) throw new Error("timeout"); await sleep(10); } };

/** Centro falso: guarda lo que recibe y deja empujar comandos por SSE. */
function fakeHub(port = 0, o: { reject?: boolean; snapshotFails?: number } = {}) {
  const posts: { path: string; body: any; auth?: string }[] = [];
  let stream: http.ServerResponse | undefined;
  const srv = http.createServer((req, res) => {
    if (o.reject) { res.writeHead(401); return res.end(); }
    if (req.method === "GET" && req.url === "/agent/commands") {
      res.writeHead(200, { "content-type": "text/event-stream" });
      stream = res; writeSse(res, "hello", {});
      return;
    }
    let b = ""; req.on("data", (c) => (b += c));
    req.on("end", () => {
      posts.push({ path: req.url!, body: JSON.parse(b || "{}"), auth: req.headers.authorization });
      if (req.url === "/agent/snapshot" && (o.snapshotFails ?? 0) > 0) { o.snapshotFails!--; res.writeHead(500); return res.end(); }
      res.writeHead(200); res.end("{}");
    });
  });
  return {
    posts, push: (c: HubCommand) => writeSse(stream!, "command", c),
    listen: () => new Promise<number>((ok) => srv.listen(port, "127.0.0.1", () => ok((srv.address() as any).port))),
    close: () => new Promise<void>((ok) => { srv.close(() => ok()); srv.closeAllConnections(); }),
  };
}

const SESSION: any = { sessionId: "S1", agent: "claude", cwd: "/x", project: "x", title: "t", titleGeneric: false, status: "In review",
  ended: false, updatedAt: "2026-11-30T00:00:00Z", createdAt: "2026-11-30T00:00:00Z", engaged: true, messages: [] };

test("manda snapshot al conectar, ejecuta comandos y postea el resultado", async () => {
  const hub = fakeHub(); const port = await hub.listen();
  const handled: HubCommand[] = [];
  const link = new HubLink({ hubUrl: `http://127.0.0.1:${port}`, token: "vkm_x", machine: "mac",
    snapshot: () => ({ mode: "present", sessions: [SESSION] }),
    handle: async (c) => { handled.push(c); return { ok: true }; }, backoff: () => 10 });
  try {
    link.start();
    await until(() => hub.posts.some((p) => p.path === "/agent/snapshot"));
    const snap = hub.posts.find((p) => p.path === "/agent/snapshot")!;
    assert.equal(snap.auth, "Bearer vkm_x");
    assert.equal(snap.body.machine, "mac");
    assert.equal(snap.body.sessions[0].sessionId, "S1");
    hub.push({ id: "c1", type: "message", sessionId: "S1", text: "hola" });
    await until(() => hub.posts.some((p) => p.path === "/agent/commands/c1/result"));
    assert.deepEqual(hub.posts.find((p) => p.path === "/agent/commands/c1/result")!.body, { ok: true });
    assert.equal(handled[0].type, "message");
    link.push({ ...SESSION, status: "In progress" });
    await until(() => hub.posts.some((p) => p.path === "/agent/sessions"));
  } finally { link.stop(); await hub.close(); }
});

test("si el centro se reinicia, reconecta y vuelve a mandar el snapshot", async () => {
  const hub = fakeHub(); const port = await hub.listen();
  const link = new HubLink({ hubUrl: `http://127.0.0.1:${port}`, token: "t", machine: "mac",
    snapshot: () => ({ mode: "away", sessions: [] }), handle: async () => ({ ok: true }), backoff: () => 20 });
  try {
    link.start();
    await until(() => hub.posts.filter((p) => p.path === "/agent/snapshot").length === 1);
    await hub.close();
    const hub2 = fakeHub(port); await hub2.listen();
    try { await until(() => hub2.posts.some((p) => p.path === "/agent/snapshot")); }
    finally { link.stop(); await hub2.close(); }
  } finally { link.stop(); }
});

test("con 401 espera 30 s fijos antes de reintentar", async () => {
  const hub = fakeHub(0, { reject: true }); const port = await hub.listen();
  const waits: number[] = []; const logs: string[] = [];
  const link = new HubLink({ hubUrl: `http://127.0.0.1:${port}`, token: "malo", machine: "mac",
    snapshot: () => ({ mode: "present", sessions: [] }), handle: async () => ({ ok: true }),
    backoff: (n) => { waits.push(n); return 10; }, log: (m) => logs.push(m), sleep: async (ms) => { waits.push(ms); await sleep(5); } });
  try {
    link.start();
    await until(() => waits.includes(30000));
    assert.ok(logs.some((l) => l.includes("token rechazado")));
  } finally { link.stop(); await hub.close(); }
});

test("I1: si el snapshot falla, no se cae y reintenta la conexión", async () => {
  const hub = fakeHub(0, { snapshotFails: 1 }); const port = await hub.listen();
  const link = new HubLink({ hubUrl: `http://127.0.0.1:${port}`, token: "t", machine: "mac",
    snapshot: () => ({ mode: "present", sessions: [] }), handle: async () => ({ ok: true }), backoff: () => 10 });
  try {
    link.start();
    await until(() => hub.posts.filter((p) => p.path === "/agent/snapshot").length >= 2);
    await until(() => link.isConnected());
  } finally { link.stop(); await hub.close(); }
});

test("I4: el agente manda un latido mientras está conectado", async () => {
  const hub = fakeHub(); const port = await hub.listen();
  const link = new HubLink({ hubUrl: `http://127.0.0.1:${port}`, token: "t", machine: "mac",
    snapshot: () => ({ mode: "present", sessions: [] }), handle: async () => ({ ok: true }), backoff: () => 10, pingMs: 30 });
  try {
    link.start();
    await until(() => hub.posts.filter((p) => p.path === "/agent/ping").length >= 2);
  } finally { link.stop(); await hub.close(); }
});

test("I4: si el stream queda en silencio, el agente lo corta y reconecta", async () => {
  let conns = 0;
  const srv = http.createServer((req, res) => {
    if (req.url === "/agent/commands") { conns++; res.writeHead(200, { "content-type": "text/event-stream" }); writeSse(res, "hello", {}); return; }
    req.resume(); req.on("end", () => { res.writeHead(200); res.end("{}"); });
  });
  await new Promise<void>((ok) => srv.listen(0, "127.0.0.1", ok));
  const link = new HubLink({ hubUrl: `http://127.0.0.1:${(srv.address() as any).port}`, token: "t", machine: "mac",
    snapshot: () => ({ mode: "present", sessions: [] }), handle: async () => ({ ok: true }), backoff: () => 10, silenceMs: 80, pingMs: 10_000 });
  try {
    link.start();
    await until(() => conns >= 2);
  } finally { link.stop(); await new Promise<void>((ok) => { srv.close(() => ok()); srv.closeAllConnections(); }); }
});

test("avisa al conectar y al perder el centro, y deja pedir rutas con su token", async () => {
  const hub = fakeHub(); const port = await hub.listen();
  const ev: string[] = [];
  const link = new HubLink({ hubUrl: `http://127.0.0.1:${port}`, token: "vkm_x", machine: "mac",
    snapshot: () => ({ mode: "present", sessions: [] }), handle: async () => ({ ok: true }), backoff: () => 5000,
    onConnect: () => { ev.push("on"); }, onDisconnect: () => { ev.push("off"); } });
  try {
    link.start();
    await until(() => ev.includes("on"));
    const r = await link.request("POST", "/agent/transcript", { a: 1 });
    assert.equal(r.status, 200);
    const p = hub.posts.find((x) => x.path === "/agent/transcript")!;
    assert.equal(p.auth, "Bearer vkm_x"); assert.deepEqual(p.body, { a: 1 });
    await hub.close();
    await until(() => ev.includes("off"));
  } finally { link.stop(); }
});
