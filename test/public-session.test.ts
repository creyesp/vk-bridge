import { test } from "node:test";
import assert from "node:assert/strict";
import { publicOf } from "../src/public-session.ts";

const base: any = {
  sessionId: "S", agent: "claude", cwd: "/x", project: "x", title: "t", titleGeneric: false, status: "In review",
  socket: "/tmp/s.sock", token: "TOKEN", archived: true, ended: false, updatedAt: "2026-11-30T00:00:00Z",
  createdAt: "2026-11-30T00:00:00Z", engaged: true, messages: [],
};

test("publicOf saca socket, token y archived, y conserva pending", () => {
  const out = publicOf({ ...base, pending: { requestId: "r", kind: "permission", actionable: true, tool: "Bash", createdAt: "2026-11-30T00:00:00Z" } });
  assert.ok(!("socket" in out)); assert.ok(!("token" in out)); assert.ok(!("archived" in out));
  assert.equal(out.pending?.requestId, "r");
  assert.ok(!JSON.stringify(out).includes("TOKEN"));
});

test("publicOf dice si la sesión acepta mensajes, sin mandar el socket", () => {
  assert.equal(publicOf(base).canMessage, true);
  assert.equal(publicOf({ ...base, socket: undefined }).canMessage, false);
  assert.equal(publicOf({ ...base, ended: true }).canMessage, false);
});

test("publicOf dice con qué cuenta de Claude corre (la carpeta de configuración), sin mandar la ruta", () => {
  assert.equal(publicOf({ ...base, transcriptPath: "/Users/x/.claude-personal/projects/-Users-x-repo/S.jsonl" }).account, ".claude-personal");
  assert.equal(publicOf({ ...base, transcriptPath: "/home/x/.claude/projects/-home-x/S.jsonl" }).account, ".claude");
  assert.equal(publicOf({ ...base, transcriptPath: "/raro/S.jsonl" }).account, undefined);
  assert.equal(publicOf(base).account, undefined);
  assert.ok(!JSON.stringify(publicOf({ ...base, transcriptPath: "/Users/x/.claude/projects/p/S.jsonl" })).includes("/Users/x"));
});

test("canMessage: una sesión de vk cerrada con su tmux se puede retomar; sin tmux, no", () => {
  assert.equal(publicOf({ ...base, ended: true, status: "Done", socket: undefined, tmux: "vkb-0123abcd" }).canMessage, true);
  assert.equal(publicOf({ ...base, ended: true, status: "Done" }).canMessage, false);
});

test("publicOf marca remoteCwd cuando la carpeta no existe en esta máquina (sesión de otra máquina vista desde la app)", () => {
  assert.equal(publicOf({ ...base, cwd: "/home/otro/repo" }, () => false).remoteCwd, true);
  assert.equal(publicOf({ ...base, cwd: "/x" }, () => true).remoteCwd, undefined);
  assert.equal(publicOf({ ...base, cwd: "" }, () => false).remoteCwd, undefined);
  assert.equal(publicOf({ ...base, cwd: "/home/otro/repo" }).remoteCwd, undefined);
});
