import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, appendFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { UsageFeed } from "../../src/agent/usage-feed.ts";
import { State } from "../../src/state.ts";

const U = (id: string, out: number, model = "claude-opus-5-5") =>
  JSON.stringify({ type: "assistant", timestamp: "2026-12-01T10:05:00Z", message: { id, model, usage: { input_tokens: 1, output_tokens: out }, content: [] } }) + "\n";

function setup() {
  const dir = mkdtempSync(join(tmpdir(), "uf-"));
  const tp = join(dir, "S1.jsonl");
  writeFileSync(tp, U("m1", 10) + U("m1", 10));
  const state = State.load(join(dir, "state.json"));
  state.set("S1", { sessionId: "S1", agent: "claude", cwd: "/x", project: "x", title: "t", titleGeneric: false, status: "In review",
    ended: false, updatedAt: "t", createdAt: "t", archived: false, engaged: true, messages: [], transcriptPath: tp } as any);
  const posts: { sessionId: string; rows: any[] }[] = [];
  let status = 200;
  const feed = new UsageFeed({ state, post: async (b) => { posts.push(b); return status; } });
  return { dir, tp, feed, posts, setStatus: (s: number) => { status = s; } };
}

test("UsageFeed manda el total de la sesión, con los subagentes, solo cuando cambia", async () => {
  const { tp, feed, posts } = setup();
  await feed.sync();
  assert.equal(posts.length, 1);
  assert.equal(posts[0].sessionId, "S1");
  assert.equal(posts[0].rows[0].output, 10);
  await feed.sync();
  assert.equal(posts.length, 1); // nada nuevo
  const sub = join(tp.replace(/\.jsonl$/, ""), "subagents");
  mkdirSync(sub, { recursive: true });
  writeFileSync(join(sub, "agent-a1.jsonl"), U("s1", 5, "claude-haiku-5-5"));
  appendFileSync(tp, U("m2", 20));
  await feed.sync();
  assert.equal(posts.length, 2);
  assert.deepEqual(posts[1].rows.map((r) => [r.model, r.output]), [["claude-haiku-5-5", 5], ["claude-opus-5-5", 30]]);
});

test("UsageFeed reintenta si el centro no lo guardó, y reenvía todo al reconectar", async () => {
  const { feed, posts, setStatus } = setup();
  setStatus(500);
  await feed.sync();
  setStatus(200);
  await feed.sync();
  assert.equal(posts.length, 2);
  feed.resend();
  await feed.sync();
  assert.equal(posts.length, 3);
});

test("UsageFeed vuelve a contar desde cero si el archivo se achicó", async () => {
  const { tp, feed, posts } = setup();
  await feed.sync();
  writeFileSync(tp, U("m9", 7));
  await feed.sync();
  assert.deepEqual(posts.at(-1)!.rows.map((r) => r.output), [7]);
});

test("UsageFeed: una respuesta que la hija heredó de la madre cuenta una sola vez, en la sesión más vieja", async () => {
  const dir = mkdtempSync(join(tmpdir(), "uf2-"));
  const a = join(dir, "A.jsonl"), b = join(dir, "B.jsonl");
  writeFileSync(a, U("m1", 10));
  writeFileSync(b, U("m1", 10) + U("m2", 3)); // B arrancó con el historial de A
  const state = State.load(join(dir, "state.json"));
  const rec = (id: string, tp: string, createdAt: string) => ({ sessionId: id, agent: "claude", cwd: "/x", project: "x", title: "t", titleGeneric: false, status: "In review",
    ended: false, updatedAt: createdAt, createdAt, archived: false, engaged: true, messages: [], transcriptPath: tp } as any);
  state.set("B", rec("B", b, "2026-12-01T11:00:00Z")); // B primero en el estado, pero es más nueva
  state.set("A", rec("A", a, "2026-12-01T10:00:00Z"));
  const posts: Record<string, number[]> = {};
  const feed = new UsageFeed({ state, post: async (x) => { posts[x.sessionId] = x.rows.map((r) => r.output); return 200; } });
  await feed.sync();
  assert.deepEqual(posts, { A: [10], B: [3] });
});
