import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, utimesSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { importPast } from "../../src/agent/import-past.ts";
import { State } from "../../src/state.ts";

const L = (o: object) => JSON.stringify(o);
const A = "aaaaaaaa-0000-4000-8000-000000000001", B = "bbbbbbbb-0000-4000-8000-000000000002", C = "cccccccc-0000-4000-8000-000000000003", D = "dddddddd-0000-4000-8000-000000000004";

function env() {
  const dir = mkdtempSync(join(tmpdir(), "imp-"));
  const root = join(dir, ".claude-personal"), p = join(root, "projects", "-home-x-os");
  mkdirSync(join(p, A, "subagents"), { recursive: true });
  const w = (id: string, lines: object[]) => { const f = join(p, `${id}.jsonl`); writeFileSync(f, lines.map(L).join("\n") + "\n"); utimesSync(f, new Date("2026-11-20T15:00:00Z"), new Date("2026-11-20T15:00:00Z")); return f; };
  const a = w(A, [
    { type: "user", cwd: "/home/x/os", entrypoint: "claude-desktop", timestamp: "2026-11-20T10:00:00Z", message: { content: "armá el historial" } },
    { type: "agent-name", agentName: "Historial" },
  ]);
  w(B, [{ type: "user", cwd: "/home/x/os", entrypoint: "sdk-ts", timestamp: "2026-11-20T10:00:00Z", message: { content: "interno" } }]); // no interactiva
  w(C, [{ type: "user", isMeta: true, cwd: "/home/x/os", entrypoint: "cli", timestamp: "2026-11-20T10:00:00Z", message: { content: "x" } }]); // sin mensajes tuyos
  w(D, [{ type: "user", cwd: "/home/x/os", entrypoint: "cli", timestamp: "2026-11-19T09:00:00Z", message: { content: "ya la conozco" } }]);
  writeFileSync(join(p, A, "subagents", "agent-1.jsonl"), L({ type: "user", entrypoint: "cli", message: { content: "sub" } }) + "\n"); // no es una sesión
  const state = State.load(join(dir, "state.json"));
  state.set(D, { sessionId: D, agent: "claude", cwd: "/y", project: "y", title: "con hooks", titleGeneric: false, status: "In progress", ended: false,
    updatedAt: "t", createdAt: "t", archived: false, engaged: true, messages: [] } as any);
  return { root, a, state };
}

test("importPast: suma como terminadas las sesiones interactivas que el agente no conocía, y nada más", () => {
  const { root, a, state } = env();
  const added = importPast({ state, roots: [root], resolveProjectName: (cwd) => cwd.split("/").pop()! });
  assert.deepEqual(added, [A]);
  const r = state.get(A)!;
  assert.deepEqual([r.status, r.ended, r.engaged, r.title, r.appTitle, r.titleGeneric, r.cwd, r.project, r.origin, r.transcriptPath],
    ["Done", true, true, "Historial", "Historial", false, "/home/x/os", "os", "app", a]);
  assert.deepEqual([r.createdAt, r.updatedAt, r.endedAt], ["2026-11-20T10:00:00Z", "2026-11-20T15:00:00.000Z", "2026-11-20T15:00:00.000Z"]);
  assert.equal(state.get(D)!.title, "con hooks"); // la que ya conocía no se toca
  assert.equal(state.get(B), undefined);
  assert.equal(state.get(C), undefined);
  assert.deepEqual(importPast({ state, roots: [root], resolveProjectName: (c) => c }), []); // la segunda vez no hay nada nuevo
});

test("markScheduled: a las sesiones ya conocidas les completa el nombre de su tarea programada, una vez", async () => {
  const { markScheduled } = await import("../../src/agent/import-past.ts");
  const dir = mkdtempSync(join(tmpdir(), "ms-"));
  const f = join(dir, "s.jsonl");
  writeFileSync(f, L({ type: "user", entrypoint: "claude-desktop", origin: { kind: "task-notification", subkind: "scheduled-trigger" }, message: { content: '<scheduled-task name="worklog-daily"> x' } }) + "\n");
  const state = State.load(join(dir, "state.json"));
  state.set("S", { sessionId: "S", agent: "claude", cwd: "/x", project: "x", title: "t", titleGeneric: false, status: "Done", ended: true, updatedAt: "t", createdAt: "t", archived: false, engaged: true, messages: [], transcriptPath: f } as any);
  assert.deepEqual(markScheduled(state), ["S"]);
  assert.equal(state.get("S")!.scheduled, "worklog-daily");
  assert.deepEqual(markScheduled(state), []);
});
