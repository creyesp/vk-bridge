import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, utimesSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseProcs, transcriptInfo, detectSessions as detectList } from "../../src/agent/detect.ts";
const detectSessions = (d: Parameters<typeof detectList>[0]) => detectList(d).length > 0;
import { State } from "../../src/state.ts";

const A = "e664865a-bd6e-447b-a56f-12b2f639a060", B = "81a8005f-4b8e-4dbf-a094-b25da6ababa8", C = "0dd62514-0000-4000-8000-000000000000";

test("parseProcs: las sesiones de Claude vivas, por --resume o --session-id; lo demás no", () => {
  const ps = [
    ` 9215 /home/x/.claude/remote/ccd-cli/2.1.330-3cc8 --output-format stream-json --resume=${A} --model=claude-opus-5-5`,
    ` 9300 /usr/local/bin/claude --session-id ${B} -p hola`,
    ` 9301 /usr/bin/node /home/x/otra-cosa --resume=${C}`,
    ` 9302 grep --resume=${A}`,
    "basura",
  ].join("\n");
  assert.deepEqual(parseProcs(ps), [{ pid: 9215, sessionId: A }, { pid: 9300, sessionId: B }]);
});

const line = (o: object) => JSON.stringify(o);
test("transcriptInfo: carpeta, título de la app, origen, si hubo mensajes y fechas", () => {
  const lines = [
    line({ type: "queue-operation", timestamp: "2026-11-29T10:00:00Z" }),
    line({ type: "user", cwd: "/home/x/datalake", entrypoint: "claude-desktop", timestamp: "2026-11-29T10:00:01Z", message: { content: "revisá los correos" } }),
    line({ type: "agent-name", agentName: "Revisar correos" }),
    line({ type: "assistant", cwd: "/home/x/datalake/tmp", timestamp: "2026-12-02T12:00:00Z", message: { content: [] } }),
    line({ type: "agent-name", agentName: "Revisar correos y espacios Datalake" }),
  ];
  assert.deepEqual(transcriptInfo(lines), {
    cwd: "/home/x/datalake/tmp", title: "Revisar correos y espacios Datalake", origin: "app", engaged: true,
    firstAt: "2026-11-29T10:00:00Z", lastAt: "2026-12-02T12:00:00Z",
  });
  assert.deepEqual(transcriptInfo([line({ type: "user", isMeta: true, timestamp: "2026-11-29T10:00:00Z", message: { content: "x" } })]).engaged, false);
});

function env() {
  const dir = mkdtempSync(join(tmpdir(), "det-"));
  const root = join(dir, ".claude"), pdir = join(root, "projects", "-home-x-datalake");
  mkdirSync(pdir, { recursive: true });
  const tp = join(pdir, `${A}.jsonl`);
  writeFileSync(tp, [
    line({ type: "user", cwd: "/home/x/datalake", entrypoint: "claude-desktop", timestamp: "2026-11-29T10:00:00Z", message: { content: "revisá los correos" } }),
    line({ type: "agent-name", agentName: "Revisar correos y espacios Datalake" }),
  ].join("\n") + "\n");
  const state = State.load(join(dir, "state.json"));
  return { dir, root, tp, state };
}
const deps = (state: State, root: string, ps: string, now: Date) => ({ state, roots: [root], ps: () => ps, now: () => now, resolveProjectName: (cwd: string) => cwd.split("/").pop()!, branchOf: () => undefined });

test("detectSessions: registra una sesión viva sin hooks, con el estado según la última actividad", () => {
  const { root, tp, state } = env();
  utimesSync(tp, new Date("2026-12-02T12:00:00Z"), new Date("2026-12-02T12:00:00Z"));
  const ps = ` 9215 /home/x/.claude/remote/ccd-cli/2.1.330 --resume=${A}`;
  assert.equal(detectSessions(deps(state, root, ps, new Date("2026-12-02T12:00:30Z"))), true);
  const r = state.get(A)!;
  assert.equal(r.detected, true);
  assert.equal(r.title, "Revisar correos y espacios Datalake");
  assert.equal(r.titleGeneric, false);
  assert.equal(r.appTitle, "Revisar correos y espacios Datalake");
  assert.equal(r.cwd, "/home/x/datalake");
  assert.equal(r.project, "datalake");
  assert.equal(r.origin, "app");
  assert.equal(r.status, "In progress"); // se movió hace 30 s
  assert.equal(r.engaged, true);
  assert.equal(r.transcriptPath, tp);
  assert.equal(r.createdAt, "2026-11-29T10:00:00Z");
  assert.equal(r.updatedAt, "2026-12-02T12:00:00.000Z");
  assert.equal(r.socket, undefined);
  // Quieta más de 2 minutos: terminó de responder.
  assert.equal(detectSessions(deps(state, root, ps, new Date("2026-12-02T12:05:00Z"))), true);
  assert.equal(state.get(A)!.status, "In review");
  assert.equal(detectSessions(deps(state, root, ps, new Date("2026-12-02T12:06:00Z"))), false); // nada cambió
  // El proceso se fue: la sesión queda terminada.
  assert.equal(detectSessions(deps(state, root, "", new Date("2026-12-02T12:07:00Z"))), true);
  assert.equal(state.get(A)!.ended, true);
});

