import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startHubServer } from "../../src/hub/server.ts";
import { CommandBus } from "../../src/hub/commands.ts";
import { HubStore } from "../../src/hub/store.ts";
import { TranscriptStore } from "../../src/hub/transcripts.ts";
import { parseSse } from "../../src/sse.ts";

const J = { "content-type": "application/json" };
const USER = "cesar@example.com";
const sleep = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
const until = async (f: () => boolean, ms = 2000) => { const t = Date.now(); while (!f()) { if (Date.now() - t > ms) throw new Error("timeout"); await sleep(10); } };

async function boot(allowed = [USER]) {
  const d = mkdtempSync(join(tmpdir(), "vkhs-"));
  const store = HubStore.load(join(d, "hub-state.json"));
  const transcripts = new TranscriptStore(d);
  const bus = new CommandBus();
  const s = await startHubServer({ port: 0, store, bus, allowedUsers: allowed, transcripts });
  const base = `http://127.0.0.1:${s.address.port}`;
  const board = (path: string, init: RequestInit = {}, user: string | null = USER) =>
    fetch(`${base}${path}`, { ...init, headers: { ...(user ? { "tailscale-user-login": user } : {}), ...(init.body ? { ...J, origin: base } : {}), ...(init.headers ?? {}) } });
  const agentPost = (token: string, path: string, body: unknown) =>
    fetch(`${base}${path}`, { method: "POST", headers: { ...J, authorization: `Bearer ${token}` }, body: JSON.stringify(body) });
  return { s, base, store, bus, board, agentPost, transcripts };
}

/** Un agente simulado: abre el SSE y contesta cada comando con `reply`. */
function fakeAgent(base: string, token: string, reply: (c: any) => any = () => ({ ok: true })) {
  const ctl = new AbortController(); const got: any[] = []; let open = false; let closed = false;
  void (async () => {
    try {
      const res = await fetch(`${base}/agent/commands`, { headers: { authorization: `Bearer ${token}` }, signal: ctl.signal });
      if (res.status !== 200) { closed = true; return; }
      open = true;
      const feed = parseSse((e) => {
        if (e.event !== "command") return;
        const c = JSON.parse(e.data); got.push(c);
        void fetch(`${base}/agent/commands/${c.id}/result`, { method: "POST", headers: { ...J, authorization: `Bearer ${token}` }, body: JSON.stringify(reply(c)) });
      });
      const rd = res.body!.getReader(); const dec = new TextDecoder();
      for (;;) { const { value, done } = await rd.read(); if (done) break; feed(dec.decode(value)); }
    } catch {}
    closed = true;
  })();
  return { got, isOpen: () => open, isClosed: () => closed, stop: () => ctl.abort() };
}

const SES = (id: string, extra: object = {}) => ({ sessionId: id, agent: "claude", cwd: "/x", project: "x", title: id, titleGeneric: false,
  status: "In review", ended: false, updatedAt: "2026-11-30T12:00:00Z", createdAt: "2026-11-30T12:00:00Z", engaged: true, messages: [], canMessage: true, ...extra });

test("el tablero exige un usuario de Tailscale de la lista", async () => {
  const h = await boot();
  try {
    assert.equal((await h.board("/api/board", {}, null)).status, 403);
    assert.equal((await h.board("/api/board", {}, "otro@x.com")).status, 403);
    assert.equal((await h.board("/api/board")).status, 200);
    assert.equal((await h.board("/")).status, 200);
  } finally { await h.s.close(); }
  const empty = await boot([]);
  try { assert.equal((await empty.board("/api/board")).status, 403); } finally { await empty.s.close(); }
});

test("las rutas de agente exigen token de máquina", async () => {
  const h = await boot();
  try {
    assert.equal((await fetch(`${h.base}/agent/commands`)).status, 401);
    assert.equal((await h.agentPost("vkm_falso", "/agent/snapshot", {})).status, 401);
  } finally { await h.s.close(); }
});

test("escrituras del tablero desde otro origen → 403", async () => {
  const h = await boot();
  try {
    const r = await h.board("/api/sessions/mac/S/archive", { method: "POST", body: "{}", headers: { origin: "http://evil" } });
    assert.equal(r.status, 403);
  } finally { await h.s.close(); }
});

test("snapshot del agente aparece en el tablero con su máquina y sin secretos", async () => {
  const h = await boot();
  const tok = h.store.addMachine("mac");
  try {
    assert.equal((await h.agentPost(tok, "/agent/snapshot", { machine: "mac", mode: "present", sessions: [SES("S1", { token: "nunca", transcriptPath: "/ruta/secreta" })] })).status, 200);
    const b = await (await h.board("/api/board")).json();
    const card = b.columns[1].cards[0];
    assert.equal(card.machine, "mac");
    assert.ok(!JSON.stringify(b).includes("nunca"));
    assert.ok(!JSON.stringify(b).includes("/ruta/secreta"));
    assert.equal((await h.agentPost(tok, "/agent/sessions", { session: SES("S2") })).status, 200);
    assert.equal((await (await h.board("/api/board")).json()).columns[1].cards.length, 2);
  } finally { await h.s.close(); }
});

test("mensaje: viaja por SSE al agente y vuelve el resultado; sin agente, «máquina desconectada»", async () => {
  const h = await boot();
  const tok = h.store.addMachine("mac");
  await h.agentPost(tok, "/agent/snapshot", { machine: "mac", mode: "present", sessions: [SES("S1")] });
  try {
    const off = await h.board("/api/sessions/mac/S1/message", { method: "POST", body: JSON.stringify({ text: "hola" }) });
    assert.deepEqual(await off.json(), { ok: false, reason: "máquina desconectada" });
    const a = fakeAgent(h.base, tok);
    await until(() => h.bus.connected("mac"));
    const r = await h.board("/api/sessions/mac/S1/message", { method: "POST", body: JSON.stringify({ text: "hola" }) });
    assert.deepEqual(await r.json(), { ok: true });
    assert.equal(a.got[0].type, "message");
    assert.equal(a.got[0].text, "hola");
    a.stop();
    await until(() => !h.bus.connected("mac"));
  } finally { await h.s.close(); }
});

