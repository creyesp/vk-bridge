import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, statSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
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

test("foco 4: una entidad vieja sin campos nuevos toma sus defaults y no rompe", () => {
  const p = path();
  writeFileSync(p, JSON.stringify({ version: 1, products: [{ id: "p", name: "P", workspace: "main" }], objectives: [{ id: "o", productId: "p", name: "O" }],
    initiatives: [{ id: "i", productId: "p", name: "I", horizon: "now", kind: "project" }], tasks: [{ id: "t", productId: "p", title: "T", status: "todo" }],
    milestones: [{ id: "m", productId: "p", name: "M", date: "2026-12-10" }] }));
  const s = RoadmapStore.load(p);
  const i = s.initiative("i")!, t = s.task("t")!, pr = s.product("p")!, o = s.objective("o")!, m = s.milestone("m")!;
  assert.deepEqual([i.sessions, i.locked, i.blockedBy, i.metricHistory, i.archived], [[], [], [], [], false]);
  assert.deepEqual([t.locked, t.blockedBy, t.source, t.archived, t.initiativeId], [[], [], { kind: "manual" }, false, null]);
  assert.deepEqual([pr.fronts, pr.projects, pr.sources, pr.archived], [[], [], [], false]);
  assert.deepEqual([o.ideas, o.archived], [[], false]);
  assert.deepEqual([m.status, m.archived], ["planned", false]);
});

test("foco 4: un archivo roto se aparta con otro nombre antes de arrancar vacío, así la primera escritura no lo pisa", () => {
  const p = path();
  writeFileSync(p, "{ roto");
  const s = RoadmapStore.load(p);
  assert.deepEqual(s.data.products, []);
  const kept = readdirSync(dirname(p)).filter((f) => f.startsWith("hub-roadmap.json.corrupt-"));
  assert.equal(kept.length, 1);
  assert.equal(readFileSync(join(dirname(p), kept[0]), "utf8"), "{ roto");
});
