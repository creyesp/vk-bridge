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
