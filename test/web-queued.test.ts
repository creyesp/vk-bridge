import { test } from "node:test";
import assert from "node:assert/strict";

// Mensajes por tmux (spec 2026-12-07): qué dice el tablero de cada mensaje que espera en la cola.
const Q = () => import("../src/web/queued.js");
const T0 = new Date("2026-12-07T12:00:00Z");
const at = (min: number) => new Date(T0.getTime() + min * 60_000);
const card = (o: Record<string, unknown> = {}) => ({ queued: [{ id: "a", text: "hola", at: T0.toISOString() }], ...o });
const PERM = { requestId: "r", kind: "permission", actionable: true, tool: "Bash", createdAt: T0.toISOString() };

test("con un pedido abierto: «Se manda cuando contestes el permiso», nunca trabado", async () => {
  const { queuedView } = await Q();
  for (const min of [0, 30]) assert.deepEqual(queuedView(card({ pending: PERM }), at(min)), [{ id: "a", text: "hola", note: "Se manda cuando contestes el permiso", stuck: false }]);
});

test("sin pedido: espera, y desde los 10 minutos «No se pudo pegar»", async () => {
  const { queuedView } = await Q();
  assert.deepEqual(queuedView(card(), at(9)), [{ id: "a", text: "hola", note: "Esperando que la sesión esté libre", stuck: false }]);
  assert.deepEqual(queuedView(card(), at(10)), [{ id: "a", text: "hola", note: "No se pudo pegar", stuck: true }]);
});

test("sin cola, nada", async () => {
  const { queuedView } = await Q();
  assert.deepEqual(queuedView({}, T0), []);
  assert.deepEqual(queuedView({ queued: [] }, T0), []);
});

test("placeholder: una sesión que se retoma lo dice", async () => {
  const { composerPlaceholder } = await Q();
  assert.equal(composerPlaceholder({ resumable: true, agent: "claude" }), "Retoma la sesión con este mensaje");
  assert.equal(composerPlaceholder({ agent: "claude" }), null);
});

test("deliveryNote: con tmux de vk llega como escrito ahí; si no, como mensaje de otra sesión", async () => {
  const { deliveryNote } = await Q();
  assert.equal(deliveryNote({ machine: "mac", viaTmux: true }), "mac · le llega como si lo escribieras ahí");
  assert.equal(deliveryNote({ machine: "mac", viaTmux: true, resumable: true }), "mac · la retoma con tu mensaje");
  assert.equal(deliveryNote({ machine: "mac" }), "mac · le llega como de otra sesión");
});
