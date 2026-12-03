import { test } from "node:test";
import assert from "node:assert/strict";
import { summarize, activity, dayKey } from "../src/activity.ts";

const e = (kind: string, at: string) => ({ kind, at });

test("summarize: turnos desde cada mensaje tuyo; los huecos de más de 10 min no cuentan como activos", () => {
  const s = summarize([
    e("compact", "2026-11-30T09:00:00Z"),
    e("user", "2026-11-30T10:00:00Z"), e("assistant", "2026-11-30T10:02:00Z"), e("tool", "2026-11-30T10:05:00Z"),
    e("result", "2026-11-30T10:40:00Z"), // 35 min esperando (un permiso): no es activo
    e("assistant", "2026-11-30T10:41:00Z"),
    e("user", "2026-12-01T09:00:00Z"), e("assistant", "2026-12-01T09:03:00Z"),
  ]);
  assert.equal(s.userCount, 2);
  assert.equal(s.first, "2026-11-30T09:00:00Z");
  assert.equal(s.last, "2026-12-01T09:03:00Z");
  assert.deepEqual(s.turns, [{ start: "2026-11-30T10:00:00Z", activeMs: 6 * 60e3 }, { start: "2026-12-01T09:00:00Z", activeMs: 3 * 60e3 }]);
  assert.deepEqual(s.hours, ["2026-11-30T09:00:00Z", "2026-11-30T10:00:00Z", "2026-12-01T09:00:00Z"]); // una marca por hora con actividad
});

test("dayKey usa la zona horaria pedida", () => {
  assert.equal(dayKey("2026-12-01T02:00:00Z", "America/Montevideo"), "2026-11-30");
  assert.equal(dayKey("2026-12-01T02:00:00Z", "UTC"), "2026-12-01");
});

test("activity: arrancadas, trabajadas, terminadas y horas por día, con medianas del período", () => {
  const now = new Date("2026-12-01T15:00:00Z");
  const a = { project: "os", machine: "mac", createdAt: "2026-11-30T10:00:00Z", finishedAt: "2026-12-01T12:00:00Z",
    summary: summarize([e("user", "2026-11-30T10:00:00Z"), e("assistant", "2026-11-30T10:04:00Z"), e("user", "2026-12-01T11:00:00Z"), e("assistant", "2026-12-01T11:02:00Z")]) };
  const b = { project: "dl", machine: "linux", createdAt: "2026-12-01T13:00:00Z",
    summary: summarize([e("user", "2026-12-01T13:00:00Z"), e("assistant", "2026-12-01T13:10:00Z")]) };
  const old = { project: "os", machine: "mac", createdAt: "2026-10-01T10:00:00Z" };
  const r = activity([a, b, old], { days: 2, tz: "UTC", now });
  assert.deepEqual(r.days.map((d) => d.date), ["2026-11-30", "2026-12-01"]);
  assert.deepEqual(r.days.map((d) => [d.started, d.worked, d.finished, d.activeMs]), [[1, 1, 0, 4 * 60e3], [1, 2, 1, 12 * 60e3]]);
  assert.deepEqual(r.days[1].byProject, { os: 2 * 60e3, dl: 10 * 60e3 });
  assert.deepEqual(r.totals, { sessions: 2, started: 2, finished: 1, activeMs: 16 * 60e3, tokens: 0, cost: 0, uncachedCost: 0, unpricedTokens: 0 });
  assert.equal(r.median.activeMs, 8 * 60e3); // 6 y 10 min
  assert.equal(r.median.userMessages, 1.5);
  assert.equal(r.median.spanMs, (25 * 60 + 2 + 10) / 2 * 60e3); // a: 25 h 2 min; b: 10 min
});

test("activity: filtra por proyecto y por máquina", () => {
  const now = new Date("2026-12-01T15:00:00Z");
  const s = (project: string, machine: string) => ({ project, machine, createdAt: "2026-12-01T10:00:00Z" });
  assert.equal(activity([s("os", "mac"), s("dl", "mac"), s("os", "linux")], { days: 1, tz: "UTC", now, project: "os", machine: "mac" }).totals.started, 1);
});

