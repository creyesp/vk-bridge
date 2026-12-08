import { test } from "node:test";
import assert from "node:assert/strict";
import { boardView, resumeCommand, PALETTE } from "../src/board-view.ts";
import type { HubSession } from "../src/hub/store.ts";
import type { Machine } from "../src/hub/machines.ts";

const now = new Date("2026-11-30T12:00:00Z");
const r = (id: string, over: Partial<HubSession> = {}): HubSession => ({
  sessionId: id, machine: "mac", agent: "claude", cwd: "/Users/x/Projects/a", project: "a", title: `[Claude] ${id}`, titleGeneric: false,
  status: "In progress", ended: false, updatedAt: "2026-11-30T11:00:00Z", createdAt: "2026-11-30T10:00:00Z",
  archived: false, messages: [], origin: "app", engaged: true, canMessage: true, ...over,
});
const M = (name: string, over: Partial<Machine> = {}): Machine => ({ name, tokenHash: "h", revoked: false, mode: "present", ...over });
const all = (name: string) => true;

test("tres columnas con sus nombres y orden por updatedAt", () => {
  const v = boardView([
    r("A", { updatedAt: "2026-11-30T10:00:00Z" }), r("B", { updatedAt: "2026-11-30T11:30:00Z" }),
    r("C", { status: "In review" }), r("D", { status: "Done", ended: true, updatedAt: "2026-11-30T09:00:00Z" }),
  ], [M("mac")], all, now, {});
  assert.deepEqual(v.columns.map((c) => [c.key, c.label]), [["working", "Trabajando"], ["yours", "Te toca"], ["waiting", "Esperando a otros"], ["done", "Terminadas"]]);
  assert.deepEqual(v.columns[0].cards.map((c) => c.sessionId), ["B", "A"]);
  assert.deepEqual(v.columns[1].cards.map((c) => c.sessionId), ["C"]);
  assert.deepEqual(v.columns[3].cards.map((c) => c.sessionId), ["D"]);
});

test("Done de más de 24 h, archivadas y no engaged no aparecen", () => {
  const v = boardView([r("OLD", { status: "Done", updatedAt: "2026-11-29T11:59:00Z" }), r("ARCH", { archived: true }), r("Q", { engaged: false })], [M("mac")], all, now, {});
  assert.equal(v.columns.flatMap((c) => c.cards).length, 0);
});

test("filtros por proyecto, agente y máquina", () => {
  const recs = [r("A", { project: "zeta" }), r("B", { project: "alfa", agent: "codex" }), r("C", { project: "alfa", machine: "linux" })];
  const ms = [M("mac"), M("linux")];
  assert.deepEqual(boardView(recs, ms, all, now, {}).projects, ["alfa", "zeta"]);
  assert.deepEqual(boardView(recs, ms, all, now, { project: "alfa" }).columns[0].cards.map((c) => c.sessionId).sort(), ["B", "C"]);
  assert.deepEqual(boardView(recs, ms, all, now, { agent: "codex" }).columns[0].cards.map((c) => c.sessionId), ["B"]);
  assert.deepEqual(boardView(recs, ms, all, now, { machine: "linux" }).columns[0].cards.map((c) => c.sessionId), ["C"]);
});

test("un pedido accionable va a Te toca aunque la sesión esté trabajando", () => {
  const p = { requestId: "r", kind: "permission" as const, actionable: true, tool: "Bash", createdAt: now.toISOString() };
  const v = boardView([r("A", { pending: p })], [M("mac")], all, now, {});
  assert.equal(v.columns[1].cards[0].sessionId, "A");
  assert.equal(v.columns[1].cards[0].pending?.requestId, "r");
});

test("máquina desconectada: tarjeta marcada y sin mensajes", () => {
  const v = boardView([r("A")], [M("mac", { mode: "away" })], () => false, now, {});
  const c = v.columns[0].cards[0];
  assert.equal(c.machine, "mac");
  assert.equal(c.machineConnected, false);
  assert.equal(c.canMessage, false);
  assert.deepEqual(v.machines, [{ name: "mac", connected: false, mode: "away", folders: ["/Users/x/Projects/a"] }]);
});

test("las máquinas revocadas no se listan", () => {
  const v = boardView([], [M("mac"), M("old", { revoked: true })], all, now, {});
  assert.deepEqual(v.machines.map((m) => m.name), ["mac"]);
});

test("resumeCommand escapa comillas", () => {
  assert.equal(resumeCommand({ agent: "claude", cwd: "/a/it's", sessionId: "S" }), `cd '/a/it'\\''s' && claude --resume S`);
});

test("la tarjeta lleva cuántos pedidos hay en cola", () => {
  const p = { requestId: "x", kind: "permission" as const, actionable: true, tool: "Read", createdAt: "t" };
  const v = boardView([r("A", { pending: p, pendingCount: 3 })], [M("mac")], all, now, {});
  assert.equal(v.columns[1].cards[0].pendingCount, 3);
});

test("la tarjeta usa el título de la app, dice su madre y trae el color del proyecto", () => {
  const v = boardView([r("A", { appTitle: "Título de la app", parentSessionId: "M" } as any)], [M("mac")], all, now, {}, { a: "teal" });
  const c = v.columns[0].cards[0];
  assert.equal(c.title, "Título de la app");
  assert.equal(c.parentSessionId, "M");
  assert.equal(v.colors.a, "teal");
  const w = boardView([r("B", { project: "otro" })], [M("mac")], all, now, {});
  assert.ok(PALETTE.includes(w.colors.otro));
  assert.equal(w.colors.otro, boardView([r("C", { project: "otro" })], [M("mac")], all, now, {}).colors.otro);
});

