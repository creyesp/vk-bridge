import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { State } from "../../src/state.ts";
import { MessageQueue } from "../../src/agent/queue.ts";
import type { Run } from "../../src/agent/tmux.ts";

const fx = (n: string) => readFileSync(new URL(`../fixtures/claude-screens/${n}.txt`, import.meta.url), "utf8");
const SID = "0123abcd-1111-4222-8333-444455556666";
const now = () => new Date("2026-12-07T12:00:00Z");

function setup(opts: { screen?: string; alive?: boolean; pending?: number; path?: string } = {}) {
  const path = opts.path ?? join(mkdtempSync(join(tmpdir(), "vkq-")), "state.json");
  const state = State.load(path);
  if (!state.get(SID)) state.set(SID, { sessionId: SID, agent: "claude", cwd: "/x", project: "x", title: "t", titleGeneric: false, status: "In review",
    ended: false, updatedAt: "2026-12-07T11:00:00Z", createdAt: "2026-12-07T11:00:00Z", archived: false, engaged: true, messages: [], tmux: "vkb-0123abcd" });
  const env = { screen: opts.screen ?? fx("idle"), alive: opts.alive ?? true, pending: opts.pending ?? 0, pasted: [] as string[], captures: 0 };
  const run: Run = async (_f, args, input) => {
    if (args[0] === "has-session") return { code: env.alive ? 0 : 1, stdout: "" };
    if (args[0] === "capture-pane") { env.captures++; return { code: 0, stdout: env.screen }; }
    if (args[0] === "load-buffer") env.pasted.push(input ?? "");
    await new Promise((r) => setTimeout(r, 5));
    return { code: 0, stdout: "" };
  };
  const changes: string[] = [];
  const q = new MessageQueue({ state, pending: { count: () => env.pending }, run, tmuxBin: "tmux", now, sleep: async () => {}, onChange: (s) => changes.push(s) });
  return { state, q, env, path, changes };
}

test("sesión quieta y sin pedido: pega una vez, vacía la cola y lo anota como enviado", async () => {
  const { state, q, env } = setup();
  assert.deepEqual(q.enqueue(SID, "hola"), { ok: true, queued: true });
  await q.drain(SID);
  assert.deepEqual(env.pasted, ["hola"]);
  assert.deepEqual(state.get(SID)!.queued, []);
  const last = state.get(SID)!.messages.at(-1)!;
  assert.equal(last.text, "hola"); assert.equal(last.ok, true);
});

test("con un diálogo en pantalla no pega; al cerrarse, sí", async () => {
  const { state, q, env } = setup({ screen: fx("permission") });
  q.enqueue(SID, "hola"); await q.drain(SID);
  assert.deepEqual(env.pasted, []);
  assert.equal(state.get(SID)!.queued!.length, 1);
  env.screen = fx("idle"); await q.drain(SID);
  assert.deepEqual(env.pasted, ["hola"]);
});

test("con un pedido abierto en vk no pega aunque la pantalla esté libre", async () => {
  const { q, env } = setup({ pending: 1 });
  q.enqueue(SID, "hola"); await q.drain(SID);
  assert.deepEqual(env.pasted, []);
});

test("tres mensajes salen en orden, mirando la pantalla antes de cada uno", async () => {
  const { q, env } = setup({ pending: 1 });
  for (const t of ["uno", "dos", "tres"]) q.enqueue(SID, t);
  await q.drain(SID);
  env.pending = 0; env.captures = 0; await q.drain(SID);
  assert.deepEqual(env.pasted, ["uno", "dos", "tres"]);
  assert.ok(env.captures >= 3);
});

test("el mensaje 21 se rechaza", () => {
  const { q } = setup({ pending: 1 });
  for (let i = 0; i < 20; i++) assert.equal(q.enqueue(SID, `m${i}`).ok, true);
  assert.deepEqual(q.enqueue(SID, "m20"), { ok: false, reason: "hay demasiados mensajes esperando" });
});

test("dos vaciados a la vez pegan cada mensaje una sola vez", async () => {
  const { q, env } = setup({ pending: 1 });
  q.enqueue(SID, "uno"); q.enqueue(SID, "dos");
  await q.drain(SID);
  env.pending = 0;
  await Promise.all([q.drain(SID), q.drain(SID), q.drainAll()]);
  assert.deepEqual(env.pasted, ["uno", "dos"]);
});

test("si el tmux ya no existe, los mensajes quedan como no enviados y la sesión cerrada", async () => {
  const { state, q, env } = setup({ pending: 1 });
  q.enqueue(SID, "uno"); q.enqueue(SID, "dos");
  await q.drain(SID);
  env.alive = false; env.pending = 0; await q.drain(SID);
  const r = state.get(SID)!;
  assert.deepEqual(r.queued, []);
  assert.equal(r.ended, true);
  assert.deepEqual(r.messages.slice(-2).map((m) => [m.text, m.ok, m.reason]), [["uno", false, "la sesión se cerró antes de mandarlo"], ["dos", false, "la sesión se cerró antes de mandarlo"]]);
});

