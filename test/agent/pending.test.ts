import { test } from "node:test";
import assert from "node:assert/strict";
import { pendingFromHook, hookOutput, PendingRegistry, answersFor } from "../../src/agent/pending.ts";

const NOW = new Date("2026-11-30T12:00:00Z");
const PERM = { hook_event_name: "PermissionRequest", tool_name: "Bash", tool_input: { command: "touch a.txt", description: "Crear a.txt" } };
const QUESTIONS = [{ question: "¿A o B?", header: "Pref", multiSelect: false, options: [{ label: "A" }, { label: "B" }] }];
const ASK = { hook_event_name: "PreToolUse", tool_name: "AskUserQuestion", tool_input: { questions: QUESTIONS } };

test("pendingFromHook arma un pedido de permiso con el input enmascarado", () => {
  const p = pendingFromHook({ ...PERM, tool_input: { command: "curl -H 'Authorization: Bearer xyz123'" } }, NOW, true)!;
  assert.equal(p.kind, "permission");
  assert.equal(p.tool, "Bash");
  assert.equal(p.actionable, true);
  assert.ok(p.requestId.length > 8);
  assert.ok(!p.inputPreview!.includes("xyz123"));
});

test("pendingFromHook arma una pregunta desde PreToolUse de AskUserQuestion", () => {
  const p = pendingFromHook(ASK, NOW, false)!;
  assert.equal(p.kind, "question");
  assert.deepEqual(p.questions, QUESTIONS);
  assert.equal(p.actionable, false);
});

test("pendingFromHook ignora PreToolUse de otra herramienta y PermissionRequest de AskUserQuestion", () => {
  assert.equal(pendingFromHook({ hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: {} }, NOW, true), null);
  assert.equal(pendingFromHook({ hook_event_name: "PermissionRequest", tool_name: "AskUserQuestion", tool_input: {} }, NOW, true), null);
});

test("hookOutput de permiso", () => {
  assert.deepEqual(hookOutput(PERM, { kind: "permission", behavior: "allow" }),
    { hookSpecificOutput: { hookEventName: "PermissionRequest", decision: { behavior: "allow" } } });
  assert.deepEqual(hookOutput(PERM, { kind: "permission", behavior: "deny", message: "no" }),
    { hookSpecificOutput: { hookEventName: "PermissionRequest", decision: { behavior: "deny", message: "no" } } });
});

test("hookOutput de pregunta conserva el input y agrega answers", () => {
  const out: any = hookOutput(ASK, { kind: "question", answers: { "¿A o B?": "A" } });
  assert.equal(out.hookSpecificOutput.hookEventName, "PreToolUse");
  assert.equal(out.hookSpecificOutput.permissionDecision, "allow");
  assert.deepEqual(out.hookSpecificOutput.updatedInput.questions, QUESTIONS);
  assert.deepEqual(out.hookSpecificOutput.updatedInput.answers, { "¿A o B?": "A" });
});

test("PendingRegistry: wait se resuelve con la decisión", async () => {
  const r = new PendingRegistry();
  const p = pendingFromHook(PERM, NOW, true)!;
  const w = r.wait("S", p, 5000);
  assert.equal(r.current("S")?.requestId, p.requestId);
  assert.equal(r.resolve(p.requestId, { kind: "permission", behavior: "allow" }), "ok");
  assert.deepEqual(await w, { kind: "permission", behavior: "allow" });
  assert.equal(r.current("S"), undefined);
});

test("PendingRegistry: wait vence con null y limpia; resolver después da unknown", async () => {
  const r = new PendingRegistry();
  const p = pendingFromHook(PERM, NOW, true)!;
  assert.equal(await r.wait("S", p, 30), null);
  assert.equal(r.current("S"), undefined);
  assert.equal(r.resolve(p.requestId, { kind: "permission", behavior: "allow" }), "unknown");
});

test("PendingRegistry: segundo resolve del mismo id da unknown", async () => {
  const r = new PendingRegistry();
  const p = pendingFromHook(PERM, NOW, true)!;
  const w = r.wait("S", p, 5000);
  r.resolve(p.requestId, { kind: "permission", behavior: "deny" });
  assert.equal(r.resolve(p.requestId, { kind: "permission", behavior: "allow" }), "unknown");
  assert.equal((await w as any).behavior, "deny");
});

test("PendingRegistry: clear corta la espera con null", async () => {
  const r = new PendingRegistry();
  const p = pendingFromHook(PERM, NOW, true)!;
  const w = r.wait("S", p, 5000);
  r.clear("S");
  assert.equal(await w, null);
});

test("answersFor une la multi-selección con coma", () => {
  const qs = [{ question: "¿Cuáles?", multiSelect: true, options: [{ label: "A" }, { label: "B" }, { label: "C" }] }, ...QUESTIONS];
  assert.deepEqual(answersFor(qs, { "¿Cuáles?": ["A", "C"], "¿A o B?": ["B"] }), { "¿Cuáles?": "A, C", "¿A o B?": "B" });
});

test("PendingRegistry: varios pedidos de la misma sesión hacen cola; el tablero ve el más viejo", async () => {
  const r = new PendingRegistry();
  const a = pendingFromHook(PERM, NOW, true)!; const b = pendingFromHook(PERM, NOW, true)!;
  const pa = r.wait("S1", a, 5000); const pb = r.wait("S1", b, 5000);
  assert.equal(r.current("S1")!.requestId, a.requestId);
  assert.equal(r.count("S1"), 2);
  r.resolve(a.requestId, { kind: "permission", behavior: "allow" });
  assert.deepEqual(await pa, { kind: "permission", behavior: "allow" });
  assert.equal(r.current("S1")!.requestId, b.requestId);
  r.cancel(b.requestId);
  assert.equal(await pb, null);
  assert.equal(r.current("S1"), undefined);
  assert.equal(r.count("S1"), 0);
});

test("PendingRegistry: clear corta todos los de la sesión", async () => {
  const r = new PendingRegistry();
  const ps = [r.wait("S1", pendingFromHook(PERM, NOW, true)!, 5000), r.wait("S1", pendingFromHook(PERM, NOW, true)!, 5000)];
  r.clear("S1");
  assert.deepEqual(await Promise.all(ps), [null, null]);
});

test("PendingRegistry: current prefiere el primer pedido que se puede contestar", async () => {
  const r = new PendingRegistry();
  const info = pendingFromHook(ASK, NOW, false)!; const perm = pendingFromHook(PERM, NOW, true)!;
  void r.wait("S1", info, 0); void r.wait("S1", perm, 5000);
  assert.equal(r.current("S1")!.requestId, perm.requestId);
  r.clear("S1");
});
