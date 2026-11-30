import { test } from "node:test";
import assert from "node:assert/strict";
import { boardView } from "../src/board-view.ts";
import type { SessionRecord } from "../src/state.ts";

const now = new Date("2026-11-30T12:00:00Z");
const r = (id: string, over: Partial<SessionRecord> = {}): SessionRecord => ({
  sessionId: id, agent: "claude", cwd: "/Users/x/Projects/a", project: "a", title: `[Claude] ${id}`, titleGeneric: false,
  status: "In progress", ended: false, updatedAt: "2026-11-30T11:00:00Z", createdAt: "2026-11-30T10:00:00Z",
  archived: false, messages: [], socket: "/tmp/s.sock", token: "secret", origin: "app", engaged: true, ...over,
});

test("tres columnas con sus nombres y orden por updatedAt", () => {
  const v = boardView([
    r("A", { updatedAt: "2026-11-30T10:00:00Z" }), r("B", { updatedAt: "2026-11-30T11:30:00Z" }),
    r("C", { status: "In review" }), r("D", { status: "Done", ended: true, updatedAt: "2026-11-30T09:00:00Z" }),
  ], now, {});
  assert.deepEqual(v.columns.map((c) => [c.key, c.label]), [["working", "Trabajando"], ["yours", "Te toca"], ["done", "Terminadas"]]);
  assert.deepEqual(v.columns[0].cards.map((c) => c.sessionId), ["B", "A"]);
  assert.deepEqual(v.columns[1].cards.map((c) => c.sessionId), ["C"]);
  assert.deepEqual(v.columns[2].cards.map((c) => c.sessionId), ["D"]);
});

test("Done de más de 24 h y archivadas no aparecen", () => {
  const v = boardView([r("OLD", { status: "Done", updatedAt: "2026-11-29T11:59:00Z" }), r("ARCH", { archived: true })], now, {});
  assert.equal(v.columns.flatMap((c) => c.cards).length, 0);
});

test("filtros y lista de proyectos", () => {
  const recs = [r("A", { project: "zeta" }), r("B", { project: "alfa", agent: "codex" }), r("C", { project: "alfa" }), r("X", { project: "oculto", archived: true })];
  const v = boardView(recs, now, { project: "alfa" });
  assert.deepEqual(v.columns[0].cards.map((c) => c.sessionId).sort(), ["B", "C"]);
  assert.deepEqual(v.projects, ["alfa", "zeta"]);
  assert.deepEqual(boardView(recs, now, { agent: "codex" }).columns[0].cards.map((c) => c.sessionId), ["B"]);
});

test("canMessage", () => {
  const v = boardView([r("OK"), r("CX", { agent: "codex" }), r("END", { ended: true, status: "In review" }), r("NOSOCK", { socket: undefined })], now, {});
  const by = Object.fromEntries(v.columns.flatMap((c) => c.cards).map((c) => [c.sessionId, c.canMessage]));
  assert.deepEqual(by, { OK: true, CX: false, END: false, NOSOCK: false });
});

test("resume con comillas y sin secretos", () => {
  const v = boardView([r("S1", { cwd: "/Users/x/it's dir" }), r("C1", { agent: "codex", cwd: "/a" })], now, {});
  const cards = v.columns.flatMap((c) => c.cards);
  assert.equal(cards.find((c) => c.sessionId === "S1")!.resume, `cd '/Users/x/it'\\''s dir' && claude --resume S1`);
  assert.equal(cards.find((c) => c.sessionId === "C1")!.resume, `cd '/a' && codex resume C1`);
  const json = JSON.stringify(v);
  assert.ok(!json.includes("secret"));
  assert.ok(!json.includes("/tmp/s.sock"));
});

test("una sesión sin prompt ni respuesta no aparece", () => {
  const v = boardView([r("IDLE", { engaged: false }), r("REAL", { engaged: true })], now, {});
  assert.deepEqual(v.columns.flatMap((c) => c.cards).map((c) => c.sessionId), ["REAL"]);
  assert.deepEqual(boardView([r("IDLE", { engaged: false, project: "solo-ruido" })], now, {}).projects, []);
});