test("activity: tokens y costo estimado por día, por proyecto y por modelo", () => {
  const now = new Date("2026-12-01T15:00:00Z");
  const z = { write5m: 0, write1h: 0, read: 0 };
  const a = { project: "os", machine: "mac", createdAt: "2026-12-01T10:00:00Z", usage: [
    { hour: "2026-11-30T10:00:00Z", model: "claude-opus-5-5", input: 1e6, output: 0, ...z },
    { hour: "2026-11-30T11:00:00Z", model: "claude-opus-5-5", input: 0, output: 0, write5m: 0, write1h: 0, read: 10e6 },
    { hour: "2026-12-01T10:00:00Z", model: "claude-opus-5-5", input: 0, output: 1e6, ...z },
    { hour: "2026-12-01T11:00:00Z", model: "raro", input: 10, output: 0, ...z },
  ] };
  const b = { project: "dl", machine: "linux", createdAt: "2026-12-01T13:00:00Z", usage: [
    { hour: "2026-12-01T13:00:00Z", model: "claude-haiku-5-5", input: 0, output: 2e6, ...z },
    { hour: "2026-10-01T13:00:00Z", model: "claude-haiku-5-5", input: 0, output: 9e9, ...z }, // fuera del rango
  ] };
  const r = activity([a, b], { days: 2, tz: "UTC", now });
  assert.deepEqual(r.days.map((d) => [d.tokens, d.cost]), [[11e6, 6], [3e6 + 10, 21]]);
  assert.deepEqual(r.days[1].costByProject, { os: 20, dl: 1 });
  assert.equal(r.totals.tokens, 14e6 + 10);
  assert.equal(r.totals.cost, 27);
  assert.equal(r.totals.uncachedCost, 65); // la lectura de 10 M a precio de entrada: 40 en vez de 2
  assert.equal(r.totals.unpricedTokens, 10);
  assert.deepEqual(r.byModel, [
    { model: "claude-opus-5-5", input: 1e6, output: 1e6, write5m: 0, write1h: 0, read: 10e6, tokens: 12e6, cost: 26, uncachedCost: 64 },
    { model: "claude-haiku-5-5", input: 0, output: 2e6, write5m: 0, write1h: 0, read: 0, tokens: 2e6, cost: 1, uncachedCost: 1 },
    { model: "raro", input: 10, output: 0, write5m: 0, write1h: 0, read: 0, tokens: 10, cost: null, uncachedCost: null },
  ]);
  assert.equal(r.median.cost, 13.5); // a: 26, b: 1
});

test("activity: varios proyectos o máquinas a la vez", () => {
  const now = new Date("2026-12-01T15:00:00Z");
  const s = (project: string, machine: string) => ({ project, machine, createdAt: "2026-12-01T10:00:00Z" });
  const all = [s("os", "mac"), s("dl", "mac"), s("um", "linux")];
  assert.equal(activity(all, { days: 1, tz: "UTC", now, project: ["os", "um"] }).totals.started, 2);
  assert.equal(activity(all, { days: 1, tz: "UTC", now, machine: ["mac"], project: [] }).totals.started, 2);
});

test("summarize: asks si el último cierre trae pregunta y no le siguió un mensaje tuyo", () => {
  const w = (at: string, o: object) => ({ kind: "tool", name: "mcp__ccd_turn__wrap_up", at, input: JSON.stringify(o) });
  const u = (at: string) => ({ kind: "user", at, text: "hola" });
  assert.equal(summarize([u("2026-12-03T10:00:00Z"), w("2026-12-03T10:05:00Z", { recap: "Hecho.", ask: "¿Le respondo?" })]).asks, true);
  assert.equal(summarize([u("2026-12-03T10:00:00Z"), w("2026-12-03T10:05:00Z", { recap: "Hecho." })]).asks, false);
  assert.equal(summarize([w("2026-12-03T10:05:00Z", { recap: "Hecho.", ask: "¿Sigo?" }), u("2026-12-03T10:06:00Z")]).asks, false);
  assert.equal(summarize([w("2026-12-03T10:05:00Z", { recap: "Uno.", ask: "¿Sigo?" }), w("2026-12-03T10:09:00Z", { recap: "Dos." })]).asks, false);
  assert.equal(summarize([]).asks, false);
});
