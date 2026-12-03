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

test("estado manual: se guarda con nota, persiste y se saca con null", () => {
  const { dir, store } = fresh();
  store.upsert("mac", ses("a", T0.toISOString()), T0);
  assert.equal(store.setManual("mac", "a", "waiting", "feedback de Agus", T1), true);
  assert.deepEqual(HubStore.load(join(dir, "hub-state.json")).get("mac", "a")?.manual, { state: "waiting", note: "feedback de Agus", at: T1.toISOString() });
  store.setManual("mac", "a", null, "", T2);
  assert.equal(store.get("mac", "a")?.manual, undefined);
  assert.equal(store.setManual("mac", "nope", "done", "", T1), false);
});

test("estado manual: se saca solo cuando la sesión vuelve a trabajar después de la marca", () => {
  const { store } = fresh();
  store.upsert("mac", ses("a", T0.toISOString()), T0);
  store.setManual("mac", "a", "waiting", "", T1);
  store.upsert("mac", ses("a", T0.toISOString(), { status: "In progress" }), T1); // vieja: no cuenta
  store.upsert("mac", ses("a", T2.toISOString(), { status: "In review" }), T2); // otra cosa: no cuenta
  assert.equal(store.get("mac", "a")?.manual?.state, "waiting");
  store.applySnapshot("mac", "present", [ses("a", T2.toISOString(), { status: "In progress" })], T2);
  assert.equal(store.get("mac", "a")?.manual, undefined);
});

test("Terminada por mí deja finishedAt, que queda aunque la sesión vuelva a trabajar", () => {
  const { store } = fresh();
  store.upsert("mac", ses("a", T0.toISOString()), T0);
  store.setManual("mac", "a", "done", "", T1);
  store.upsert("mac", ses("a", T2.toISOString(), { status: "In progress" }), T2);
  const s = store.get("mac", "a")!;
  assert.equal(s.manual, undefined);
  assert.equal(s.finishedAt, T1.toISOString());
});

test("la foto de una máquina no puede poner ni borrar el estado manual", () => {
  const { store } = fresh();
  store.upsert("mac", ses("a", T0.toISOString(), { manual: { state: "done", note: "x", at: T0.toISOString() }, finishedAt: T0.toISOString() }), T0);
  assert.equal(store.get("mac", "a")?.manual, undefined);
  assert.equal(store.get("mac", "a")?.finishedAt, undefined);
});

test("coordinadora: se marca y se desmarca, persiste y una foto de la máquina no la toca", () => {
  const { dir, store } = fresh();
  store.upsert("mac", ses("a", T0.toISOString()), T0);
  assert.equal(store.setCoordinator("mac", "a", true), true);
  store.upsert("mac", ses("a", T1.toISOString(), { status: "In progress", coordinator: false }), T1);
  assert.equal(HubStore.load(join(dir, "hub-state.json")).get("mac", "a")?.coordinator, true);
  store.setCoordinator("mac", "a", false);
  assert.equal(store.get("mac", "a")?.coordinator, undefined);
  assert.equal(store.setCoordinator("mac", "nope", true), false);
});

test("desarchivar vuelve a mostrar la sesión", () => {
  const { store } = fresh();
  store.upsert("mac", ses("a", T0.toISOString()), T0);
  store.archive("mac", "a", T1);
  assert.equal(store.get("mac", "a")?.archived, true);
  assert.equal(store.unarchive("mac", "a"), true);
  assert.equal(store.get("mac", "a")?.archived, false);
});

test("prioridad: se pone y se saca, persiste y una foto de la máquina no la toca", () => {
  const { dir, store } = fresh();
  store.upsert("mac", ses("a", T0.toISOString()), T0);
  assert.equal(store.setPriority("mac", "a", "high"), true);
  store.upsert("mac", ses("a", T1.toISOString(), { status: "In progress", priority: "low" }), T1);
  assert.equal(HubStore.load(join(dir, "hub-state.json")).get("mac", "a")?.priority, "high");
  store.setPriority("mac", "a", null);
  assert.equal(store.get("mac", "a")?.priority, undefined);
  assert.equal(store.setPriority("mac", "nope", "low"), false);
});