test("detectSessions: no toca las sesiones que ya avisan por hooks ni registra lo que no tiene archivo", () => {
  const { root, state } = env();
  state.set(A, { sessionId: A, agent: "claude", cwd: "/y", project: "y", title: "con hooks", titleGeneric: false, status: "In review",
    ended: false, updatedAt: "t", createdAt: "t", archived: false, engaged: true, messages: [], socket: "/s" } as any);
  const ps = ` 1 /usr/bin/claude --resume=${A}\n 2 /usr/bin/claude --resume=${B}`;
  assert.equal(detectSessions(deps(state, root, ps, new Date("2026-12-02T12:00:00Z"))), false);
  assert.equal(state.get(A)!.title, "con hooks");
  assert.equal(state.get(B), undefined);
  // Si ese proceso sin hooks se cierra, una sesión con hooks no se marca terminada por la detección.
  detectSessions(deps(state, root, "", new Date("2026-12-02T12:01:00Z")));
  assert.equal(state.get(A)!.ended, false);
});

test("turnState: un turno cerrado (end_turn o resumen de fin de turno) es quieta; un pedido o una acción sin respuesta es trabajando", async () => {
  const { turnState } = await import("../../src/agent/detect.ts");
  const L = (o: object) => JSON.stringify(o);
  const end = [L({ type: "assistant", message: { stop_reason: "end_turn", content: [{ type: "text" }] } }), L({ type: "system", subtype: "stop_hook_summary" }), L({ type: "mode" }), L({ type: "cost-state" })];
  assert.equal(turnState(end), "idle");
  assert.equal(turnState([...end, L({ type: "user", message: { content: "seguí" } })]), "working");
  assert.equal(turnState([L({ type: "assistant", message: { stop_reason: "tool_use", content: [{ type: "tool_use" }] } })]), "working");
  assert.equal(turnState([L({ type: "user", message: { content: [{ type: "tool_result" }] } })]), "working");
  assert.equal(turnState([L({ type: "user", isMeta: true, message: { content: "x" } }), L({ type: "system", subtype: "turn_duration" })]), "idle");
  assert.equal(turnState([L({ type: "mode" })]), undefined);
});

test("detectSessions: una sesión con hooks que quedó en Trabajando sin turno abierto vuelve a Te toca", () => {
  const { root, tp, state } = env();
  writeFileSync(tp, [
    line({ type: "user", timestamp: "2026-11-25T19:00:00Z", message: { content: "hacé x" } }),
    line({ type: "assistant", timestamp: "2026-11-25T19:13:04Z", message: { stop_reason: "end_turn", content: [{ type: "text" }] } }),
    line({ type: "system", subtype: "stop_hook_summary", timestamp: "2026-11-25T19:13:06Z" }),
    line({ type: "bridge-session" }),
  ].join("\n") + "\n");
  utimesSync(tp, new Date("2026-12-02T13:58:38Z"), new Date("2026-12-02T13:58:38Z"));
  state.set(A, { sessionId: A, agent: "claude", cwd: "/y", project: "y", title: "con hooks", titleGeneric: false, status: "In progress",
    ended: false, updatedAt: "2026-12-02T13:58:38.879Z", createdAt: "t", archived: false, engaged: true, messages: [], socket: "/s", transcriptPath: tp } as any);
  const ps = ` 1 /usr/bin/claude --resume=${A}`;
  // Recién movida: todavía no se toca.
  assert.equal(detectSessions(deps(state, root, ps, new Date("2026-12-02T13:59:00Z"))), false);
  assert.equal(detectSessions(deps(state, root, ps, new Date("2026-12-02T14:10:00Z"))), true);
  assert.equal(state.get(A)!.status, "In review");
  assert.equal(state.get(A)!.updatedAt, "2026-12-02T13:58:38.879Z"); // no la hace parecer más nueva
  // Con un pedido abierto sigue trabajando.
  state.get(A)!.status = "In progress";
  writeFileSync(tp, line({ type: "user", timestamp: "2026-12-02T14:00:00Z", message: { content: "otra cosa" } }) + "\n");
  utimesSync(tp, new Date("2026-12-02T14:00:00Z"), new Date("2026-12-02T14:00:00Z"));
  assert.equal(detectSessions(deps(state, root, ps, new Date("2026-12-02T14:20:00Z"))), false);
  assert.equal(state.get(A)!.status, "In progress");
});

test("transcriptInfo: una sesión programada trae el nombre de su tarea", () => {
  const info = transcriptInfo([line({ type: "user", cwd: "/x", entrypoint: "claude-desktop", timestamp: "2026-12-01T14:00:00Z",
    origin: { kind: "task-notification", subkind: "scheduled-trigger" }, message: { content: '<scheduled-task name="radar-ia-telegram" file="/x"> run' } })]);
  assert.equal(info.scheduled, "radar-ia-telegram");
  assert.equal(info.engaged, true);
});
