// UX etapa 4: tablero, tarjeta y filtros. Las decisiones de qué se ve, como funciones puras de web/board.js.
import { test } from "node:test";
import assert from "node:assert/strict";
import { foldedColumns, cardLines, cardState, shortAgo, filterPills, filterOptions, listGroups, BOARD_COLUMNS } from "../src/web/board.js";

const NOW = Date.parse("2026-12-07T12:00:00Z");
const ago = (min: number) => new Date(NOW - min * 60_000).toISOString();
const card = (o: object = {}) => ({ sessionId: "s", machine: "mbp-14", machineConnected: true, project: "atlas-api", title: "Migrar el login", col: "working", updatedAt: ago(4), agent: "claude", ...o });

test("BOARD_COLUMNS: las cinco columnas del tablero, en orden y sin Borradores (las ideas tienen su vista)", () => {
  assert.deepEqual(BOARD_COLUMNS.map((c) => c.id), ["working", "decide", "review", "waiting", "done"]);
  assert.deepEqual(BOARD_COLUMNS.map((c) => c.label), ["Trabajando", "Decidir", "Revisar", "Esperando a otros", "Terminadas"]);
  assert.ok(!BOARD_COLUMNS.some((c) => c.id === "drafts"));
});

test("foldedColumns: se pliegan las vacías y Terminadas; lo que elige la persona gana", () => {
  const cols = [{ id: "working", count: 3 }, { id: "decide", count: 0 }, { id: "review", count: 2 }, { id: "waiting", count: 0 }, { id: "done", count: 7 }];
  assert.deepEqual([...foldedColumns(cols)].sort(), ["decide", "done", "waiting"]);
  // La persona abrió Terminadas y plegó Revisar: se respeta en los dos sentidos.
  assert.deepEqual([...foldedColumns(cols, { done: false, review: true })].sort(), ["decide", "review", "waiting"]);
  // Una vacía que la persona abrió queda abierta.
  assert.deepEqual([...foldedColumns(cols, { decide: false })].sort(), ["done", "waiting"]);
  // Preferencias rotas o de columnas que no existen no rompen nada.
  assert.deepEqual([...foldedColumns(cols, { nope: true, working: "x" } as any)].sort(), ["decide", "done", "waiting"]);
  assert.deepEqual([...foldedColumns(cols, null as any)].sort(), ["decide", "done", "waiting"]);
});

test("shortAgo: el tiempo corto de la tarjeta (4 min, 2 h, 3 d)", () => {
  assert.equal(shortAgo(ago(0.2), NOW), "recién");
  assert.equal(shortAgo(ago(4), NOW), "4 min");
  assert.equal(shortAgo(ago(125), NOW), "2 h");
  assert.equal(shortAgo(ago(60 * 24 * 3 + 5), NOW), "3 d");
  assert.equal(shortAgo("no es fecha", NOW), "");
});

test("cardState: el ícono de la tarjeta sale de la columna, salvo un error, que se ve en cualquier columna abierta", () => {
  assert.equal(cardState(card()), "working");
  assert.equal(cardState(card({ col: "yours", pending: { actionable: true } })), "decide");
  assert.equal(cardState(card({ col: "yours" })), "review");
  assert.equal(cardState(card({ col: "waiting", manual: { state: "waiting" } })), "waiting");
  assert.equal(cardState(card({ col: "done" })), "done");
  assert.equal(cardState(card({ col: "yours", error: "no responde" })), "error");
  assert.equal(cardState(card({ col: "done", error: "viejo" })), "done"); // terminada es terminada
});

