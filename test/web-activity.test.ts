import { test } from "node:test";
import assert from "node:assert/strict";
import { fmtDuration, projectTotals, stacks, axisLabels } from "../src/web/activity-view.js";

test("fmtDuration: horas y minutos en castellano", () => {
  assert.equal(fmtDuration(0), "0 min");
  assert.equal(fmtDuration(30e3), "< 1 min");
  assert.equal(fmtDuration(45 * 60e3), "45 min");
  assert.equal(fmtDuration(135 * 60e3), "2 h 15 min");
  assert.equal(fmtDuration(3 * 3600e3), "3 h");
});

const days = [
  { date: "2026-11-30", started: 1, worked: 1, finished: 0, activeMs: 10, byProject: { a: 4, b: 6 } },
  { date: "2026-12-01", started: 0, worked: 2, finished: 1, activeMs: 20, byProject: { a: 20 } },
];

test("projectTotals: proyectos del período de mayor a menor", () => {
  assert.deepEqual(projectTotals(days), [{ project: "a", ms: 24 }, { project: "b", ms: 6 }]);
});

test("stacks: un segmento por proyecto en el orden de los totales, y el máximo del día", () => {
  const s = stacks(days);
  assert.equal(s.max, 20);
  assert.deepEqual(s.days[0].segments, [{ project: "a", ms: 4 }, { project: "b", ms: 6 }]);
  assert.deepEqual(s.days[1].segments, [{ project: "a", ms: 20 }]);
});

test("axisLabels: el primero, el último y uno por semana en el medio, sin pisarse", () => {
  const ds = Array.from({ length: 30 }, (_, i) => `2026-11-${String(i + 1).padStart(2, "0")}`);
  const l = axisLabels(ds);
  assert.equal(l[0], "1/11"); assert.equal(l[29], "30/11"); assert.equal(l[7], "8/11");
  assert.equal(l[28], ""); // le tocaría por semana, pero está demasiado cerca del último
  assert.deepEqual(axisLabels(["2026-12-01"]), ["1/12"]);
});

test("fmtTokens y fmtUsd: números cortos para las tarjetas", async () => {
  const { fmtTokens, fmtUsd } = await import("../src/web/activity-view.js");
  assert.equal(fmtTokens(0), "0");
  assert.equal(fmtTokens(950), "950");
  assert.equal(fmtTokens(12_400), "12 k");
  assert.equal(fmtTokens(1_250_000), "1,3 M");
  assert.equal(fmtTokens(2_400_000_000), "2,4 B");
  assert.equal(fmtUsd(0), "US$ 0");
  assert.equal(fmtUsd(0.004), "< US$ 0,01");
  assert.equal(fmtUsd(12.345), "US$ 12,35");
  assert.equal(fmtUsd(1234.5), "US$ 1.235");
});

test("stacks por costo: usa costByProject y el costo del día", async () => {
  const { stacks, projectTotals } = await import("../src/web/activity-view.js");
  const days = [{ date: "2026-12-01", activeMs: 0, byProject: {}, cost: 3, costByProject: { os: 1, dl: 2 } }];
  assert.deepEqual(projectTotals(days, "costByProject"), [{ project: "dl", ms: 2 }, { project: "os", ms: 1 }]);
  const s = stacks(days, "costByProject", "cost");
  assert.equal(s.max, 3);
  assert.deepEqual(s.days[0].segments, [{ project: "dl", ms: 2 }, { project: "os", ms: 1 }]);
});

// Etapa 8: ocho colores categóricos, el resto en «Otros», y el color sigue al proyecto, no a su puesto.
const many = (n: number) => [{ date: "2026-12-01", activeMs: 0, cost: 0,
  byProject: Object.fromEntries(Array.from({ length: n }, (_, i) => [`p${String(i).padStart(2, "0")}`, (n - i) * 10])),
  costByProject: {} as Record<string, number> }];

test("shownProjects: los 8 con más horas; el costo completa si hay menos de 8 con horas", async () => {
  const { shownProjects } = await import("../src/web/activity-view.js");
  assert.deepEqual(shownProjects(many(14)), ["p00", "p01", "p02", "p03", "p04", "p05", "p06", "p07"]);
  const ds = [{ date: "d", byProject: { a: 5, b: 9 }, costByProject: { c: 3, a: 1, d: 7 } }];
  assert.deepEqual(shownProjects(ds), ["b", "a", "d", "c"]);
  assert.deepEqual(shownProjects(ds, 2), ["b", "a"]);
});

