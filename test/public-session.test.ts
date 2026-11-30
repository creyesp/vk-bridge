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