test("decidir: la primera gana y la segunda da 409", async () => {
  const h = await boot();
  const tok = h.store.addMachine("mac");
  const pending = { requestId: "R1", kind: "permission", actionable: true, tool: "Bash", createdAt: "2026-11-30T12:00:00Z" };
  await h.agentPost(tok, "/agent/snapshot", { machine: "mac", mode: "present", sessions: [SES("S1", { pending })] });
  const a = fakeAgent(h.base, tok);
  try {
    await until(() => h.bus.connected("mac"));
    const d1 = await h.board("/api/sessions/mac/S1/decide", { method: "POST", body: JSON.stringify({ requestId: "R1", behavior: "allow" }) });
    assert.deepEqual(await d1.json(), { ok: true });
    assert.deepEqual(a.got[0].decision, { kind: "permission", behavior: "allow" });
    const d2 = await h.board("/api/sessions/mac/S1/decide", { method: "POST", body: JSON.stringify({ requestId: "R1", behavior: "deny" }) });
    assert.equal(d2.status, 409);
  } finally { a.stop(); await h.s.close(); }
});

test("contestar una pregunta arma answers con la multi-selección", async () => {
  const h = await boot();
  const tok = h.store.addMachine("mac");
  const pending = { requestId: "Q1", kind: "question", actionable: true, tool: "AskUserQuestion", createdAt: "2026-11-30T12:00:00Z",
    questions: [{ question: "¿Cuáles?", multiSelect: true, options: [{ label: "A" }, { label: "B" }, { label: "C" }] }] };
  await h.agentPost(tok, "/agent/snapshot", { machine: "mac", mode: "away", sessions: [SES("S1", { pending })] });
  const a = fakeAgent(h.base, tok);
  try {
    await until(() => h.bus.connected("mac"));
    const r = await h.board("/api/sessions/mac/S1/answer", { method: "POST", body: JSON.stringify({ requestId: "Q1", chosen: { "¿Cuáles?": ["A", "C"] } }) });
    assert.deepEqual(await r.json(), { ok: true });
    assert.deepEqual(a.got[0].decision, { kind: "question", answers: { "¿Cuáles?": "A, C" } });
  } finally { a.stop(); await h.s.close(); }
});

test("cambiar el modo lo manda al agente y lo guarda", async () => {
  const h = await boot();
  const tok = h.store.addMachine("mac");
  const a = fakeAgent(h.base, tok);
  try {
    await until(() => h.bus.connected("mac"));
    const r = await h.board("/api/machines/mac/mode", { method: "POST", body: JSON.stringify({ mode: "away" }) });
    assert.deepEqual(await r.json(), { ok: true });
    assert.equal(a.got[0].type, "set-mode");
    assert.equal(h.store.machine("mac")!.mode, "away");
  } finally { a.stop(); await h.s.close(); }
});

test("archivar desde el tablero no necesita la máquina", async () => {
  const h = await boot();
  const tok = h.store.addMachine("mac");
  await h.agentPost(tok, "/agent/snapshot", { machine: "mac", mode: "present", sessions: [SES("S1")] });
  try {
    const r = await h.board("/api/sessions/mac/S1/archive", { method: "POST", body: "{}" });
    assert.deepEqual(await r.json(), { ok: true });
    assert.equal((await (await h.board("/api/board")).json()).columns[1].cards.length, 0);
  } finally { await h.s.close(); }
});

test("revocar con la conexión abierta la corta y el siguiente POST da 401", async () => {
  const h = await boot();
  const tok = h.store.addMachine("mac");
  const a = fakeAgent(h.base, tok);
  try {
    await until(() => h.bus.connected("mac"));
    h.store.revokeMachine("mac"); h.bus.detach("mac");
    await until(() => a.isClosed());
    assert.equal((await h.agentPost(tok, "/agent/sessions", { session: SES("S1") })).status, 401);
  } finally { a.stop(); await h.s.close(); }
});

test("Host ajeno sin header de Tailscale → 403", async () => {
  const h = await boot();
  try {
    const code = await new Promise<number>((ok) => http.get({ host: "127.0.0.1", port: h.s.address.port, path: "/api/board", headers: { host: "evil.com" } }, (r) => { r.resume(); ok(r.statusCode!); }));
    assert.equal(code, 403);
  } finally { await h.s.close(); }
});

test("C1: con header de Tailscale pero Host ajeno → 403; con un Host permitido → 200", async () => {
  const store = HubStore.load(join(mkdtempSync(join(tmpdir(), "vkhs-")), "hub-state.json"));
  const bus = new CommandBus();
  const s = await startHubServer({ port: 0, store, bus, allowedUsers: [USER], allowedHosts: ["centro.tail.ts.net"] });
  const get = (host: string) => new Promise<number>((ok) => http.get({ host: "127.0.0.1", port: s.address.port, path: "/api/board",
    headers: { host, "tailscale-user-login": USER } }, (r) => { r.resume(); ok(r.statusCode!); }));
  try {
    assert.equal(await get(`evil.com:${s.address.port}`), 403);
    assert.equal(await get("centro.tail.ts.net"), 200);
    assert.equal(await get(`127.0.0.1:${s.address.port}`), 200);
  } finally { await s.close(); }
});

test("I7: si la decisión no llega a la máquina, el pedido vuelve al tablero", async () => {
  const h = await boot();
  const tok = h.store.addMachine("mac");
  const pending = { requestId: "R9", kind: "permission", actionable: true, tool: "Bash", createdAt: "2026-11-30T12:00:00Z" };
  await h.agentPost(tok, "/agent/snapshot", { machine: "mac", mode: "present", sessions: [SES("S1", { pending })] });
  const a = fakeAgent(h.base, tok, () => ({ ok: false, reason: "el pedido ya no está" }));
  try {
    await until(() => h.bus.connected("mac"));
    const r = await h.board("/api/sessions/mac/S1/decide", { method: "POST", body: JSON.stringify({ requestId: "R9", behavior: "allow" }) });
    assert.equal((await r.json()).ok, false);
    assert.equal(h.store.get("mac", "S1")!.pending?.requestId, "R9");
  } finally { a.stop(); await h.s.close(); }
});

