import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startHubServer } from "../../src/hub/server.ts";
import { CommandBus } from "../../src/hub/commands.ts";
import { HubStore } from "../../src/hub/store.ts";
import { RoadmapStore } from "../../src/hub/roadmap-store.ts";

const J = { "content-type": "application/json" };
const USER = "cesar@example.com";
const NOW = new Date("2026-12-03T12:00:00Z");

async function boot() {
  const d = mkdtempSync(join(tmpdir(), "vkrs-"));
  const store = HubStore.load(join(d, "hub-state.json"));
  const roadmap = RoadmapStore.load(join(d, "hub-roadmap.json"));
  const s = await startHubServer({ port: 0, store, bus: new CommandBus(), allowedUsers: [USER], roadmap, now: () => NOW });
  const base = `http://127.0.0.1:${s.address.port}`;
  const board = (path: string, body?: unknown, user: string | null = USER) =>
    fetch(`${base}${path}`, body === undefined ? { headers: user ? { "tailscale-user-login": user } : {} }
      : { method: "POST", body: JSON.stringify(body), headers: { ...J, origin: base, ...(user ? { "tailscale-user-login": user } : {}) } });
  const agent = (token: string, path: string, body?: unknown) =>
    fetch(`${base}${path}`, body === undefined ? { headers: { authorization: `Bearer ${token}` } } : { method: "POST", headers: { ...J, authorization: `Bearer ${token}` }, body: JSON.stringify(body) });
  return { s, store, roadmap, board, agent };
}
const SES = (id: string, extra: object = {}) => ({ sessionId: id, agent: "claude", cwd: "/x", project: "pulso", title: id, titleGeneric: false,
  status: "In review", ended: false, updatedAt: "2026-12-01T12:00:00Z", createdAt: "2026-12-01T12:00:00Z", engaged: true, messages: [], canMessage: true, ...extra });

test("el tablero crea un producto y lo lee por workspace", async () => {
  const h = await boot();
  try {
    const r = await h.board("/api/roadmap", { op: "product.create", workspace: "main", name: "Plauz", fronts: ["desarrollo"] });
    assert.equal(r.status, 200);
    const pr = (await r.json()).product;
    assert.equal(pr.updatedBy, "board:cesar@example.com");
    const got = await (await h.board("/api/roadmap?workspace=main")).json();
    assert.deepEqual(got.products.map((p: any) => p.name), ["Plauz"]);
    const otro = await (await h.board("/api/roadmap?workspace=otro")).json();
    assert.deepEqual(otro.products, []);
  } finally { await h.s.close(); }
});

test("usuario fuera de la lista, op inválida e id inexistente", async () => {
  const h = await boot();
  try {
    assert.equal((await h.board("/api/roadmap?workspace=main", undefined, "otro@x.com")).status, 403);
    const bad = await h.board("/api/roadmap", { op: "product.create", workspace: "nada", name: "X" });
    assert.equal(bad.status, 400);
    assert.match((await bad.json()).reason, /workspace/);
    assert.equal((await h.board("/api/roadmap", { op: "task.update", id: "zz", title: "x" })).status, 404);
  } finally { await h.s.close(); }
});

test("una máquina escribe y lee con su token", async () => {
  const h = await boot();
  try {
    const tok = h.store.addMachine("mac");
    const r = await h.agent(tok, "/agent/roadmap", { op: "product.create", workspace: "main", name: "Plauz" });
    assert.equal(r.status, 200);
    assert.equal((await r.json()).product.updatedBy, "machine:mac");
    const g = await h.agent(tok, "/agent/roadmap?workspace=main");
    assert.equal((await g.json()).products.length, 1);
    assert.equal((await h.agent("malo", "/agent/roadmap", { op: "product.create" })).status, 401);
  } finally { await h.s.close(); }
});

test("la bandeja trae sesiones recientes sin iniciativa del producto de su proyecto", async () => {
  const h = await boot();
  try {
    h.store.applySnapshot("mac", "present", [SES("s1"), SES("s2", { updatedAt: "2026-10-01T12:00:00Z" }), SES("s3", { project: "otro" })] as any, NOW);
    const pr = (await (await h.board("/api/roadmap", { op: "product.create", workspace: "main", name: "Plauz", projects: ["pulso"] })).json()).product;
    let got = await (await h.board("/api/roadmap?workspace=main")).json();
    assert.deepEqual(got.tray.map((t: any) => [t.sessionId, t.productId]).sort(), [["s1", pr.id], ["s3", pr.id]]);
    const i = (await (await h.board("/api/roadmap", { op: "initiative.create", productId: pr.id, name: "CLI" })).json()).initiative;
    await h.board("/api/roadmap", { op: "session.link", initiativeId: i.id, sessions: [{ machine: "mac", sessionId: "s1" }] });
    got = await (await h.board("/api/roadmap?workspace=main")).json();
    assert.deepEqual(got.tray.map((t: any) => t.sessionId), ["s3"]);
  } finally { await h.s.close(); }
});

test("el centro sirve /web/roadmap.js", async () => {
  const h = await boot();
  try {
    const r = await h.board("/web/roadmap.js");
    assert.equal(r.status, 200);
    assert.match(await r.text(), /export function pct/);
  } finally { await h.s.close(); }
});

test("el centro sirve /web/roadmap-ui.js, la vista de la pestaña", async () => {
  const h = await boot();
  try {
    const r = await h.board("/web/roadmap-ui.js");
    assert.equal(r.status, 200);
    assert.match(await r.text(), /export function mountRoadmap/);
  } finally { await h.s.close(); }
});

test("el centro sirve /web/roadmap-edit.js, la edición de la pestaña", async () => {
  const h = await boot();
  try {
    const r = await h.board("/web/roadmap-edit.js");
    assert.equal(r.status, 200);
    assert.match(await r.text(), /export function makeEditor/);
  } finally { await h.s.close(); }
});
