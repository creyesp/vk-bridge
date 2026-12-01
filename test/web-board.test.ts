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
