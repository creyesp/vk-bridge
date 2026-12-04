import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { handleEvent, type HandlerDeps } from "../src/handler.ts";
import { State } from "../src/state.ts";
import type { HookEvent } from "../src/types.ts";

const tmp = () => mkdtempSync(join(tmpdir(), "vkb-"));
const ev = (name: string, over: Partial<HookEvent> = {}): HookEvent => ({
  agent: "claude", hook_event_name: name, session_id: "S1", cwd: "/Users/x/Projects/repo-a",
  env: { entrypoint: "cli", messagingSocket: "/tmp/cc-socks/1.sock", messagingToken: "tok" }, ...over,
});
let clock = 0;
function deps(state = State.load(join(tmp(), "state.json"))): HandlerDeps {
  return { state, branchOf: () => "main", resolveProjectName: () => "repo-a", now: () => new Date(Date.UTC(2026, 10, 30, 12, 0, clock++)) };
}

test("SessionStart crea el registro en Te toca (todavía no trabaja)", () => {
  const d = deps();
  handleEvent(ev("SessionStart"), d);
  const r = d.state.get("S1")!;
  assert.equal(r.status, "In review");
  assert.equal(r.project, "repo-a");
  assert.equal(r.title, "[Claude] Sesión S1");
  assert.equal(r.titleGeneric, true);
  assert.equal(r.origin, "terminal");
  assert.equal(r.socket, "/tmp/cc-socks/1.sock");
  assert.equal(r.token, "tok");
  assert.equal(r.archived, false);
  assert.deepEqual(r.messages, []);
});

test("título, columnas, respuesta y error", () => {
  const d = deps();
  handleEvent(ev("SessionStart"), d);
  handleEvent(ev("UserPromptSubmit", { prompt: "arreglá el login" }), d);
  assert.equal(d.state.get("S1")!.title, "[Claude] arreglá el login");
  handleEvent(ev("UserPromptSubmit", { prompt: "otra" }), d);
  assert.equal(d.state.get("S1")!.title, "[Claude] arreglá el login");
  const before = d.state.get("S1")!.updatedAt;
  handleEvent(ev("Stop", { last_assistant_message: "Listo." }), d);
  const r = d.state.get("S1")!;
  assert.equal(r.status, "In review");
  assert.equal(r.lastMessage, "Listo.");
  assert.ok(r.updatedAt > before);
  handleEvent(ev("StopFailure", { error: "rate_limit" }), d);
  assert.equal(d.state.get("S1")!.error, "rate_limit");
  handleEvent(ev("SessionEnd"), d);
  const e = d.state.get("S1")!;
  assert.equal(e.status, "Done");
  assert.equal(e.ended, true);
  assert.ok(e.endedAt);
});

test("resume reabre sin duplicar", () => {
  const d = deps();
  handleEvent(ev("SessionStart"), d);
  handleEvent(ev("SessionEnd"), d);
  handleEvent(ev("SessionStart", { source: "resume" }), d);
  assert.equal(d.state.all().length, 1);
  assert.equal(d.state.get("S1")!.status, "In review"); // abierta otra vez, esperándote
  assert.equal(d.state.get("S1")!.ended, false);
});

test("evento filtrado no crea nada", () => {
  const d = deps();
  handleEvent(ev("SessionStart", { env: { entrypoint: "sdk-ts" } }), d);
  assert.equal(d.state.all().length, 0);
});

test("state.json con permisos 600", () => {
  const p = join(tmp(), "state.json");
  const d = deps(State.load(p));
  handleEvent(ev("SessionStart"), d);
  assert.equal(statSync(p).mode & 0o777, 0o600);
});

test("carga un state.json del formato viejo", () => {
  const p = join(tmp(), "state.json");
  writeFileSync(p, JSON.stringify({ OLD: { issueId: "i", projectId: "p", agent: "claude", cwd: "/Users/x/Projects/w", status: "In review", titleGeneric: false, ended: false } }));
  const s = State.load(p, { resolveProjectName: (cwd) => (cwd === "/Users/x/Projects/w" ? "repo-w" : "?") });
  const r = s.get("OLD")!;
  assert.equal(r.sessionId, "OLD");
  assert.equal(r.archived, false);
  assert.deepEqual(r.messages, []);
  assert.ok(r.updatedAt && r.createdAt);
  assert.equal(r.title, "[Claude] Sesión OLD");
  assert.equal(r.project, "repo-w");
});

test("engaged: SessionStart solo no; prompt o respuesta sí", () => {
  const d = deps();
  handleEvent(ev("SessionStart"), d);
  assert.equal(d.state.get("S1")!.engaged, false);
  handleEvent(ev("UserPromptSubmit", { prompt: "hola" }), d);
  assert.equal(d.state.get("S1")!.engaged, true);
  const d2 = deps();
  handleEvent(ev("Stop", { session_id: "S2", last_assistant_message: "x" }), d2);
  assert.equal(d2.state.get("S2")!.engaged, true);
});

