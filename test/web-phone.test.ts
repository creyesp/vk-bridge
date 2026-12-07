import { test } from "node:test";
import assert from "node:assert/strict";

// UX etapa 6: el celular. Decisiones sin DOM de web/phone.js.
const P = () => import("../src/web/phone.js");

test("navOpen: en el celular abrir una sesión empuja; de una sesión a otra reemplaza; la misma no hace nada", async () => {
  const { navOpen } = await P();
  assert.deepEqual(navOpen(null, "m/s1", "phone"), { op: "push", state: { vk: "session", sid: "m/s1" }, url: "#m/s1" });
  assert.deepEqual(navOpen({ vk: "base" }, "m/s1", "phone"), { op: "push", state: { vk: "session", sid: "m/s1" }, url: "#m/s1" });
  assert.deepEqual(navOpen({ vk: "session", sid: "m/s1" }, "m/s2", "phone"), { op: "replace", state: { vk: "session", sid: "m/s2" }, url: "#m/s2" }, "la pila no crece");
  assert.deepEqual(navOpen({ vk: "session", sid: "m/s1" }, "m/s1", "phone"), { op: "none" });
});

test("navOpen: en tablet, laptop y monitor reemplaza como antes (el panel siempre abierto llenaría la historia)", async () => {
  const { navOpen } = await P();
  for (const mode of ["tablet", "laptop", "monitor"]) assert.deepEqual(navOpen(null, "m/s1", mode), { op: "replace", state: null, url: "#m/s1" }, mode);
  // Abierta en el celular y la ventana creció: la entrada sigue siendo de una sesión, y cambiar de sesión la reemplaza.
  assert.deepEqual(navOpen({ vk: "session", sid: "m/s1" }, "m/s2", "laptop"), { op: "replace", state: { vk: "session", sid: "m/s2" }, url: "#m/s2" });
});

test("navClose: si arriba hay una sesión empujada vuelve atrás; si no, reemplaza sin hash", async () => {
  const { navClose, navOpen } = await P();
  assert.deepEqual(navClose({ vk: "session", sid: "m/s1" }), { op: "back" });
  assert.deepEqual(navClose(null), { op: "replace", state: null, url: "" });
  assert.deepEqual(navClose({ vk: "base" }), { op: "replace", state: { vk: "base" }, url: "" }, "la base conserva su marca");
  assert.deepEqual(navOpen({ vk: "session", sid: "m/s1" }, "", "phone"), { op: "back" }, "abrir «ninguna» es cerrar");
});

test("navPop: la entrada dice qué sesión queda abierta; sin marca, manda el hash (como antes)", async () => {
  const { navPop } = await P();
  assert.equal(navPop({ vk: "session", sid: "m/s1" }, "#otra"), "m/s1");
  assert.equal(navPop({ vk: "base" }, "#m/s1"), "", "la base es el tablero, sin sesión");
  assert.equal(navPop(null, "#m%2Fx/s1"), "m%2Fx/s1");
  assert.equal(navPop(null, ""), "");
});

test("navBoot: cargar en el celular con una sesión en la dirección arma la base debajo, así atrás no sale de la app", async () => {
  const { navBoot } = await P();
  assert.deepEqual(navBoot("phone", "m/s1", null), [
    { op: "replace", state: { vk: "base" }, url: "" },
    { op: "push", state: { vk: "session", sid: "m/s1" }, url: "#m/s1" },
  ]);
  assert.deepEqual(navBoot("phone", "m/s1", { vk: "session", sid: "m/s1" }), [], "recargar con la pila ya armada no la duplica");
  assert.deepEqual(navBoot("phone", "", null), []);
  assert.deepEqual(navBoot("laptop", "m/s1", null), []);
});

test("pagerIndex: la página más cerca del desplazamiento, dentro del rango", async () => {
  const { pagerIndex } = await P();
  assert.equal(pagerIndex(0, 375, 5), 0);
  assert.equal(pagerIndex(375, 375, 5), 1);
  assert.equal(pagerIndex(375 * 1.49, 375, 5), 1);
  assert.equal(pagerIndex(375 * 1.51, 375, 5), 2);
  assert.equal(pagerIndex(99999, 375, 5), 4);
  assert.equal(pagerIndex(-30, 375, 5), 0);
  assert.equal(pagerIndex(200, 0, 5), 0, "sin ancho medido, la primera");
  assert.equal(pagerIndex(200, 375, 0), 0);
});

test("PAGER_LABELS: las pestañas usan el nombre corto de cada columna", async () => {
  const { PAGER_LABELS } = await P();
  const { BOARD_COLUMNS } = await import("../src/web/board.js");
  for (const c of BOARD_COLUMNS) assert.ok(PAGER_LABELS[c.id], c.id);
  assert.equal(PAGER_LABELS.waiting, "Esperando");
});