test("assignSlots: en secuencia (1, 2, 3…) para los nuevos; quien ya tenía color lo conserva", async () => {
  const { assignSlots } = await import("../src/web/activity-view.js");
  assert.deepEqual(assignSlots(["a", "b", "c"], {}), { a: 1, b: 2, c: 3 });
  // Cambia el ranking (otro período): nadie se repinta.
  assert.deepEqual(assignSlots(["c", "a", "b"], { a: 1, b: 2, c: 3 }), { a: 1, b: 2, c: 3 });
  // Un filtro saca a «a»: los que quedan siguen igual, y el que entra toma el primer libre.
  assert.deepEqual(assignSlots(["b", "c", "d"], { a: 1, b: 2, c: 3 }), { b: 2, c: 3, d: 1 });
  // Nunca más de 8 slots, y nunca dos proyectos con el mismo.
  const s = assignSlots(Array.from({ length: 8 }, (_, i) => `x${i}`), { x0: 3, x1: 3, x7: 9 });
  assert.equal(new Set(Object.values(s)).size, 8);
  assert.ok(Object.values(s).every((v) => v >= 1 && v <= 8));
  assert.equal(s.x0, 3); // el primero con ese color lo conserva
});

test("foldOthers: los 8 con su color, el resto sumado en «Otros», con la pila en el orden de los colores", async () => {
  const { foldOthers, shownProjects, assignSlots, OTHERS } = await import("../src/web/activity-view.js");
  const ds = many(14);
  const shown = shownProjects(ds), slots = assignSlots(shown, {});
  const f = foldOthers(ds, slots);
  const segs = f.days[0].segments;
  assert.equal(segs.length, 9);
  assert.deepEqual(segs.slice(0, 8).map((s) => s.slot), [1, 2, 3, 4, 5, 6, 7, 8]);
  const o = segs[8];
  assert.equal(o.project, OTHERS);
  assert.equal(o.slot, 0);
  assert.equal(o.ms, 60 + 50 + 40 + 30 + 20 + 10); // p08..p13
  assert.equal(f.max, 0); // el total del día viene de activeMs
  // La leyenda: los 8 por horas y «Otros» al final, con cuántos proyectos junta.
  const lg = f.legend;
  assert.deepEqual(lg.map((x) => x.project).slice(0, 2), ["p00", "p01"]);
  assert.deepEqual({ ...lg.at(-1), members: lg.at(-1).members.length }, { project: OTHERS, slot: 0, ms: 210, members: 6 });
});

test("foldOthers: sin proyectos de más no hay «Otros», y el costo usa la misma asignación que las horas", async () => {
  const { foldOthers, OTHERS } = await import("../src/web/activity-view.js");
  const ds = [{ date: "d", activeMs: 9, cost: 4, byProject: { a: 5, b: 4 }, costByProject: { b: 3, z: 1 } }];
  const slots = { a: 2, b: 1 };
  assert.ok(!foldOthers(ds, slots).legend.some((x) => x.project === OTHERS));
  const c = foldOthers(ds, slots, "costByProject", "cost");
  assert.equal(c.max, 4);
  assert.deepEqual(c.days[0].segments, [{ project: "b", ms: 3, slot: 1 }, { project: OTHERS, ms: 1, slot: 0 }]);
});

test("rememberSlots: la memoria olvida al dueño viejo de un slot reasignado (así no le gana después al que lo tenía a la vista)", async () => {
  const { assignSlots, rememberSlots } = await import("../src/web/activity-view.js");
  // 30 días: A tenía el 1. En 7 días A no aparece e I toma el 1.
  let mem = rememberSlots({}, assignSlots(["A"], {}));
  mem = rememberSlots(mem, assignSlots(["I"], mem));
  assert.deepEqual(mem, { I: 1 });
  // Directo a 90 días: entran los dos. I, que estaba a la vista, no se repinta.
  assert.deepEqual(assignSlots(["A", "I"], mem), { I: 1, A: 2 });
  // Lo que no choca se recuerda.
  assert.deepEqual(rememberSlots({ B: 3 }, { C: 1 }), { B: 3, C: 1 });
});