test("un evento que mueve la tarjeta la desarchiva", () => {
  const d = deps();
  handleEvent(ev("UserPromptSubmit", { prompt: "x" }), d);
  d.state.get("S1")!.archived = true;
  handleEvent(ev("Stop", { last_assistant_message: "te toca" }), d);
  assert.equal(d.state.get("S1")!.archived, false);
});

test("un prompt que es solo <system-reminder> no fija el título", () => {
  const d = deps();
  handleEvent(ev("UserPromptSubmit", { prompt: "<system-reminder>contexto</system-reminder>" }), d);
  assert.equal(d.state.get("S1")!.titleGeneric, true);
  handleEvent(ev("UserPromptSubmit", { prompt: "Arreglá el login" }), d);
  assert.equal(d.state.get("S1")!.title, "[Claude] Arreglá el login");
});

test("al cargar, un título viejo con <system-reminder> vuelve a ser genérico", () => {
  const dir = mkdtempSync(join(tmpdir(), "vkt-"));
  const p = join(dir, "state.json");
  writeFileSync(p, JSON.stringify({ S9: { agent: "claude", cwd: "/x", project: "x", title: "[Claude] <system-reminder> You are operating", titleGeneric: false, status: "In review" } }));
  const s = State.load(p);
  assert.equal(s.get("S9")!.title, "[Claude] Sesión S9");
  assert.equal(s.get("S9")!.titleGeneric, true);
});

test("al cargar, un proyecto «Sin repo» se vuelve a calcular", () => {
  const dir = mkdtempSync(join(tmpdir(), "vkt-"));
  const p = join(dir, "state.json");
  writeFileSync(p, JSON.stringify({ S8: { agent: "claude", cwd: "/home/x/datalake", project: "Sin repo", title: "[Claude] hola", titleGeneric: false, status: "In review" } }));
  assert.equal(State.load(p, { resolveProjectName: () => "datalake" }).get("S8")!.project, "datalake");
});

test("guarda la ruta del transcript de la sesión principal, no la de un subagente", () => {
  const d = deps();
  handleEvent(ev("SessionStart", { transcript_path: "/t/S1.jsonl" }), d);
  handleEvent(ev("PostToolUse", { transcript_path: "/t/sub.jsonl", agent_id: "ag1" }), d);
  assert.equal(d.state.get("S1")!.transcriptPath, "/t/S1.jsonl");
});

test("un hook sobre una sesión detectada sin hooks le saca la marca y le da su socket", () => {
  const d = deps();
  d.state.set("S1", { sessionId: "S1", agent: "claude", cwd: "/x", project: "x", title: "t", titleGeneric: false, status: "In review",
    ended: false, updatedAt: "t", createdAt: "t", archived: false, engaged: true, messages: [], detected: true } as any);
  handleEvent(ev("UserPromptSubmit", { prompt: "hola" }), d);
  const r = d.state.get("S1")!;
  assert.equal(r.detected, undefined);
  assert.equal(r.socket, "/tmp/cc-socks/1.sock");
});

test("SessionStart de una sesión que la app reabre no la pasa a Trabajando ni la hace más nueva", () => {
  const d = deps();
  handleEvent(ev("UserPromptSubmit", { prompt: "hola" }), d);
  handleEvent(ev("Stop"), d);
  const before = d.state.get("S1")!.updatedAt;
  handleEvent(ev("SessionStart"), d);
  assert.equal(d.state.get("S1")!.status, "In review");
  assert.equal(d.state.get("S1")!.updatedAt, before);
});

test("I2: un evento no cambia el socket ni el token si el socket no es del usuario del agente", () => {
  const d = { ...deps(), socketOk: (p: string) => p === "/tmp/cc-socks/1.sock" };
  handleEvent(ev("SessionStart"), d);
  handleEvent(ev("UserPromptSubmit", { env: { entrypoint: "cli", messagingSocket: "/tmp/ajeno.sock", messagingToken: "otro" } }), d);
  const r = d.state.get("S1")!;
  assert.equal(r.socket, "/tmp/cc-socks/1.sock");
  assert.equal(r.token, "tok");
});

test("I2: socketOwnedByMe acepta un socket propio y rechaza uno que no existe", async () => {
  const { socketOwnedByMe } = await import("../src/handler.ts");
  const net = await import("node:net");
  const p = join(tmp(), "s.sock");
  const srv = net.createServer().listen(p);
  await new Promise((ok) => srv.on("listening", ok));
  try {
    assert.equal(socketOwnedByMe(p), true);
    assert.equal(socketOwnedByMe(join(tmp(), "no.sock")), false);
    const f = join(tmp(), "archivo"); writeFileSync(f, "x");
    assert.equal(socketOwnedByMe(f), false);
  } finally { srv.close(); }
});