test("swipeStart: espera 10 px y traba el eje; vertical es scroll; a la derecha con la fila cerrada no es suyo", async () => {
  const { swipeStart } = await P();
  assert.equal(swipeStart(-6, 3, false), "wait");
  assert.equal(swipeStart(-20, 4, false), "swipe");
  assert.equal(swipeStart(-8, -20, false), "pass", "más vertical que horizontal: es el scroll");
  assert.equal(swipeStart(-15, 15, false), "pass", "en diagonal pura gana el scroll");
  assert.equal(swipeStart(20, 2, false), "pass", "a la derecha con la fila cerrada: no hay nada que mostrar");
  assert.equal(swipeStart(20, 2, true), "swipe", "abierta, a la derecha la cierra");
});

test("swipeOffset y swipeEnd: corre entre 0 y el ancho de los botones; pasando 56 px abre, si no vuelve", async () => {
  const { swipeOffset, swipeEnd, SWIPE_OPEN_PX } = await P();
  assert.equal(SWIPE_OPEN_PX, 56);
  assert.equal(swipeOffset(-30, 0, 144), -30);
  assert.equal(swipeOffset(-400, 0, 144), -144);
  assert.equal(swipeOffset(40, 0, 144), 0);
  assert.equal(swipeOffset(30, -144, 144), -114, "abierta, se cierra desde donde estaba");
  assert.equal(swipeEnd(-55, 144), "close");
  assert.equal(swipeEnd(-56, 144), "open");
  assert.equal(swipeEnd(-144, 144), "open");
  assert.equal(swipeEnd(-80, 72), "open");
  assert.equal(swipeEnd(-10, 0), "close", "sin botones no abre nunca");
});

test("swipeActions: Esperar y Terminada; esperando da Retomar; terminada a mano da Reabrir; terminada sola no se desliza", async () => {
  const { swipeActions } = await P();
  const ids = (c: object) => swipeActions(c).map((a: { id: string }) => a.id);
  assert.deepEqual(ids({ col: "working" }), ["waiting", "done"]);
  assert.deepEqual(ids({ col: "yours" }), ["waiting", "done"]);
  assert.deepEqual(ids({ col: "waiting", manual: { state: "waiting", note: "Ana" } }), ["resume", "done"]);
  assert.deepEqual(ids({ col: "done", manual: { state: "done" } }), ["reopen"]);
  assert.deepEqual(ids({ col: "done" }), [], "terminó sola: no hay estado manual que sacar");
  assert.deepEqual(ids({ col: "working", archived: true }), [], "las archivadas no se marcan");
  // Con un permiso o una pregunta abiertos el centro la deja en Decidir aunque se marque: primero hay que contestar.
  assert.deepEqual(ids({ col: "yours", pending: { kind: "permission", actionable: true } }), []);
  assert.deepEqual(ids({ col: "yours", pending: { kind: "permission", actionable: false } }), ["waiting", "done"]);
  const [w, d] = swipeActions({ col: "working" });
  assert.deepEqual([w.label, w.state, w.tone], ["Esperar", "waiting", "waiting"]);
  assert.deepEqual([d.label, d.state, d.tone], ["Terminada", "done", "done"]);
  assert.equal(swipeActions({ col: "waiting", manual: { state: "waiting" } })[0].state, null);
  assert.ok(d.toast.length > 0);
});

test("undoOf: deshacer repone el estado manual y la nota de antes", async () => {
  const { undoOf } = await P();
  assert.deepEqual(undoOf({ col: "working" }), { state: null, note: "" });
  assert.deepEqual(undoOf({ col: "waiting", manual: { state: "waiting", note: "Espero a Ana" } }), { state: "waiting", note: "Espero a Ana" });
  assert.deepEqual(undoOf({ col: "done", manual: { state: "done" } }), { state: "done", note: "" });
});

test("tabbarState: qué botón queda marcado y el número de la Bandeja", async () => {
  const { tabbarState } = await P();
  assert.deepEqual(tabbarState("home", { decide: 2 }), { active: "home", badge: 2 });
  assert.equal(tabbarState("board", {}).active, "board");
  assert.equal(tabbarState("list", {}).active, "board", "Lista es otra forma del Tablero");
  assert.equal(tabbarState("activity", {}).active, "activity");
  for (const v of ["coord", "ideas", "history", "sched", "roadmap"]) assert.equal(tabbarState(v, {}).active, "more", v);
  assert.equal(tabbarState("home", {}).badge, 0);
});