test("borradores: se guardan, se editan, se mandan y persisten; el proyecto sale de las sesiones de esa carpeta", () => {
  const { dir, store } = fresh();
  store.upsert("mac", ses("a", T0.toISOString(), { cwd: "/Users/x/Projects/wildfi-os", project: "wildfi-os" }), T0);
  const d = store.saveDraft({ title: "Historial", prompt: "Armar la vista de historial", machine: "mac", cwd: "/Users/x/Projects/wildfi-os/.claude/worktrees/w1", model: "claude-opus-5-5", permissionMode: "auto" }, T0);
  assert.equal(d.project, "wildfi-os");
  assert.equal(d.createdAt, T0.toISOString());
  const e = store.saveDraft({ id: d.id, title: "Historial y pendientes", prompt: "Armar la vista", machine: "mac", cwd: "/tmp/nuevo" }, T1);
  assert.equal(e.id, d.id);
  assert.equal(e.project, "nuevo"); // sin sesiones en esa carpeta: el nombre de la carpeta
  assert.equal(e.createdAt, T0.toISOString());
  assert.equal(e.updatedAt, T1.toISOString());
  assert.equal(HubStore.load(join(dir, "hub-state.json")).drafts()[0].title, "Historial y pendientes");
  assert.throws(() => store.saveDraft({ prompt: " ", machine: "mac", cwd: "/x" }, T1), /pedido/);
  assert.throws(() => store.saveDraft({ id: "no-existe", prompt: "x", machine: "mac", cwd: "/x" }, T1), /borrador/);
  assert.equal(store.markDraftSent(d.id, { machine: "mac", sessionId: "S9", via: "new" }, T2), true);
  const sent = store.drafts().find((x) => x.id === d.id)!;
  assert.deepEqual([sent.sentAt, sent.sentTo], [T2.toISOString(), { machine: "mac", sessionId: "S9", via: "new" }]);
  assert.throws(() => store.saveDraft({ id: d.id, prompt: "x", machine: "mac", cwd: "/x" }, T2), /ya se mandó/);
  assert.equal(store.deleteDraft("nope"), false);
});

test("borradores de una coordinadora: llevan su madre y el proyecto de ella", () => {
  const { store } = fresh();
  store.upsert("linux", ses("K", T0.toISOString(), { cwd: "/home/x/os", project: "os" }), T0);
  const d = store.saveDraft({ prompt: "Investigar el bug de horas", machine: "linux", cwd: "/home/x/os", parent: { machine: "linux", sessionId: "K" } }, T0);
  assert.deepEqual(d.parent, { machine: "linux", sessionId: "K" });
  assert.equal(d.project, "os");
  assert.throws(() => store.saveDraft({ prompt: "x", machine: "linux", cwd: "/x", parent: { machine: "linux", sessionId: "NO" } }, T0), /coordinadora/);
  assert.equal(store.deleteDraft(d.id), true);
  assert.equal(store.drafts().length, 0);
});

test("menú de la sesión: fijar, no leído, nombre, proyecto y madre los guarda el centro y la máquina no los pisa", () => {
  const { dir, store } = fresh();
  store.upsert("mac", ses("a", T0.toISOString(), { appTitle: "De la app", parentSessionId: "p" }), T0);
  store.upsert("mac", ses("b", T0.toISOString()), T0);
  assert.equal(store.setMeta("mac", "a", { pinned: true, unread: true, title: "  Mi nombre  ", project: "otro", parent: "b" }), true);
  store.upsert("mac", ses("a", T1.toISOString(), { appTitle: "De la app 2", parentSessionId: "p", pinned: false, unread: false }), T1);
  const a = HubStore.load(join(dir, "hub-state.json")).get("mac", "a")!;
  assert.deepEqual([a.pinned, a.unread, a.title, a.appTitle, a.project, a.parentSessionId], [true, true, "Mi nombre", "Mi nombre", "otro", "b"]);
  store.setMeta("mac", "a", { pinned: false, unread: false, title: "", project: "", parent: "" });
  const b = store.get("mac", "a")!;
  assert.deepEqual([b.pinned, b.unread, b.appTitle, b.project, b.parentSessionId], [undefined, undefined, "De la app 2", "x", undefined]); // parent "" la deja sin madre
  store.setMeta("mac", "a", { parent: null });
  assert.equal(store.get("mac", "a")!.parentSessionId, "p"); // null vuelve a la madre que dice la máquina
  assert.throws(() => store.setMeta("mac", "a", { parent: "a" }), /sí misma/);
  assert.throws(() => store.setMeta("mac", "a", { parent: "zzz" }), /no existe/);
  assert.equal(store.setMeta("mac", "nope", { pinned: true }), false);
});

