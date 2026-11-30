import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { HubStore } from "../../src/hub/store.ts";
import { machineForToken } from "../../src/hub/machines.ts";

const T0 = new Date("2026-11-30T12:00:00Z"), T1 = new Date("2026-11-30T12:05:00Z"), T2 = new Date("2026-11-30T12:10:00Z");
const ses = (id: string, updatedAt: string, extra: object = {}): any => ({ sessionId: id, agent: "claude", cwd: "/x", project: "x", title: id,
  titleGeneric: false, status: "In review", ended: false, updatedAt, createdAt: updatedAt, engaged: true, messages: [], ...extra });
const fresh = () => { const dir = mkdtempSync(join(tmpdir(), "vkh-")); return { dir, store: HubStore.load(join(dir, "hub-state.json")) }; };

test("addMachine devuelve el token y en disco solo queda su hash, con permisos 600", () => {
  const { dir, store } = fresh();
  const tok = store.addMachine("mac");
  store.setMode("mac", "away");
  for (const f of ["hub-state.json", "hub-machines.json"]) {
    assert.ok(!readFileSync(join(dir, f), "utf8").includes(tok));
    assert.equal(statSync(join(dir, f)).mode & 0o777, 0o600);
  }
  assert.equal(machineForToken(HubStore.load(join(dir, "hub-state.json")).machines(), tok)?.name, "mac");
  assert.throws(() => store.addMachine("mac"));
});

test("revocar invalida el token y permite volver a crear la máquina", () => {
  const { store } = fresh();
  const tok = store.addMachine("mac");
  assert.equal(store.revokeMachine("mac"), true);
  assert.equal(machineForToken(store.machines(), tok), undefined);
  const tok2 = store.addMachine("mac");
  assert.equal(machineForToken(store.machines(), tok2)?.name, "mac");
  assert.equal(store.revokeMachine("nadie"), false);
});

test("snapshot reemplaza las sesiones de la máquina y no toca las de otra", () => {
  const { store } = fresh();
  store.addMachine("mac"); store.addMachine("linux");
  store.applySnapshot("mac", "present", [ses("A", T0.toISOString()), ses("B", T0.toISOString())], T0);
  store.applySnapshot("linux", "away", [ses("C", T0.toISOString())], T0);
  store.applySnapshot("mac", "present", [ses("A", T0.toISOString())], T1);
  const ids = store.sessions().map((s) => `${s.machine}/${s.sessionId}`).sort();
  assert.deepEqual(ids, ["linux/C", "mac/A"]);
  assert.equal(store.machines().find((m) => m.name === "linux")!.mode, "away");
});

test("archivar sobrevive al snapshot y una novedad posterior desarchiva", () => {
  const { store } = fresh();
  store.addMachine("mac");
  store.applySnapshot("mac", "present", [ses("A", T0.toISOString())], T0);
  assert.equal(store.archive("mac", "A", T1), true);
  store.applySnapshot("mac", "present", [ses("A", T0.toISOString())], T1);
  assert.equal(store.sessions()[0].archived, true);
  store.upsert("mac", ses("A", T2.toISOString()), T2);
  assert.equal(store.sessions()[0].archived, false);
  assert.equal(store.archive("mac", "NOPE", T1), false);
});

test("el pedido de una sesión se puede borrar del centro", () => {
  const { store } = fresh();
  store.addMachine("mac");
  store.upsert("mac", ses("A", T0.toISOString(), { pending: { requestId: "r", kind: "permission", actionable: true, tool: "Bash", createdAt: T0.toISOString() } }), T0);
  assert.equal(store.get("mac", "A")!.pending?.requestId, "r");
  store.clearPending("mac", "A");
  assert.equal(store.get("mac", "A")!.pending, undefined);
});

test("una máquina agregada o revocada por otro proceso se ve al recargar, sin pisar el estado", () => {
  const { dir, store } = fresh();
  store.addMachine("mac");
  store.applySnapshot("mac", "away", [ses("A", T0.toISOString())], T0);
  const cli = HubStore.load(join(dir, "hub-state.json"));
  const tok = cli.addMachine("linux");
  cli.revokeMachine("mac");
  store.reloadMachines();
  assert.equal(machineForToken(store.machines(), tok)?.name, "linux");
  assert.equal(store.machine("mac"), undefined);
  store.upsert("mac", ses("B", T1.toISOString()), T1);
  assert.equal(machineForToken(HubStore.load(join(dir, "hub-state.json")).machines(), tok)?.name, "linux");
});