test("respuestas mal formadas dan 400, no 500", async () => {
  const h = await boot();
  const tok = h.store.addMachine("mac");
  const pending = { requestId: "Q2", kind: "question", actionable: true, tool: "AskUserQuestion", createdAt: "2026-11-30T12:00:00Z",
    questions: [{ question: "¿A o B?", multiSelect: false, options: [{ label: "A" }, { label: "B" }] }] };
  await h.agentPost(tok, "/agent/snapshot", { machine: "mac", mode: "away", sessions: [SES("S1", { pending })] });
  try {
    const r = await h.board("/api/sessions/mac/S1/answer", { method: "POST", body: JSON.stringify({ requestId: "Q2", chosen: { "¿A o B?": "A" } }) });
    assert.equal(r.status, 400);
  } finally { await h.s.close(); }
});

test("Foco 4: revocar por el CLI (otro proceso) corta la conexión en el próximo latido", async () => {
  const dir = mkdtempSync(join(tmpdir(), "vkhs-"));
  const store = HubStore.load(join(dir, "hub-state.json"));
  const bus = new CommandBus();
  const s = await startHubServer({ port: 0, store, bus, allowedUsers: [USER] });
  const base = `http://127.0.0.1:${s.address.port}`;
  const tok = store.addMachine("mac");
  const a = fakeAgent(base, tok);
  try {
    await until(() => bus.connected("mac"));
    HubStore.load(join(dir, "hub-state.json")).revokeMachine("mac");
    bus.onBeat!();
    await until(() => a.isClosed());
    assert.equal(bus.connected("mac"), false);
  } finally { a.stop(); await s.close(); }
});

const ENT = (uuid: string) => ({ kind: "assistant", uuid, at: "t", side: false, text: uuid });
const PNG64 = Buffer.from("png!").toString("base64");

test("conversación: el agente la manda, el centro la guarda y el tablero la lee sin la máquina conectada", async () => {
  const h = await boot();
  const tok = h.store.addMachine("mac");
  await h.agentPost(tok, "/agent/snapshot", { machine: "mac", mode: "present", sessions: [SES("S1")] });
  try {
    const r1 = await h.agentPost(tok, "/agent/transcript", { sessionId: "S1", fromBytes: 0, toBytes: 50, entries: [ENT("a"), ENT("b")], images: [{ id: "a-0", mime: "image/png", data: PNG64 }] });
    assert.deepEqual(await r1.json(), { ok: true, bytes: 50 });
    const dup = await h.agentPost(tok, "/agent/transcript", { sessionId: "S1", fromBytes: 0, toBytes: 50, entries: [ENT("a")], images: [] });
    assert.equal(dup.status, 409); assert.deepEqual(await dup.json(), { ok: false, bytes: 50 });
    const cur = await fetch(`${h.base}/agent/transcript-cursors`, { headers: { authorization: `Bearer ${tok}` } });
    assert.deepEqual(await cur.json(), { S1: 50 });
    const t = await h.board("/api/sessions/mac/S1/transcript?after=1");
    assert.deepEqual(await t.json(), { entries: [ENT("b")], total: 2 });
    const img = await h.board("/api/sessions/mac/S1/media/a-0");
    assert.equal(img.status, 200);
    assert.equal(img.headers.get("content-type"), "image/png");
    assert.equal(img.headers.get("x-content-type-options"), "nosniff");
    assert.equal(Buffer.from(await img.arrayBuffer()).toString(), "png!");
    assert.equal((await h.board("/api/sessions/mac/S1/media/nada")).status, 404);
    assert.equal((await h.board("/api/sessions/mac/S1/transcript", {}, "otro@x.com")).status, 403);
  } finally { await h.s.close(); }
});

test("una máquina solo escribe la conversación de las suyas: la de otra queda bajo su propio nombre", async () => {
  const h = await boot();
  const mac = h.store.addMachine("mac"); h.store.addMachine("linux");
  try {
    await h.agentPost(mac, "/agent/transcript", { sessionId: "S9", fromBytes: 0, toBytes: 5, entries: [ENT("x")], images: [] });
    assert.equal(h.transcripts.read("linux", "S9", 0, 10).total, 0);
    assert.equal(h.transcripts.read("mac", "S9", 0, 10).total, 1);
    const bad = await h.agentPost(mac, "/agent/transcript", { sessionId: "../x", fromBytes: 0, toBytes: 5, entries: [], images: [] });
    assert.equal(bad.status, 400);
  } finally { await h.s.close(); }
});

test("adjuntos: el tablero sube, el mensaje lleva el id y solo la máquina dueña lo baja", async () => {
  const h = await boot();
  const tok = h.store.addMachine("mac"); const other = h.store.addMachine("linux");
  await h.agentPost(tok, "/agent/snapshot", { machine: "mac", mode: "present", sessions: [SES("S1")] });
  try {
    const up = await h.board("/api/sessions/mac/S1/files", { method: "POST", body: JSON.stringify({ name: "foto 1.png", data: PNG64 }) });
    const { id } = await up.json();
    assert.match(id, /^[A-Za-z0-9-]+$/);
    const a = fakeAgent(h.base, tok);
    await until(() => h.bus.connected("mac"));
    const r = await h.board("/api/sessions/mac/S1/message", { method: "POST", body: JSON.stringify({ text: "", attachments: [id] }) });
    assert.deepEqual(await r.json(), { ok: true });
    assert.deepEqual(a.got[0].attachments, [{ id, name: "foto 1.png" }]);
    assert.equal((await fetch(`${h.base}/agent/files/${id}`, { headers: { authorization: `Bearer ${other}` } })).status, 404);
    const f = await fetch(`${h.base}/agent/files/${id}`, { headers: { authorization: `Bearer ${tok}` } });
    assert.equal(Buffer.from(await f.arrayBuffer()).toString(), "png!");
    const bogus = await h.board("/api/sessions/mac/S1/message", { method: "POST", body: JSON.stringify({ text: "x", attachments: ["nope"] }) });
    assert.deepEqual(await bogus.json(), { ok: false, reason: "adjunto vencido o inexistente" });
    a.stop();
  } finally { await h.s.close(); }
});

test("adjunto de más de 10 MB → 413 con motivo", async () => {
  const h = await boot();
  const tok = h.store.addMachine("mac");
  await h.agentPost(tok, "/agent/snapshot", { machine: "mac", mode: "present", sessions: [SES("S1")] });
  try {
    const big = Buffer.alloc(10 * 1024 * 1024 + 10).toString("base64");
    const r = await h.board("/api/sessions/mac/S1/files", { method: "POST", body: JSON.stringify({ name: "x.bin", data: big }) });
    assert.equal(r.status, 413);
    assert.deepEqual(await r.json(), { ok: false, reason: "el archivo pasa de 10 MB" });
  } finally { await h.s.close(); }
});