test("cada máquina trae sus carpetas de Claude por uso reciente; una sesión en tmux se retoma con tmux attach", () => {
  const v = boardView([
    r("A", { cwd: "/u/viejo", updatedAt: "2026-11-30T08:00:00Z" }),
    r("B", { cwd: "/u/nuevo", updatedAt: "2026-11-30T11:00:00Z", tmux: "vkb-12345678" } as any),
    r("C", { cwd: "/u/viejo", updatedAt: "2026-11-30T09:00:00Z", archived: true }),
    r("D", { cwd: "/u/codex", agent: "codex" }),
  ], [M("mac")], all, now, {});
  assert.deepEqual(v.machines[0].folders, ["/u/nuevo", "/u/viejo"]);
  assert.equal(v.columns[0].cards.find((c) => c.sessionId === "B")!.resume, "tmux attach -t vkb-12345678");
});

test("estado manual: Esperando a otros y Terminada por mí mueven la tarjeta; un permiso pendiente gana", () => {
  const w = { state: "waiting" as const, note: "feedback de Agus", at: "2026-11-30T11:30:00Z" };
  const v = boardView([
    r("W", { status: "In review", manual: w }),
    r("P", { status: "In review", manual: w, pending: { requestId: "x", kind: "permission", actionable: true } as any }),
    r("F", { status: "In review", manual: { state: "done", note: "", at: "2026-11-30T11:50:00Z" }, updatedAt: "2026-11-30T11:55:00Z" }),
    r("FOLD", { status: "In review", manual: { state: "done", note: "", at: "2026-11-29T10:00:00Z" }, updatedAt: "2026-11-29T10:00:00Z" }),
  ], [M("mac")], all, now, {});
  const col = (k: string) => v.columns.find((c) => c.key === k)!.cards.map((c) => c.sessionId);
  assert.deepEqual(col("waiting"), ["W"]);
  assert.deepEqual(col("yours"), ["P"]);
  assert.deepEqual(col("done"), ["F"]);
  assert.deepEqual(v.columns.find((c) => c.key === "waiting")!.cards[0].manual, w);
});

test("con archived, el tablero muestra solo las archivadas, de cualquier fecha; la tarjeta dice si coordina", () => {
  const ss = [r("VIVA", { coordinator: true }), r("ARCH", { archived: true, status: "Done", updatedAt: "2026-10-01T10:00:00Z" })];
  const normal = boardView(ss, [M("mac")], all, now, {});
  assert.deepEqual(normal.columns.flatMap((c) => c.cards).map((c) => [c.sessionId, c.coordinator]), [["VIVA", true]]);
  const arch = boardView(ss, [M("mac")], all, now, { archived: true });
  assert.deepEqual(arch.columns.flatMap((c) => c.cards).map((c) => [c.sessionId, c.archived]), [["ARCH", true]]);
});

test("una sesión detectada sin hooks lleva la marca en la tarjeta", () => {
  const v = boardView([r("A", { detected: true, canMessage: false } as any), r("B")], [M("mac")], all, now, {});
  const cards = v.columns.flatMap((c) => c.cards);
  assert.equal(cards.find((c) => c.sessionId === "A")!.detected, true);
  assert.equal(cards.find((c) => c.sessionId === "B")!.detected, undefined);
});

test("con allDone se ven todas las terminadas, no solo las de las últimas 24 h", () => {
  const old = r("V", { status: "Done", ended: true, updatedAt: "2026-10-01T09:00:00Z" });
  const ids = (f: object) => boardView([old, r("A")], [M("mac")], all, now, f).columns.flatMap((c) => c.cards).map((c) => c.sessionId);
  assert.deepEqual(ids({}), ["A"]);
  assert.deepEqual(ids({ allDone: true }).sort(), ["A", "V"]);
});

test("toCard pasa la cola de mensajes y si la sesión se retoma con un mensaje", async () => {
  const { toCard } = await import("../src/board-view.ts");
  const q = [{ id: "a", text: "hola", at: "2026-12-07T12:00:00Z" }];
  const base: any = { sessionId: "S", machine: "m", agent: "claude", cwd: "/x", project: "x", title: "t", updatedAt: "2026-12-07T12:00:00Z", messages: [], canMessage: true, workspace: "main" };
  assert.deepEqual(toCard({ ...base, queued: q }, true).queued, q);
  assert.equal(toCard({ ...base, ended: true, tmux: "vkb-x" }, true).resumable, true);
  assert.equal(toCard({ ...base, ended: false, tmux: "vkb-x" }, true).resumable, undefined);
});

test("las carpetas de una máquina no incluyen las de sesiones cuya carpeta no está en esa máquina", () => {
  const v = boardView([
    r("A", { cwd: "/u/aca", updatedAt: "2026-11-30T08:00:00Z" }),
    r("B", { cwd: "/home/otro/repo", updatedAt: "2026-11-30T11:00:00Z", remoteCwd: true } as any),
  ], [M("mac")], all, now, {});
  assert.deepEqual(v.machines[0].folders, ["/u/aca"]);
  assert.equal(v.columns[0].cards.find((c) => c.sessionId === "B")!.remoteCwd, true);
});

test("la tarjeta dice si los mensajes van por el tmux de vk", () => {
  const v = boardView([r("A", { tmux: "vkb-12345678" } as any), r("B", {})], [M("mac")], all, now, {});
  const cards = v.columns.flatMap((c) => c.cards);
  assert.equal(cards.find((c) => c.sessionId === "A")!.viaTmux, true);
  assert.equal(cards.find((c) => c.sessionId === "B")!.viaTmux, undefined);
});