test("eliminar: la sesión se va del centro y una foto nueva de la máquina no la trae de vuelta", () => {
  const { dir, store } = fresh();
  store.upsert("mac", ses("a", T0.toISOString()), T0);
  assert.equal(store.deleteSession("mac", "a", T1), true);
  assert.equal(store.get("mac", "a"), undefined);
  assert.equal(store.isDeleted("mac", "a"), true);
  store.upsert("mac", ses("a", T2.toISOString(), { status: "In progress" }), T2);
  store.applySnapshot("mac", "present", [ses("a", T2.toISOString())], T2);
  assert.equal(HubStore.load(join(dir, "hub-state.json")).get("mac", "a"), undefined);
  assert.equal(store.deleteSession("mac", "a", T2), false);
});

test("workspaces: hay uno principal; la sesión va al de su proyecto, si no al de su cuenta, si no al principal", () => {
  const { dir, store } = fresh();
  assert.deepEqual(store.workspaces(), [{ id: "main", name: "Principal" }]);
  const pers = store.createWorkspace("  Personal  ");
  assert.equal(pers.name, "Personal");
  assert.throws(() => store.createWorkspace(" "), /nombre/);
  store.upsert("mac", ses("a", T0.toISOString(), { project: "os", account: ".claude" }), T0);
  store.upsert("mac", ses("b", T0.toISOString(), { project: "casa", account: ".claude-personal" }), T0);
  store.upsert("linux", ses("c", T0.toISOString(), { project: "os" }), T0);
  // Cuentas vistas, y cuáles todavía no tienen workspace (el tablero pregunta).
  assert.deepEqual(store.accounts(), [{ machine: "mac", account: ".claude" }, { machine: "mac", account: ".claude-personal" }]);
  assert.equal(store.get("mac", "b")!.workspace, "main");
  store.setAccountWorkspace("mac", ".claude-personal", pers.id);
  store.setAccountWorkspace("mac", ".claude", "main");
  assert.deepEqual(store.accounts().map((a) => a.workspace), ["main", pers.id]);
  assert.equal(store.get("mac", "b")!.workspace, pers.id);
  // El proyecto le gana a la cuenta.
  store.setProjectWorkspace("os", pers.id);
  assert.equal(store.get("mac", "a")!.workspace, pers.id);
  assert.equal(store.get("linux", "c")!.workspace, pers.id);
  store.setProjectWorkspace("os", null);
  assert.equal(store.get("mac", "a")!.workspace, "main");
  assert.throws(() => store.setProjectWorkspace("os", "nope"), /workspace/);
  assert.equal(store.renameWorkspace(pers.id, "Casa"), true);
  const again = HubStore.load(join(dir, "hub-state.json"));
  assert.deepEqual(again.workspaces().map((w) => w.name), ["Principal", "Casa"]);
  assert.equal(again.get("mac", "b")!.workspace, pers.id);
  // Un borrador va al workspace donde se anotó, salvo que su proyecto tenga otro.
  const d = again.saveDraft({ prompt: "x", machine: "mac", cwd: "/tmp/casa", workspace: pers.id }, T1);
  assert.equal(again.draftWorkspace(d), pers.id);
});

test("assignmentVersion: cambia cuando algo pasa de workspace (proyecto, cuenta o proyecto de una sesión), y solo entonces", () => {
  const { dir, store } = fresh();
  const pers = store.createWorkspace("Personal");
  store.upsert("mac", ses("a", T0.toISOString(), { project: "os", account: ".claude" }), T0);
  const seen = [store.assignmentVersion()];
  const changed = () => { const v = store.assignmentVersion(); const isNew = !seen.includes(v); seen.push(v); return isNew; };
  store.setMeta("mac", "a", { pinned: true });
  assert.equal(changed(), false, "fijar una sesión no la mueve de workspace");
  store.setProjectWorkspace("os", pers.id);
  assert.equal(changed(), true);
  store.setAccountWorkspace("mac", ".claude", pers.id);
  assert.equal(changed(), true);
  store.setMeta("mac", "a", { project: "casa" });
  assert.equal(changed(), true);
  // Sale del estado, no de un contador: al reiniciar el centro no cambia.
  assert.equal(HubStore.load(join(dir, "hub-state.json")).assignmentVersion(), store.assignmentVersion());
});

