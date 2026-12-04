import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { RoadmapStore } from "../../src/hub/roadmap-store.ts";

const path = () => join(mkdtempSync(join(tmpdir(), "vkr-")), "hub-roadmap.json");

test("sin archivo arranca vacío", () => {
  const s = RoadmapStore.load(path());
  assert.deepEqual(s.data, { version: 1, products: [], objectives: [], initiatives: [], tasks: [], milestones: [] });
});

test("guarda y vuelve a cargar lo mismo, con permisos 600", () => {
  const p = path(), s = RoadmapStore.load(p);
  s.data.products.push({ id: "p1", name: "Plauz" } as any);
  s.save();
  assert.equal(statSync(p).mode & 0o777, 0o600);
  assert.equal(RoadmapStore.load(p).product("p1")?.name, "Plauz");
});

test("un archivo roto carga vacío y uno viejo completa las listas que faltan", () => {
  const p = path();
  writeFileSync(p, "{roto");
  assert.deepEqual(RoadmapStore.load(p).data.products, []);
  writeFileSync(p, JSON.stringify({ version: 1, products: [{ id: "p1" }] }));
  const s = RoadmapStore.load(p);
  assert.deepEqual(s.data.milestones, []);
  assert.equal(s.data.products.length, 1);
});