test("cardLines: tres líneas como máximo; la segunda solo si dice algo", () => {
  const w = cardLines(card({ priority: "high", title: "[Claude] Migrar el login" }), { now: NOW });
  assert.equal(w.state, "working");
  assert.equal(w.title, "Migrar el login"); // sin el prefijo del agente
  assert.equal(w.now, null); // «Trabajando» ya lo dice la columna y el ícono
  assert.deepEqual(w.meta, { project: "atlas-api", machine: "mbp-14", time: "4 min" });
  assert.equal(w.priority, "high");
  // El agente, el origen y la rama no van en la tarjeta.
  assert.doesNotMatch(JSON.stringify(w), /claude|Claude/);

  const perm = cardLines(card({ col: "yours", pending: { actionable: true, kind: "permission", tool: "Bash", description: "git push" }, pendingCount: 2 }), { now: NOW });
  assert.deepEqual(perm.now, { text: "Pide permiso: git push (2)", tone: "decide" });
  const q = cardLines(card({ col: "yours", pending: { actionable: true, kind: "question", questions: [{ question: "¿Squash o merge?" }] } }), { now: NOW });
  assert.deepEqual(q.now, { text: "Te pregunta: ¿Squash o merge?", tone: "decide" });
  assert.deepEqual(cardLines(card({ col: "yours", pending: { actionable: false, kind: "permission" } }), { now: NOW }).now, { text: "Pidió permiso en la sesión", tone: "decide" });
  assert.deepEqual(cardLines(card({ col: "yours", asks: true }), { now: NOW }).now, { text: "Te pregunta", tone: "decide" });
  assert.deepEqual(cardLines(card({ col: "yours" }), { now: NOW }).now, { text: "Respondió", tone: "review" });
  assert.deepEqual(cardLines(card({ col: "yours", error: "no responde" }), { now: NOW }).now, { text: "Falló: no responde", tone: "error" });
  assert.deepEqual(cardLines(card({ col: "waiting", manual: { state: "waiting", note: "Feedback de Lucía" } }), { now: NOW }).now, { text: "Feedback de Lucía", tone: "waiting" });
  assert.equal(cardLines(card({ col: "waiting", manual: { state: "waiting" } }), { now: NOW }).now, null);
  assert.equal(cardLines(card({ col: "done" }), { now: NOW }).now, null);
  // Desconectada: se dice, salvo en lo que marcó la persona (eso es de la tarea, no de la máquina).
  assert.deepEqual(cardLines(card({ machineConnected: false, col: "yours", pending: { actionable: true, kind: "permission", tool: "Bash" } }), { now: NOW }).now, { text: "Máquina desconectada", tone: "muted" });
  assert.deepEqual(cardLines(card({ machineConnected: false, col: "waiting", manual: { state: "waiting", note: "Ana" } }), { now: NOW }).now, { text: "Ana", tone: "waiting" });
});

test("cardLines: la coordinadora resume a sus hijas en la segunda línea, con la barra por estado", () => {
  const kids = { total: 4, working: 2, decide: 1, review: 0, waiting: 0, done: 1 };
  const l = cardLines(card({ coordinator: true, col: "yours" }), { now: NOW, kids });
  assert.deepEqual(l.now, { text: "4 sesiones · 2 trabajando · 1 decidir · 1 terminada", tone: "muted" });
  assert.deepEqual(l.bar, [{ state: "working", n: 2 }, { state: "decide", n: 1 }, { state: "done", n: 1 }]);
  // Si la coordinadora misma pide algo, eso gana: es lo urgente.
  assert.equal(cardLines(card({ coordinator: true, col: "yours", pending: { actionable: true, kind: "question" } }), { now: NOW, kids }).now?.tone, "decide");
  assert.deepEqual(cardLines(card({ coordinator: true }), { now: NOW, kids: { total: 1, working: 1, decide: 0, review: 0, waiting: 0, done: 0 } }).now, { text: "1 sesión · 1 trabajando", tone: "muted" });
  // Sin hijas todavía: nada que resumir.
  assert.equal(cardLines(card({ coordinator: true }), { now: NOW, kids: { total: 0 } }).now, null);
  assert.equal(cardLines(card(), { now: NOW }).bar, undefined);
});