test("sirve los módulos del tablero solo de la lista y con usuario", async () => {
  const h = await boot();
  try {
    const r = await h.board("/web/markdown.js");
    assert.equal(r.status, 200);
    assert.match(String(r.headers.get("content-type")), /text\/javascript/);
    assert.match(await r.text(), /parseMarkdown/);
    assert.equal((await h.board("/web/conversation.js")).status, 200);
    const phone = await h.board("/web/phone.js"); // el celular (UX etapa 6)
    assert.equal(phone.status, 200);
    assert.match(await phone.text(), /export function navOpen/);
    const term = await h.board("/web/terminal.js"); // la terminal de la sesión
    assert.match(await term.text(), /export function ansiLines/);
    assert.equal((await h.board("/web/otro.js")).status, 404);
    assert.equal((await h.board("/web/markdown.js", {}, null)).status, 403);
  } finally { await h.s.close(); }
});

test("sirve las hojas de estilo del tablero solo de la lista, con usuario y con el host bueno", async () => {
  const h = await boot();
  try {
    for (const [name, needle] of [["tokens", /--bg:/], ["board", /\.board\s*\{/]] as const) {
      const r = await h.board(`/web/${name}.css`);
      assert.equal(r.status, 200, name);
      assert.equal(r.headers.get("content-type"), "text/css; charset=utf-8");
      assert.match(await r.text(), needle);
    }
    assert.equal((await h.board("/web/tokens.css", {}, null)).status, 403);
    assert.equal((await h.board("/web/board.css", {}, "otro@x.com")).status, 403);
    const otherHost = await new Promise<number>((ok, ko) => http.get({ host: "127.0.0.1", port: h.s.address.port, path: "/web/board.css", headers: { host: "evil.example", "tailscale-user-login": USER } }, (r) => { r.resume(); ok(r.statusCode ?? 0); }).on("error", ko));
    assert.equal(otherHost, 403);
    for (const bad of ["/web/otro.css", "/web/markdown.css", "/web/tokens.js", "/web/..%2fboard.css", "/web/board.css.map"]) assert.equal((await h.board(bad)).status, 404, bad);
  } finally { await h.s.close(); }
});

test("un adjunto bastante más grande que el tope también recibe un 413 claro (no se corta la conexión)", async () => {
  const h = await boot();
  const tok = h.store.addMachine("mac");
  await h.agentPost(tok, "/agent/snapshot", { machine: "mac", mode: "present", sessions: [SES("S1")] });
  try {
    const big = Buffer.alloc(11 * 1024 * 1024).toString("base64");
    const r = await h.board("/api/sessions/mac/S1/files", { method: "POST", body: JSON.stringify({ name: "x.bin", data: big }) });
    assert.equal(r.status, 413);
    assert.deepEqual(await r.json(), { ok: false, reason: "el archivo pasa de 10 MB" });
  } finally { await h.s.close(); }
});

test("color de proyecto: solo de la paleta, se guarda y vuelve en el tablero", async () => {
  const h = await boot();
  try {
    assert.equal((await h.board("/api/projects/wildfi-os/color", { method: "POST", body: JSON.stringify({ color: "red; x" }) })).status, 400);
    const r = await h.board("/api/projects/wildfi-os/color", { method: "POST", body: JSON.stringify({ color: "violet" }) });
    assert.deepEqual(await r.json(), { ok: true });
    const tok = h.store.addMachine("mac");
    await h.agentPost(tok, "/agent/snapshot", { machine: "mac", mode: "present", sessions: [SES("S1", { project: "wildfi-os" })] });
    assert.equal((await (await h.board("/api/board")).json()).colors["wildfi-os"], "violet");
  } finally { await h.s.close(); }
});

test("nueva sesión: el centro asigna el id, valida y se lo manda a la máquina", async () => {
  const h = await boot();
  const tok = h.store.addMachine("mac");
  await h.agentPost(tok, "/agent/snapshot", { machine: "mac", mode: "present", sessions: [] });
  try {
    const body = { cwd: "/Users/x/repo", prompt: "hola", permissionMode: "plan", model: "claude-sonnet-5-5", name: "" };
    const off = await h.board("/api/machines/mac/sessions", { method: "POST", body: JSON.stringify(body) });
    assert.deepEqual(await off.json(), { ok: false, reason: "máquina desconectada" });
    const a = fakeAgent(h.base, tok);
    await until(() => h.bus.connected("mac"));
    const r = await (await h.board("/api/machines/mac/sessions", { method: "POST", body: JSON.stringify(body) })).json();
    assert.equal(r.ok, true);
    assert.match(r.sessionId, /^[0-9a-f-]{36}$/);
    assert.deepEqual(a.got[0], { ...body, type: "create-session", sessionId: r.sessionId, id: a.got[0].id });
    for (const bad of [{ ...body, prompt: "" }, { ...body, permissionMode: "bypassPermissions" }, { ...body, model: "gpt" }, { ...body, cwd: "rel" }]) {
      assert.equal((await h.board("/api/machines/mac/sessions", { method: "POST", body: JSON.stringify(bad) })).status, 400);
    }
    assert.equal((await h.board("/api/machines/nadie/sessions", { method: "POST", body: JSON.stringify(body) })).status, 404);
    a.stop();
  } finally { await h.s.close(); }
});

test("estado manual: se pone y se saca desde el tablero, valida el estado y vuelve en la tarjeta", async () => {
  const h = await boot();
  try {
    const tok = h.store.addMachine("mac");
    await h.agentPost(tok, "/agent/snapshot", { machine: "mac", mode: "present", sessions: [SES("S1", { status: "In review" })] });
    const post = (b: object, sid = "S1") => h.board(`/api/sessions/mac/${sid}/manual`, { method: "POST", body: JSON.stringify(b) });
    assert.equal((await post({ state: "otro" })).status, 400);
    assert.equal((await post({ state: "waiting" }, "NO")).status, 404);
    assert.deepEqual(await (await post({ state: "waiting", note: "feedback de Agus" })).json(), { ok: true });
    const cols = (await (await h.board("/api/board")).json()).columns;
    const w = cols.find((c: any) => c.key === "waiting").cards[0];
    assert.equal(w.sessionId, "S1");
    assert.equal(w.manual.note, "feedback de Agus");
    assert.deepEqual(await (await post({ state: null })).json(), { ok: true });
    assert.equal(h.store.get("mac", "S1")?.manual, undefined);
  } finally { await h.s.close(); }
});

test("actividad: suma por día desde las sesiones y conversaciones del centro; valida días y zona", async () => {
  const h = await boot();
  try {
    const tok = h.store.addMachine("mac");
    const today = new Date().toISOString();
    await h.agentPost(tok, "/agent/snapshot", { machine: "mac", mode: "present", sessions: [SES("S1", { createdAt: today, updatedAt: today })] });
    assert.equal((await h.board("/api/activity?days=0&tz=UTC")).status, 400);
    assert.equal((await h.board("/api/activity?days=7&tz=No/Existe")).status, 400);
    const r = await (await h.board("/api/activity?days=7&tz=UTC")).json();
    assert.equal(r.days.length, 7);
    assert.equal(r.totals.started, 1);
    assert.equal(typeof r.colors.x, "string");
    // La máquina manda el uso de la sesión entero; la actividad lo suma con su costo.
    const hour = `${today.slice(0, 13)}:00:00Z`;
    const u = await h.agentPost(tok, "/agent/usage", { sessionId: "S1", rows: [{ hour, model: "claude-opus-5-5", input: 1e6, output: 0, write5m: 0, write1h: 0, read: 0 }] });
    assert.equal(u.status, 200);
    assert.equal((await h.agentPost(tok, "/agent/usage", { sessionId: "../x", rows: [] })).status, 400);
    assert.equal((await h.agentPost(tok, "/agent/usage", { sessionId: "S1", rows: "no" })).status, 400);
    const r2 = await (await h.board("/api/activity?days=7&tz=UTC")).json();
    assert.equal(r2.totals.tokens, 1e6);
    assert.equal(r2.totals.cost, 4);
    assert.equal(r2.byModel[0].model, "claude-opus-5-5");
  } finally { await h.s.close(); }
});

test("tareas programadas: la máquina manda las suyas y el tablero las ve con sus ejecuciones como tarjetas", async () => {
  const h = await boot();
  try {
    const tok = h.store.addMachine("mac");
    await h.agentPost(tok, "/agent/snapshot", { machine: "mac", mode: "present", sessions: [SES("S1", { scheduled: "worklog-daily" }), SES("S2")] });
    assert.equal((await h.agentPost(tok, "/agent/schedules", { tasks: "no" })).status, 400);
    const r = await h.agentPost(tok, "/agent/schedules", { tasks: [{ id: "worklog-daily", name: "Carga de horas", description: "", cron: "30 8 * * *", enabled: true, profile: "Claude" }] });
    assert.equal(r.status, 200);
    const j = await (await h.board("/api/schedules")).json();
    assert.equal(j.schedules.length, 1);
    assert.equal(j.schedules[0].machine, "mac");
    assert.deepEqual(j.schedules[0].runs.map((c: any) => [c.sessionId, c.machine, c.scheduled]), [["S1", "mac", "worklog-daily"]]);
    assert.equal(typeof j.schedules[0].runs[0].resume, "string"); // es una tarjeta, se abre igual que las del tablero
    assert.equal(j.schedules[0].runs[0].createdAt, "2026-11-30T12:00:00Z"); // cuándo arrancó, para listar las ejecuciones
    assert.equal((await (await h.board("/api/schedules?workspace=otro")).json()).schedules.length, 0);
    const ws = h.store.createWorkspace("Personal").id;
    const mv = (body: object) => h.board("/api/schedules/mac/worklog-daily/workspace", { method: "POST", body: JSON.stringify(body) });
    assert.equal((await mv({ workspace: ws })).status, 200);
    assert.equal((await (await h.board(`/api/schedules?workspace=${ws}`)).json()).schedules.length, 1);
    assert.equal((await mv({ workspace: "no-existe" })).status, 400);
    assert.equal((await mv({ workspace: null })).status, 200);
    assert.equal((await (await h.board(`/api/schedules?workspace=${ws}`)).json()).schedules.length, 0);
  } finally { await h.s.close(); }
});

test("carpetas de una máquina: el centro se las pide y devuelve la lista que contesta", async () => {
  const h = await boot();
  const tok = h.store.addMachine("mac");
  await h.agentPost(tok, "/agent/snapshot", { machine: "mac", mode: "present", sessions: [] });
  try {
    const list = { path: "/Users/x/Projects", parent: "/Users/x", dirs: [{ name: "wildfi-os", repo: true }] };
    const a = fakeAgent(h.base, tok, (c) => (c.type === "list-dirs" ? { ok: true, data: list } : { ok: true }));
    await until(() => h.bus.connected("mac"));
    const r = await (await h.board("/api/machines/mac/dirs?path=%2FUsers%2Fx%2FProjects")).json();
    assert.deepEqual(r, { ok: true, ...list });
    assert.deepEqual(a.got[0], { type: "list-dirs", path: "/Users/x/Projects", id: a.got[0].id });
    assert.equal((await h.board("/api/machines/nadie/dirs")).status, 404);
    a.stop();
  } finally { await h.s.close(); }
});

test("coordinadora y archivadas desde el tablero: marcar, ver archivadas y desarchivar", async () => {
  const h = await boot();
  try {
    const tok = h.store.addMachine("mac");
    await h.agentPost(tok, "/agent/snapshot", { machine: "mac", mode: "present", sessions: [SES("S1"), SES("S2")] });
    assert.deepEqual(await (await h.board("/api/sessions/mac/S1/coordinator", { method: "POST", body: JSON.stringify({ on: true }) })).json(), { ok: true });
    assert.equal((await h.board("/api/sessions/mac/NO/coordinator", { method: "POST", body: JSON.stringify({ on: true }) })).status, 404);
    await h.board("/api/sessions/mac/S2/archive", { method: "POST", body: "{}" });
    const ids = async (q: string) => (await (await h.board(`/api/board${q}`)).json()).columns.flatMap((c: any) => c.cards).map((c: any) => c.sessionId);
    assert.deepEqual(await ids(""), ["S1"]);
    assert.deepEqual(await ids("?archived=1"), ["S2"]);
    assert.deepEqual(await (await h.board("/api/sessions/mac/S2/unarchive", { method: "POST", body: "{}" })).json(), { ok: true });
    assert.deepEqual((await ids("")).sort(), ["S1", "S2"]);
    assert.equal((await (await h.board("/api/board")).json()).columns.flatMap((c: any) => c.cards).find((c: any) => c.sessionId === "S1").coordinator, true);
    // Prioridad: alta, media o baja; null la saca.
    const pr = (p: unknown, sid = "S1") => h.board(`/api/sessions/mac/${sid}/priority`, { method: "POST", body: JSON.stringify({ priority: p }) });
    assert.equal((await pr("urgentísima")).status, 400);
    assert.equal((await pr("high", "NO")).status, 404);
    assert.deepEqual(await (await pr("high")).json(), { ok: true });
    assert.equal((await (await h.board("/api/board")).json()).columns.flatMap((c: any) => c.cards).find((c: any) => c.sessionId === "S1").priority, "high");
    await pr(null);
    assert.equal(h.store.get("mac", "S1")?.priority, undefined);
  } finally { await h.s.close(); }
});

test("el tablero recibe la lista de modelos que valida la máquina", async () => {
  const h = await boot();
  try {
    const b = await (await h.board("/api/board")).json();
    assert.deepEqual(b.models.map((m: any) => m.label), ["Por defecto", "Fable 5.2", "Opus 5.5", "Sonnet 5.5", "Haiku 5.5"]);
  } finally { await h.s.close(); }
});

test("borradores: se guardan sin máquina conectada, salen en el tablero y al mandarlos arrancan una sesión o le escriben a la coordinadora", async () => {
  const h = await boot();
  const tok = h.store.addMachine("mac");
  await h.agentPost(tok, "/agent/snapshot", { machine: "mac", mode: "present", sessions: [SES("K")] });
  try {
    const save = (b: object) => h.board("/api/drafts", { method: "POST", body: JSON.stringify(b) });
    const bad = await save({ prompt: "", machine: "mac", cwd: "/x" });
    assert.equal(bad.status, 400);
    assert.equal((await bad.json()).reason, "falta el pedido");
    const d = (await (await save({ title: "Idea", prompt: "Probar el historial", machine: "mac", cwd: "/Users/x/repo", model: "claude-opus-5-5", permissionMode: "plan" })).json()).draft;
    const k = (await (await save({ prompt: "Delegar el bug", machine: "mac", cwd: "/Users/x/repo", parent: { machine: "mac", sessionId: "K" } })).json()).draft;
    const listed = async () => (await (await h.board("/api/board")).json()).drafts.map((x: any) => x.id).sort();
    assert.deepEqual(await listed(), [d.id, k.id].sort());
    const sendIt = (id: string, via: string) => h.board(`/api/drafts/${id}/send`, { method: "POST", body: JSON.stringify({ via }) });
    assert.deepEqual(await (await sendIt(d.id, "new")).json(), { ok: false, reason: "máquina desconectada" });
    assert.equal((await sendIt(d.id, "coordinator")).status, 400); // no tiene coordinadora
    const a = fakeAgent(h.base, tok);
    await until(() => h.bus.connected("mac"));
    const r = await (await sendIt(d.id, "new")).json();
    assert.equal(r.ok, true);
    assert.deepEqual({ ...a.got[0], id: undefined, sessionId: undefined }, { type: "create-session", cwd: "/Users/x/repo", prompt: "Probar el historial", model: "claude-opus-5-5", permissionMode: "plan", name: "Idea", id: undefined, sessionId: undefined });
    assert.equal(r.sessionId, a.got[0].sessionId);
    const r2 = await (await sendIt(k.id, "coordinator")).json();
    assert.equal(r2.ok, true);
    assert.deepEqual([a.got[1].type, a.got[1].sessionId, a.got[1].text], ["message", "K", "Delegar el bug"]);
    assert.deepEqual(await listed(), []); // mandados: salen del tablero y quedan en el historial
    assert.equal((await sendIt(d.id, "new")).status, 409);
    const k2 = (await (await save({ prompt: "otra", machine: "mac", cwd: "/x" })).json()).draft;
    assert.deepEqual(await (await h.board(`/api/drafts/${k2.id}/delete`, { method: "POST", body: "{}" })).json(), { ok: true });
    assert.equal((await h.board(`/api/drafts/${k2.id}/delete`, { method: "POST", body: "{}" })).status, 404);
    a.stop();
  } finally { await h.s.close(); }
});

test("historial: los cierres de la conversación guardada y los borradores mandados, por día; valida días y zona", async () => {
  const h = await boot();
  try {
    const tok = h.store.addMachine("mac");
    const t = new Date().toISOString();
    await h.agentPost(tok, "/agent/snapshot", { machine: "mac", mode: "present", sessions: [SES("S1", { createdAt: t, updatedAt: t, appTitle: "Historial" })] });
    await h.agentPost(tok, "/agent/transcript", { sessionId: "S1", fromBytes: 0, toBytes: 10, images: [],
      entries: [{ kind: "tool", uuid: "u", at: t, side: false, toolUseId: "w", name: "mcp__ccd_turn__wrap_up", summary: "", input: JSON.stringify({ recap: "Listo el historial." }) }] });
    assert.equal((await h.board("/api/history?days=0&tz=UTC")).status, 400);
    assert.equal((await h.board("/api/history?days=7&tz=No/Existe")).status, 400);
    const r = await (await h.board("/api/history?days=7&tz=UTC")).json();
    assert.deepEqual(r.days[0].items.map((i: any) => [i.kind, i.title, i.text]), [["recap", "Historial", "Listo el historial."]]);
  } finally { await h.s.close(); }
});

test("menú «⋯»: cambia lo de la sesión, la bifurca en su máquina y la elimina con su conversación", async () => {
  const h = await boot();
  const tok = h.store.addMachine("mac");
  await h.agentPost(tok, "/agent/snapshot", { machine: "mac", mode: "present", sessions: [SES("S1", { cwd: "/Users/x/repo" }), SES("S2")] });
  try {
    const post = (p: string, b: object) => h.board(`/api/sessions/mac/${p}`, { method: "POST", body: JSON.stringify(b) });
    assert.deepEqual(await (await post("S1/meta", { pinned: true, title: "Nombre mío", parent: "S2" })).json(), { ok: true });
    const card = async (id: string) => (await (await h.board("/api/board")).json()).columns.flatMap((c: any) => c.cards).find((c: any) => c.sessionId === id);
    const c1 = await card("S1");
    assert.deepEqual([c1.pinned, c1.title, c1.parentSessionId], [true, "Nombre mío", "S2"]);
    assert.equal((await post("S1/meta", { parent: "S1" })).status, 400);
    assert.equal((await post("NO/meta", { pinned: true })).status, 404);
    // Bifurcar: una sesión nueva en la misma carpeta que retoma la conversación con otro id.
    assert.equal((await post("S1/fork", { prompt: "" })).status, 400);
    const a = fakeAgent(h.base, tok);
    await until(() => h.bus.connected("mac"));
    const f = await (await post("S1/fork", { prompt: "Probá otro enfoque", model: "", permissionMode: "plan" })).json();
    assert.equal(f.ok, true);
    assert.deepEqual([a.got[0].type, a.got[0].cwd, a.got[0].forkFrom, a.got[0].sessionId, a.got[0].prompt, a.got[0].name], ["create-session", "/Users/x/repo", "S1", f.sessionId, "Probá otro enfoque", "Nombre mío (copia)"]);
    // Eliminar: se va el registro y lo que guardaba el centro; lo que siga mandando la máquina se ignora.
    await h.agentPost(tok, "/agent/transcript", { sessionId: "S2", fromBytes: 0, toBytes: 5, entries: [{ kind: "user", at: "t", text: "x" }], images: [] });
    assert.deepEqual(await (await post("S2/delete", {})).json(), { ok: true });
    assert.equal(await card("S2"), undefined);
    assert.equal(h.transcripts.read("mac", "S2", 0, 10).total, 0);
    const again = await h.agentPost(tok, "/agent/transcript", { sessionId: "S2", fromBytes: 5, toBytes: 9, entries: [{ kind: "user", at: "t", text: "y" }], images: [] });
    assert.equal(again.status, 200);
    assert.equal(h.transcripts.read("mac", "S2", 0, 10).total, 0);
    assert.equal((await h.agentPost(tok, "/agent/usage", { sessionId: "S2", rows: [] })).status, 200);
    assert.deepEqual(h.transcripts.usage("mac", "S2"), []);
    a.stop();
  } finally { await h.s.close(); }
});

test("workspaces desde el tablero: crear, renombrar, asignar cuenta y proyecto; tarjetas, borradores y actividad dicen su workspace", async () => {
  const h = await boot();
  const tok = h.store.addMachine("mac");
  const t = new Date().toISOString();
  await h.agentPost(tok, "/agent/snapshot", { machine: "mac", mode: "present", sessions: [SES("S1", { project: "os", account: ".claude", createdAt: t, updatedAt: t }), SES("S2", { project: "casa", account: ".claude-personal", createdAt: t, updatedAt: t })] });
  try {
    const post = (p: string, b: unknown) => h.board(p, { method: "POST", body: JSON.stringify(b) });
    const board = async () => (await h.board("/api/board")).json();
    let b = await board();
    assert.deepEqual(b.workspaces, [{ id: "main", name: "Principal" }]);
    assert.deepEqual(b.accounts.map((a: any) => [a.account, a.workspace]), [[".claude", undefined], [".claude-personal", undefined]]);
    const ws = (await (await post("/api/workspaces", { name: "Personal" })).json()).workspace;
    assert.equal((await post("/api/workspaces", { name: "" })).status, 400);
    assert.deepEqual(await (await post("/api/accounts/workspace", { machine: "mac", account: ".claude-personal", workspace: ws.id })).json(), { ok: true });
    assert.equal((await post("/api/accounts/workspace", { machine: "mac", account: ".claude", workspace: "nope" })).status, 400);
    const v0 = b.assignmentVersion;
    b = await board();
    assert.ok(v0 && b.assignmentVersion && b.assignmentVersion !== v0, "el tablero manda la versión de las asignaciones, y cambia al mover una cuenta");
    const card = (id: string) => b.columns.flatMap((c: any) => c.cards).find((c: any) => c.sessionId === id);
    assert.deepEqual([card("S1").workspace, card("S2").workspace], ["main", ws.id]);
    assert.deepEqual(await (await post("/api/projects/os/workspace", { workspace: ws.id })).json(), { ok: true });
    await post(`/api/workspaces/${ws.id}`, { name: "Casa" });
    b = await board();
    assert.equal(card("S1").workspace, ws.id);
    assert.equal(b.workspaces[1].name, "Casa");
    const d = (await (await post("/api/drafts", { prompt: "x", machine: "mac", cwd: "/tmp/y", workspace: ws.id })).json()).draft;
    assert.equal((await board()).drafts.find((x: any) => x.id === d.id).workspace, ws.id);
    const act = async (w: string) => (await (await h.board(`/api/activity?days=7&tz=UTC&workspace=${w}`)).json()).totals.started;
    assert.deepEqual([await act("main"), await act(ws.id)], [0, 2]);
  } finally { await h.s.close(); }
});

test("carpetas y sesión hija desde el tablero", async () => {
  const h = await boot();
  const tok = h.store.addMachine("mac");
  await h.agentPost(tok, "/agent/snapshot", { machine: "mac", mode: "present", sessions: [SES("S1", { cwd: "/Users/x/repo" })] });
  try {
    const post = (p: string, b: unknown) => h.board(p, { method: "POST", body: JSON.stringify(b) });
    const f = (await (await post("/api/folders", { workspace: "main", name: "Clientes" })).json()).folder;
    assert.equal((await post("/api/folders", { workspace: "main", name: "" })).status, 400);
    assert.deepEqual(await (await post("/api/sessions/mac/S1/meta", { folder: f.id })).json(), { ok: true });
    let b = await (await h.board("/api/board")).json();
    assert.deepEqual(b.folders.map((x: any) => x.name), ["Clientes"]);
    assert.equal(b.columns.flatMap((c: any) => c.cards).find((c: any) => c.sessionId === "S1").folder, f.id);
    await post(`/api/folders/${f.id}`, { name: "Clientes UY" });
    assert.deepEqual(await (await post(`/api/folders/${f.id}/delete`, {})).json(), { ok: true });
    b = await (await h.board("/api/board")).json();
    assert.deepEqual([b.folders.length, b.columns.flatMap((c: any) => c.cards)[0].folder], [0, undefined]);
    // Sesión hija: nace en la misma carpeta de trabajo y con la madre ya puesta.
    const a = fakeAgent(h.base, tok);
    await until(() => h.bus.connected("mac"));
    assert.equal((await post("/api/sessions/mac/S1/child", { prompt: "" })).status, 400);
    const r = await (await post("/api/sessions/mac/S1/child", { prompt: "Revisá los tests", model: "", permissionMode: "default" })).json();
    assert.equal(r.ok, true);
    assert.deepEqual([a.got[0].type, a.got[0].cwd, a.got[0].parent, a.got[0].sessionId, a.got[0].prompt], ["create-session", "/Users/x/repo", "S1", r.sessionId, "Revisá los tests"]);
    a.stop();
  } finally { await h.s.close(); }
});

test("tablero: una sesión en «Te toca» cuyo cierre dejó una pregunta lleva asks", async () => {
  const h = await boot();
  const tok = h.store.addMachine("mac");
  await h.agentPost(tok, "/agent/snapshot", { machine: "mac", mode: "present", sessions: [SES("S1"), SES("S2")] });
  const wrap = (uuid: string, o: object) => ({ kind: "tool", uuid, at: "2026-12-03T10:05:00Z", side: false, name: "mcp__ccd_turn__wrap_up", input: JSON.stringify(o) });
  try {
    await h.agentPost(tok, "/agent/transcript", { sessionId: "S1", fromBytes: 0, toBytes: 9, entries: [wrap("w1", { recap: "Listo.", ask: "¿Le respondo?" })], images: [] });
    await h.agentPost(tok, "/agent/transcript", { sessionId: "S2", fromBytes: 0, toBytes: 9, entries: [wrap("w2", { recap: "Listo." })], images: [] });
    const b = await (await h.board("/api/board")).json();
    const yours = b.columns.find((c: { key: string }) => c.key === "yours").cards;
    assert.equal(yours.find((c: { sessionId: string }) => c.sessionId === "S1").asks, true);
    assert.equal(yours.find((c: { sessionId: string }) => c.sessionId === "S2").asks, undefined);
  } finally { await h.s.close(); }
});

test("el centro sirve el manifiesto y los íconos solo a la persona de la lista", async () => {
  const h = await boot();
  try {
    const m = await h.board("/manifest.webmanifest");
    assert.equal(m.status, 200);
    assert.match(m.headers.get("content-type") ?? "", /^application\/manifest\+json/);
    const j = await m.json();
    assert.equal(j.display, "standalone");
    assert.equal(j.start_url, "/");
    assert.deepEqual(j.icons.map((i: any) => i.sizes), ["192x192", "512x512"]);
    for (const [name, w] of [["icon-192", 192], ["icon-512", 512], ["apple-touch-icon", 180]] as const) {
      const r = await h.board(`/icons/${name}.png`);
      assert.equal(r.status, 200, name);
      assert.equal(r.headers.get("content-type"), "image/png");
      const b = Buffer.from(await r.arrayBuffer());
      assert.deepEqual([...b.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10], `${name}: no es PNG`);
      assert.equal(b.readUInt32BE(16), w, `${name}: ancho`);
    }
    assert.equal((await h.board("/manifest.webmanifest", {}, null)).status, 403);
    assert.equal((await h.board("/icons/icon-192.png", {}, "otro@x.com")).status, 403);
    const otherHost = await new Promise<number>((ok, ko) => http.get({ host: "127.0.0.1", port: h.s.address.port, path: "/manifest.webmanifest", headers: { host: "evil.example", "tailscale-user-login": USER } }, (r) => { r.resume(); ok(r.statusCode ?? 0); }).on("error", ko));
    assert.equal(otherHost, 403);
    assert.equal((await h.board("/icons/otro.png")).status, 404);
    assert.equal((await h.board("/icons/..%2fboard.html")).status, 404);
  } finally { await h.s.close(); }
});

test("cancel-queued y message-socket: sin id dan 400; con id viajan al agente", async () => {
  const h = await boot();
  const tok = h.store.addMachine("mac");
  await h.agentPost(tok, "/agent/snapshot", { machine: "mac", mode: "present", sessions: [SES("S1")] });
  try {
    const a = fakeAgent(h.base, tok);
    await until(() => h.bus.connected("mac"));
    for (const action of ["cancel-queued", "message-socket"]) {
      const bad = await h.board(`/api/sessions/mac/S1/${action}`, { method: "POST", body: JSON.stringify({}) });
      assert.equal(bad.status, 400);
      const r = await h.board(`/api/sessions/mac/S1/${action}`, { method: "POST", body: JSON.stringify({ id: "q-1" }) });
      assert.deepEqual(await r.json(), { ok: true });
    }
    assert.deepEqual(a.got.map((c: any) => [c.type, c.sessionId, c.queuedId]).slice(-2), [["cancel-queued", "S1", "q-1"], ["message-socket", "S1", "q-1"]]);
    a.stop();
  } finally { await h.s.close(); }
});

test("term-screen y term-input viajan al agente; term-input solo con una tecla o un texto", async () => {
  const h = await boot();
  const tok = h.store.addMachine("mac");
  await h.agentPost(tok, "/agent/snapshot", { machine: "mac", mode: "present", sessions: [SES("S1")] });
  try {
    const a = fakeAgent(h.base, tok);
    await until(() => h.bus.connected("mac"));
    const scr = await h.board("/api/sessions/mac/S1/term-screen", { method: "POST", body: "{}" });
    assert.deepEqual(await scr.json(), { ok: true });
    const bad = await h.board("/api/sessions/mac/S1/term-input", { method: "POST", body: JSON.stringify({ key: 5 }) });
    assert.equal(bad.status, 400);
    await h.board("/api/sessions/mac/S1/term-input", { method: "POST", body: JSON.stringify({ key: "Enter" }) });
    await h.board("/api/sessions/mac/S1/term-input", { method: "POST", body: JSON.stringify({ text: "hola" }) });
    assert.deepEqual(a.got.slice(-3).map((c: any) => [c.type, c.sessionId, c.key, c.text]),
      [["term-screen", "S1", undefined, undefined], ["term-input", "S1", "Enter", undefined], ["term-input", "S1", undefined, "hola"]]);
    a.stop();
  } finally { await h.s.close(); }
});