test("cancel saca el mensaje; uno que ya no está responde «ya se mandó»", async () => {
  const { state, q } = setup({ pending: 1 });
  q.enqueue(SID, "uno");
  const id = state.get(SID)!.queued![0].id;
  assert.deepEqual(q.cancel(SID, id), { ok: true });
  assert.deepEqual(state.get(SID)!.queued, []);
  assert.deepEqual(q.cancel(SID, id), { ok: false, reason: "ya se mandó" });
});

test("cancelar el mensaje que se está pegando responde «ya se mandó»", async () => {
  const { state, q } = setup();
  q.enqueue(SID, "uno");
  const id = state.get(SID)!.queued![0].id;
  const d = q.drain(SID);
  await new Promise((r) => setTimeout(r, 1));
  assert.deepEqual(q.cancel(SID, id), { ok: false, reason: "ya se mandó" });
  await d;
});

test("take saca el mensaje y lo devuelve", () => {
  const { state, q } = setup({ pending: 1 });
  q.enqueue(SID, "uno");
  const id = state.get(SID)!.queued![0].id;
  assert.equal(q.take(SID, id)!.text, "uno");
  assert.equal(q.take(SID, id), null);
});

test("la cola guardada se carga de nuevo y drainAll la vacía", async () => {
  const a = setup({ pending: 1 });
  a.q.enqueue(SID, "persistido");
  const b = setup({ path: a.path });
  await b.q.drainAll();
  assert.deepEqual(b.env.pasted, ["persistido"]);
});

test("queueCommand: cancel-queued saca el mensaje; message-socket lo saca y lo entrega por el socket", async () => {
  const { queueCommand } = await import("../../src/agent/queue.ts");
  const { state, q } = setup({ pending: 1 });
  q.enqueue(SID, "uno"); q.enqueue(SID, "dos");
  const [a, b] = state.get(SID)!.queued!.map((m) => m.id);
  const viaSocket: string[] = [];
  const socket = async (sid: string, text: string) => { viaSocket.push(`${sid}:${text}`); return { ok: true as const }; };
  assert.deepEqual(await queueCommand({ type: "cancel-queued", sessionId: SID, id: a }, q, socket), { ok: true });
  assert.deepEqual(await queueCommand({ type: "message-socket", sessionId: SID, id: b }, q, socket), { ok: true });
  assert.deepEqual(viaSocket, [`${SID}:dos`]);
  assert.deepEqual(state.get(SID)!.queued, []);
  for (const type of ["cancel-queued", "message-socket"] as const)
    assert.deepEqual(await queueCommand({ type, sessionId: SID, id: a }, q, socket), { ok: false, reason: "ya se mandó" });
});

test("si aparece un diálogo entre el pegado y el Enter, no manda Enter; lo manda cuando la sesión vuelve a estar libre", async () => {
  const { state, q, env } = setup({ pending: 1 });
  q.enqueue(SID, "hola"); await q.drain(SID);
  // La primera captura está libre; la segunda (antes del Enter) muestra el permiso.
  const screens = [fx("idle"), fx("permission")];
  const keys: string[][] = [];
  (q as any).d.run = async (_f: string, args: string[], input?: string) => {
    if (args[0] === "has-session") return { code: 0, stdout: "" };
    if (args[0] === "capture-pane") return { code: 0, stdout: screens.length ? screens.shift()! : env.screen };
    if (args[0] === "load-buffer") env.pasted.push(input ?? "");
    if (args[0] === "send-keys") keys.push(args);
    return { code: 0, stdout: "" };
  };
  env.pending = 0; env.screen = fx("permission");
  await q.drain(SID);
  assert.deepEqual(env.pasted, ["hola"]);
  assert.deepEqual(keys, []);
  assert.equal(state.get(SID)!.queued![0].pasted, true);
  env.screen = fx("idle");
  await q.drain(SID);
  assert.deepEqual(env.pasted, ["hola"]); // no lo vuelve a pegar
  assert.equal(keys.length, 1);
  assert.deepEqual(state.get(SID)!.queued, []);
  assert.equal(state.get(SID)!.messages.at(-1)!.ok, true);
});

test("message-socket: si el socket no entrega, el mensaje vuelve a la cola en vez de perderse", async () => {
  const { queueCommand } = await import("../../src/agent/queue.ts");
  const { state, q } = setup({ pending: 1 });
  q.enqueue(SID, "uno");
  const id = state.get(SID)!.queued![0].id;
  const r = await queueCommand({ type: "message-socket", sessionId: SID, id }, q, async () => ({ ok: false as const, reason: "la sesión no acepta mensajes" }));
  assert.deepEqual(r, { ok: false, reason: "la sesión no acepta mensajes" });
  assert.deepEqual(state.get(SID)!.queued!.map((m) => m.text), ["uno"]);
});