test("cardLines: sin leer, fijada y las etiquetas chicas (loop, programada, sin hooks)", () => {
  const l = cardLines(card({ unread: true, pinned: true, loop: true, scheduled: "diaria", detected: true }), { now: NOW });
  assert.equal(l.unread, true);
  assert.equal(l.pinned, true);
  assert.deepEqual(l.tags.map((t: any) => t.key), ["scheduled", "loop", "detected"]);
  assert.deepEqual(l.tags.map((t: any) => t.text), ["diaria", "loop", "sin hooks"]);
  assert.deepEqual(cardLines(card(), { now: NOW }).tags, []);
});

test("filterPills: una píldora por filtro activo, en orden fijo, más la búsqueda y las archivadas", () => {
  const f = { status: [], project: ["atlas-api", "billing-web"], machine: ["mbp-14"], agent: ["codex"], kind: ["loop"] };
  assert.deepEqual(filterPills(f, "", {}), [
    { key: "project", label: "Proyecto", text: "atlas-api, billing-web" },
    { key: "machine", label: "Máquina", text: "mbp-14" },
    { key: "agent", label: "Agente", text: "Codex" },
    { key: "kind", label: "Tipo", text: "Con loop" },
  ]);
  assert.deepEqual(filterPills({ status: ["yours", "done"] }, "  passkeys ", { archived: true }), [
    { key: "status", label: "Estado", text: "Te toca, Terminadas" },
    { key: "q", label: "Contiene", text: "passkeys" },
    { key: "archived", label: "Archivadas", text: "" },
  ]);
  assert.deepEqual(filterPills({ status: [], project: [], machine: [], agent: [], kind: [] }, "", {}), []);
  // Un valor suelto (no lista) también cuenta, como en matchesFilters.
  assert.deepEqual(filterPills({ project: "docs-site" }, "", {}), [{ key: "project", label: "Proyecto", text: "docs-site" }]);
});

test("filterOptions: el buscador de «Filtrar» busca en los valores y en el nombre del filtro, sin tildes ni mayúsculas", () => {
  const groups = [
    { key: "status", label: "Estado", options: [{ value: "working", label: "Trabajando" }, { value: "done", label: "Terminadas" }] },
    { key: "project", label: "Proyecto", options: [{ value: "atlas-api", label: "atlas-api" }, { value: "billing-web", label: "billing-web" }] },
    { key: "machine", label: "Máquina", options: [{ value: "mbp-14", label: "mbp-14" }] },
  ];
  assert.equal(filterOptions(groups, ""), groups);
  assert.deepEqual(filterOptions(groups, "BILL").map((g: any) => [g.key, g.options.map((o: any) => o.value)]), [["project", ["billing-web"]]]);
  assert.deepEqual(filterOptions(groups, "maquina").map((g: any) => [g.key, g.options.length]), [["machine", 1]]); // el nombre del filtro trae todos sus valores
  assert.deepEqual(filterOptions(groups, "zzz"), []);
});

test("listGroups: la Lista agrupada por estado, de lo urgente a lo terminado, sin grupos vacíos", () => {
  const cs = [
    card({ sessionId: "w", col: "working" }), card({ sessionId: "d", col: "yours", pending: { actionable: true } }),
    card({ sessionId: "r1", col: "yours", updatedAt: ago(30) }), card({ sessionId: "r2", col: "yours", updatedAt: ago(5), priority: "high" }),
    card({ sessionId: "t", col: "done" }),
  ];
  const g = listGroups(cs, "recent");
  assert.deepEqual(g.map((x: any) => [x.id, x.label, x.items.map((c: any) => c.sessionId)]), [
    ["decide", "Decidir", ["d"]], ["review", "Revisar", ["r2", "r1"]], ["working", "Trabajando", ["w"]], ["done", "Terminadas", ["t"]],
  ]);
  assert.deepEqual(listGroups([], "priority"), []);
});
