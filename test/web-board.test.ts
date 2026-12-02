import { test } from "node:test";
import assert from "node:assert/strict";
import { dropAction, yoursKind } from "../src/web/board.js";

test("dropAction: a «Esperando a otros» o «Terminadas» pone el estado; a «Te toca» lo saca; a «Trabajando» o a la misma columna, nada", () => {
  const c = (col: string, manual?: object) => ({ col, manual });
  assert.deepEqual(dropAction(c("yours"), "waiting"), { state: "waiting" });
  assert.deepEqual(dropAction(c("yours"), "done"), { state: "done" });
  assert.deepEqual(dropAction(c("waiting", { state: "waiting" }), "yours"), { state: null });
  assert.deepEqual(dropAction(c("done", { state: "done" }), "yours"), { state: null });
  assert.equal(dropAction(c("done"), "yours"), null); // se cerró sola: no hay nada que sacar
  assert.equal(dropAction(c("yours"), "working"), null);
  assert.equal(dropAction(c("waiting", { state: "waiting" }), "waiting"), null);
  assert.deepEqual(dropAction(c("waiting", { state: "waiting" }), "done"), { state: "done" });
});

test("yoursKind: un pedido pendiente es acción tuya; si no, terminó de responder", () => {
  assert.equal(yoursKind({ pending: { actionable: true } }), "action");
  assert.equal(yoursKind({ pending: { actionable: false } }), "action"); // pidió en la terminal: igual espera algo tuyo
  assert.equal(yoursKind({}), "replied");
});

test("sortCards: por prioridad (alta, media, baja, sin), y dentro de cada una lo más reciente arriba", async () => {
  const { sortCards } = await import("../src/web/board.js");
  const c = (id, priority, updatedAt, project = "p") => ({ sessionId: id, priority, updatedAt, project });
  const cards = [c("a", undefined, "2026-12-01T10:00:00Z"), c("b", "low", "2026-12-01T11:00:00Z"), c("c", "high", "2026-12-01T09:00:00Z"),
    c("d", "high", "2026-12-01T12:00:00Z"), c("e", "medium", "2026-12-01T08:00:00Z", "a")];
  assert.deepEqual(sortCards(cards, "priority").map((x) => x.sessionId), ["d", "c", "e", "b", "a"]);
  assert.deepEqual(sortCards(cards, "recent").map((x) => x.sessionId), ["d", "b", "a", "c", "e"]);
  assert.deepEqual(sortCards(cards, "oldest").map((x) => x.sessionId), ["e", "c", "a", "b", "d"]);
  assert.deepEqual(sortCards(cards, "project").map((x) => x.sessionId), ["e", "d", "c", "b", "a"]); // por proyecto, y adentro por prioridad
  assert.deepEqual(cards.map((x) => x.sessionId), ["a", "b", "c", "d", "e"]); // no toca la lista original
});

test("coordinatorGroups: cada coordinadora con sus descendientes de la misma máquina, repartidas por columna", async () => {
  const { coordinatorGroups } = await import("../src/web/board.js");
  const c = (id, o = {}) => ({ sessionId: id, machine: "mac", col: "working", updatedAt: "2026-12-01T10:00:00Z", project: "p", ...o });
  const all = [
    c("K", { coordinator: true }), c("h1", { parentSessionId: "K", col: "yours" }), c("n1", { parentSessionId: "h1", col: "done" }),
    c("h2", { parentSessionId: "K", col: "waiting", priority: "high" }), c("otra", { parentSessionId: "K", machine: "linux" }),
    c("K2", { coordinator: true, machine: "linux", priority: "high" }), c("suelta"),
  ];
  const g = coordinatorGroups(all, "priority");
  assert.deepEqual(g.map((x) => x.coord.sessionId), ["K2", "K"]);
  const k = g[1];
  assert.equal(k.total, 3);
  assert.deepEqual(Object.fromEntries(Object.entries(k.byCol).map(([col, xs]) => [col, xs.map((x) => x.sessionId)])),
    { working: [], yours: ["h1"], waiting: ["h2"], done: ["n1"] });
  assert.equal(g[0].total, 0); // «otra» dice venir de K, pero K es de mac y ella de linux: no es su hija
});
