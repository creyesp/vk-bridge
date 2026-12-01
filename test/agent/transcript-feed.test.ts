import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, appendFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { findTranscript, readNew, TranscriptFeed } from "../../src/agent/transcript-feed.ts";
import { State } from "../../src/state.ts";
import { publicOf } from "../../src/public-session.ts";

const L = (uuid: string, text: string) => JSON.stringify({ type: "assistant", uuid, timestamp: "t", isSidechain: false, message: { role: "assistant", content: [{ type: "text", text }] } }) + "\n";

test("findTranscript arma la ruta con la carpeta codificada y prueba cada raíz", () => {
  const a = mkdtempSync(join(tmpdir(), "r1-")); const b = mkdtempSync(join(tmpdir(), "r2-"));
  const d = join(b, "projects", "-Users-x-my-repo--wt");
  mkdirSync(d, { recursive: true }); writeFileSync(join(d, "S1.jsonl"), "");
  assert.equal(findTranscript("S1", "/Users/x/my.repo/.wt", [a, b]), join(d, "S1.jsonl"));
  assert.equal(findTranscript("S2", "/Users/x/my.repo/.wt", [a, b]), undefined);
  assert.equal(findTranscript("../x", "/Users/x", [a, b]), undefined);
});

test("readNew devuelve solo líneas completas y hasta dónde leyó", () => {
  const f = join(mkdtempSync(join(tmpdir(), "rn-")), "t.jsonl");
  writeFileSync(f, "uno\ndos\ntr");
  assert.deepEqual(readNew(f, 0, 1000), { lines: ["uno", "dos"], to: 8 });
  assert.deepEqual(readNew(f, 8, 1000), { lines: [], to: 8 });
  appendFileSync(f, "es\n");
  assert.deepEqual(readNew(f, 8, 1000), { lines: ["tres"], to: 13 });
  // Con un tope chico igual avanza al menos una línea entera.
  assert.deepEqual(readNew(f, 0, 2), { lines: ["uno"], to: 4 });
});

function setup() {
  const dir = mkdtempSync(join(tmpdir(), "tf-"));
  const tp = join(dir, "S1.jsonl");
  writeFileSync(tp, L("a", "hola") + L("b", "chau"));
  const state = State.load(join(dir, "state.json"));
  state.set("S1", { sessionId: "S1", agent: "claude", cwd: "/x", project: "x", title: "t", titleGeneric: false, status: "In review",
    ended: false, updatedAt: "t", createdAt: "t", archived: false, engaged: true, messages: [], transcriptPath: tp } as any);
  const hub: Record<string, { bytes: number; entries: any[] }> = {};
  const posts: any[] = [];
  const feed = new TranscriptFeed({
    state, roots: [],
    cursors: async () => Object.fromEntries(Object.entries(hub).map(([k, v]) => [k, v.bytes])),
    post: async (b) => {
      posts.push(b);
      if (b.reset) hub[b.sessionId] = { bytes: 0, entries: [] };
      const h = (hub[b.sessionId] ??= { bytes: 0, entries: [] });
      if (b.fromBytes !== h.bytes) return { status: 409, bytes: h.bytes };
      h.bytes = b.toBytes; h.entries.push(...b.entries);
      return { status: 200, bytes: h.bytes };
    },
  });
  return { tp, feed, hub, posts, state };
}

test("sincroniza la historia entera y después solo lo nuevo", async () => {
  const x = setup();
  await x.feed.connected();
  await x.feed.sync();
  assert.deepEqual(x.hub.S1.entries.map((e) => e.uuid), ["a", "b"]);
  await x.feed.sync();
  assert.equal(x.posts.length, 1);
  appendFileSync(x.tp, L("c", "otra"));
  await x.feed.sync();
  assert.deepEqual(x.hub.S1.entries.map((e) => e.uuid), ["a", "b", "c"]);
});

test("sin conexión no manda; al reconectar sigue desde donde el centro tiene", async () => {
  const x = setup();
  await x.feed.sync();
  assert.equal(x.posts.length, 0);
  await x.feed.connected(); await x.feed.sync();
  x.feed.disconnected();
  appendFileSync(x.tp, L("c", "otra"));
  await x.feed.sync();
  assert.equal(x.posts.length, 1);
  await x.feed.connected(); await x.feed.sync();
  assert.deepEqual(x.hub.S1.entries.map((e) => e.uuid), ["a", "b", "c"]);
});

