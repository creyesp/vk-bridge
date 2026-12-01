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
