import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { RoadmapStore } from "../../src/hub/roadmap-store.ts";
import { applyOp, NotFound } from "../../src/hub/roadmap-ops.ts";

const T0 = new Date("2026-12-03T12:00:00Z"), T1 = new Date("2026-12-03T13:00:00Z");
const ctx = { hasWorkspace: (id: string) => id === "main" || id === "plauz" };
const fresh = () => { const p = join(mkdtempSync(join(tmpdir(), "vko-")), "hub-roadmap.json"); return { p, s: RoadmapStore.load(p) }; };
const op = (s: RoadmapStore, req: any, now = T0, actor = "board:cesar") => applyOp(s, req, actor, now, ctx);
const product = (s: RoadmapStore, extra: object = {}) => op(s, { op: "product.create", workspace: "plauz", name: "Plauz", fronts: ["desarrollo", "lanzamiento"], ...extra }).product as any;

// ── Task 3: productos y frentes
test("crea un producto con frentes y deja quién y cuándo", () => {
  const { p, s } = fresh();
  const pr = product(s);
  assert.deepEqual(pr.fronts, ["desarrollo", "lanzamiento"]);
  assert.equal(pr.updatedBy, "board:cesar");
  assert.equal(pr.createdAt, T0.toISOString());
  assert.equal(RoadmapStore.load(p).product(pr.id)?.name, "Plauz");
});

test("workspace inexistente y op desconocida tiran, y no guardan", () => {
  const { p, s } = fresh();
  assert.throws(() => op(s, { op: "product.create", workspace: "nada", name: "X" }), /workspace no existe/);
  assert.throws(() => op(s, { op: "volar" }), /operación desconocida/);
  assert.equal(existsSync(p), false);
});

test("sacar un frente de la lista no se lo borra a lo que ya lo usa", () => {
  const { s } = fresh();
  const pr = product(s);
  s.data.initiatives.push({ id: "i1", productId: pr.id, front: "lanzamiento" } as any);
  const up = op(s, { op: "product.update", id: pr.id, fronts: ["desarrollo"] }, T1).product as any;
  assert.deepEqual(up.fronts, ["desarrollo"]);
  assert.equal(up.updatedAt, T1.toISOString());
  assert.equal(s.initiative("i1")?.front, "lanzamiento");
});

test("archivar y restaurar un producto; id inexistente es NotFound", () => {
  const { s } = fresh();
  const pr = product(s);
  assert.equal((op(s, { op: "product.archive", id: pr.id }).product as any).archived, true);
  assert.equal((op(s, { op: "product.archive", id: pr.id, archived: false }).product as any).archived, false);
  assert.throws(() => op(s, { op: "product.update", id: "zz", name: "x" }), NotFound);
});