test("carpetas: se crean por workspace, se renombran, se borran (las sesiones quedan sueltas) y una sesión va a una con setMeta", () => {
  const { dir, store } = fresh();
  store.upsert("mac", ses("a", T0.toISOString()), T0);
  const f = store.createFolder("main", "  Clientes  ");
  assert.equal(f.name, "Clientes");
  assert.throws(() => store.createFolder("nope", "x"), /workspace/);
  assert.throws(() => store.createFolder("main", " "), /nombre/);
  store.setMeta("mac", "a", { folder: f.id });
  assert.equal(store.get("mac", "a")!.folder, f.id);
  assert.throws(() => store.setMeta("mac", "a", { folder: "nope" }), /carpeta/);
  store.upsert("mac", ses("a", T1.toISOString(), { folder: "otra" }), T1); // la máquina no la pisa
  assert.equal(HubStore.load(join(dir, "hub-state.json")).get("mac", "a")!.folder, f.id);
  assert.equal(store.renameFolder(f.id, "Clientes 2"), true);
  assert.deepEqual(store.folders().map((x) => [x.name, x.workspace]), [["Clientes 2", "main"]]);
  assert.equal(store.deleteFolder(f.id), true);
  assert.equal(store.get("mac", "a")!.folder, undefined);
  assert.equal(store.folders().length, 0);
});

test("tareas programadas: el centro guarda las de cada máquina (solo los campos seguros) y les suma sus ejecuciones", () => {
  const { dir, store } = fresh();
  store.addMachine("mac"); store.addMachine("linux");
  const n = store.setSchedules("mac", [
    { id: "worklog-daily", name: "Carga de horas", description: "Carga las horas", cron: "30 8 * * *", enabled: true, lastRunAt: "2026-12-02T11:33:00Z", profile: "Claude", prompt: "no", cwd: "/secreto" },
    { id: "mal id con espacios", name: "x" }, "basura",
  ]);
  assert.equal(n, 1);
  store.applySnapshot("mac", "present", [
    ses("R1", "2026-12-01T11:40:00Z", { scheduled: "worklog-daily", createdAt: "2026-12-01T11:30:00Z", status: "Done", ended: true }),
    ses("R2", "2026-12-02T11:40:00Z", { scheduled: "worklog-daily", createdAt: "2026-12-02T11:30:00Z" }),
    ses("N", T0.toISOString()),
  ], T0);
  store.applySnapshot("linux", "present", [ses("L", T0.toISOString(), { scheduled: "worklog-daily" })], T0); // otra máquina: no es de esta tarea
  const [t, ...rest] = store.schedules();
  assert.deepEqual(rest.map((x) => [x.machine, x.missing, x.runs.map((r) => r.sessionId)]), [["linux", true, ["L"]]]);
  assert.deepEqual({ ...t, runs: t.runs.map((r) => r.sessionId) }, {
    machine: "mac", id: "worklog-daily", name: "Carga de horas", description: "Carga las horas", cron: "30 8 * * *", enabled: true,
    lastRunAt: "2026-12-02T11:33:00Z", profile: "Claude", workspace: "main", runs: ["R2", "R1"],
  });
  assert.ok(!readFileSync(join(dir, "hub-state.json"), "utf8").includes("secreto"));
  assert.equal(HubStore.load(join(dir, "hub-state.json")).schedules().filter((x) => !x.missing).length, 1); // persiste
  store.setSchedules("mac", []);
  assert.deepEqual(store.schedules().map((x) => [x.machine, x.missing]), [["mac", true], ["linux", true]]); // sin la tarea, sus ejecuciones siguen
});

test("tareas programadas: las ejecuciones de una tarea que la máquina ya no manda no desaparecen", () => {
  const { store } = fresh();
  store.addMachine("linux");
  store.applySnapshot("linux", "present", [ses("V", T0.toISOString(), { scheduled: "vieja" }), ses("N", T0.toISOString())], T0);
  const [t, ...rest] = store.schedules();
  assert.equal(rest.length, 0);
  assert.deepEqual([t.machine, t.id, t.name, t.cron, t.enabled, t.missing, t.runs.map((r) => r.sessionId)], ["linux", "vieja", "vieja", "", false, true, ["V"]]);
});

test("tareas programadas: se mueven a otro workspace a mano, y «null» vuelve al de su última ejecución", () => {
  const { store } = fresh();
  store.addMachine("mac");
  store.setSchedules("mac", [{ id: "radar", name: "Radar", cron: "30 7 * * *", enabled: false, profile: "Claude-Personal" }]);
  const ws = store.createWorkspace("Personal").id;
  store.setScheduleWorkspace("mac", "radar", ws);
  assert.equal(store.schedules()[0].workspace, ws);
  assert.throws(() => store.setScheduleWorkspace("mac", "radar", "no-existe"));
  store.setScheduleWorkspace("mac", "radar", null);
  assert.equal(store.schedules()[0].workspace, "main");
});