test("un 409 corrige el cursor y no duplica", async () => {
  const x = setup();
  await x.feed.connected(); await x.feed.sync();
  x.hub.S1.bytes = 0; x.hub.S1.entries = []; // el centro perdió todo
  appendFileSync(x.tp, L("c", "otra"));
  await x.feed.sync(); await x.feed.sync();
  assert.deepEqual(x.hub.S1.entries.map((e) => e.uuid), ["a", "b", "c"]);
});

test("Codex y sesiones sin transcript se saltean; la ruta no viaja al centro", async () => {
  const x = setup();
  const r: any = x.state.get("S1");
  x.state.set("C1", { ...r, sessionId: "C1", agent: "codex" });
  x.state.set("S2", { ...r, sessionId: "S2", transcriptPath: undefined });
  await x.feed.connected(); await x.feed.sync();
  assert.deepEqual(Object.keys(x.hub), ["S1"]);
  assert.equal("transcriptPath" in publicOf(r), false);
});

test("I4: los tokens, sockets y rutas que conoce el agente nunca viajan, en ningún tipo de entrada", async () => {
  const x = setup();
  const r: any = x.state.get("S1");
  r.token = "tok-secreto-123"; r.socket = "/tmp/cc-socks/999.sock";
  appendFileSync(x.tp, L("c", `leí tok-secreto-123 y /tmp/cc-socks/999.sock y ${x.tp}`));
  await x.feed.connected(); await x.feed.sync();
  const sent = JSON.stringify(x.posts);
  assert.ok(!sent.includes("tok-secreto-123")); assert.ok(!sent.includes("999.sock")); assert.ok(!sent.includes(x.tp));
});

test("I3: si el transcript se achica, se manda de nuevo desde cero con reset", async () => {
  const x = setup();
  await x.feed.connected(); await x.feed.sync();
  writeFileSync(x.tp, L("n", "nuevo"));
  await x.feed.sync();
  const last = x.posts.at(-1);
  assert.equal(last.reset, true); assert.equal(last.fromBytes, 0);
});

test("I3: si cambia la ruta del transcript de la sesión, se manda de nuevo desde cero con reset", async () => {
  const x = setup();
  await x.feed.connected(); await x.feed.sync();
  const other = x.tp.replace("S1.jsonl", "otro.jsonl");
  writeFileSync(other, L("z", "otro archivo") + L("y", "más largo que el anterior para pasar el cursor viejo"));
  (x.state.get("S1") as any).transcriptPath = other;
  await x.feed.sync();
  assert.equal(x.posts.at(-1).reset, true);
});

test("I3: ante un 413 se reintenta el mismo tramo sin imágenes; ante un 500 se espera", async () => {
  const x = setup();
  let calls = 0;
  (x.feed as any).o.post = async (b: any) => { calls++; x.posts.push(b); return b.images.length ? { status: 413, bytes: 0 } : { status: 200, bytes: b.toBytes }; };
  const img = JSON.stringify({ type: "user", uuid: "i", timestamp: "t", message: { role: "user", content: [{ type: "image", source: { type: "base64", media_type: "image/png", data: "aGVsbG8=" } }, { type: "text", text: "foto" }] } }) + "\n";
  writeFileSync(x.tp, img);
  await x.feed.connected(); await x.feed.sync();
  assert.equal(calls, 2);
  assert.deepEqual(x.posts.at(-1).images, []);
  let fails = 0;
  (x.feed as any).o.post = async () => { fails++; return { status: 500, bytes: 0 }; };
  appendFileSync(x.tp, L("q", "más"));
  await x.feed.sync(); await x.feed.sync();
  assert.equal(fails, 1);
});

test("I3: una línea más larga que el tope se saltea y el resto sigue", () => {
  const f = join(mkdtempSync(join(tmpdir(), "rn-")), "t.jsonl");
  writeFileSync(f, "x".repeat(5000) + "\nok\n");
  assert.deepEqual(readNew(f, 0, 100, 1000), { lines: ["ok"], to: 5004, skipped: 1 });
});

test("la madre y el título de la app se guardan en el registro y se avisa una sola vez", async () => {
  const x = setup();
  appendFileSync(x.tp, JSON.stringify({ type: "derived-from", sessions: [{ id: "MADRE", via: "launch" }] }) + "\n" + JSON.stringify({ type: "agent-name", agentName: "Mi sesión" }) + "\n");
  const seen: string[] = [];
  (x.feed as any).o.onMeta = (sid: string) => seen.push(sid);
  await x.feed.connected(); await x.feed.sync();
  appendFileSync(x.tp, L("d", "más"));
  await x.feed.sync();
  const r: any = x.state.get("S1");
  assert.equal(r.parentSessionId, "MADRE"); assert.equal(r.appTitle, "Mi sesión");
  assert.deepEqual(seen, ["S1"]);
});
