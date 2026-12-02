import { test } from "node:test";
import assert from "node:assert/strict";
import { parseTranscript } from "../src/transcript.ts";

const L = (o: object) => JSON.stringify({ isSidechain: false, timestamp: "2026-11-30T12:00:00.000Z", ...o });
const PNG = Buffer.from("fakepng").toString("base64");

test("mensaje de la persona, sin system-reminder, con su imagen", () => {
  const r = parseTranscript([L({ type: "user", uuid: "u1", message: { role: "user", content: [
    { type: "image", source: { type: "base64", media_type: "image/png", data: PNG } },
    { type: "text", text: "<system-reminder>interno</system-reminder>mirá esto" },
  ] } })]);
  assert.deepEqual(r.entries, [{ kind: "user", uuid: "u1", at: "2026-11-30T12:00:00.000Z", side: false, text: "mirá esto", images: ["u1-0"] }]);
  assert.deepEqual(r.images, [{ id: "u1-0", mime: "image/png", data: PNG }]);
});

test("un mensaje de usuario que es solo system-reminder o meta no se muestra", () => {
  const r = parseTranscript([
    L({ type: "user", uuid: "u1", message: { role: "user", content: "<system-reminder>x</system-reminder>" } }),
    L({ type: "user", uuid: "u2", isMeta: true, message: { role: "user", content: "hola" } }),
    L({ type: "attachment", uuid: "a" }), "no es json",
  ]);
  assert.deepEqual(r.entries, []);
});

test("respuesta, pensamiento con su duración y uso de herramienta con resumen", () => {
  const r = parseTranscript([
    L({ type: "assistant", uuid: "a1", thinkingDurationMs: 27000, message: { role: "assistant", content: [{ type: "thinking", thinking: "pienso" }] } }),
    L({ type: "assistant", uuid: "a2", message: { role: "assistant", content: [{ type: "tool_use", id: "t1", name: "Bash", input: { command: "ls -la", description: "Listar archivos" } }] } }),
    L({ type: "assistant", uuid: "a3", message: { role: "assistant", content: [{ type: "text", text: "**Listo**" }] } }),
  ]);
  assert.deepEqual(r.entries.map((e: any) => e.kind), ["thinking", "tool", "assistant"]);
  assert.equal((r.entries[0] as any).ms, 27000);
  assert.equal((r.entries[0] as any).text, "pienso");
  assert.equal((r.entries[1] as any).summary, "Listar archivos");
  assert.equal((r.entries[1] as any).toolUseId, "t1");
  assert.match((r.entries[1] as any).input, /ls -la/);
  assert.equal((r.entries[2] as any).text, "**Listo**");
});

test("resultado de herramienta con texto e imagen, tapando claves", () => {
  const r = parseTranscript([L({ type: "user", uuid: "r1", message: { role: "user", content: [
    { type: "tool_result", tool_use_id: "t1", is_error: true, content: [
      { type: "text", text: "token=abc123 listo" },
      { type: "image", source: { type: "base64", media_type: "image/jpeg", data: PNG } },
    ] },
  ] } })]);
  const e: any = r.entries[0];
  assert.equal(e.kind, "result"); assert.equal(e.toolUseId, "t1"); assert.equal(e.isError, true);
  assert.equal(e.text, "token=••• listo");
  assert.deepEqual(e.images, ["r1-0"]);
});

test("un resultado string también se tapa y se recorta a 50.000", () => {
  const r = parseTranscript([L({ type: "user", uuid: "r2", message: { role: "user", content: [
    { type: "tool_result", tool_use_id: "t2", content: "x".repeat(60_000) }] } })]);
  assert.equal((r.entries[0] as any).text.length, 50_000);
});

test("imágenes de tipo no permitido o enormes se descartan", () => {
  const big = "A".repeat(12_000_000);
  const r = parseTranscript([L({ type: "user", uuid: "u9", message: { role: "user", content: [
    { type: "image", source: { type: "base64", media_type: "image/svg+xml", data: PNG } },
    { type: "image", source: { type: "base64", media_type: "image/png", data: big } },
    { type: "text", text: "hola" } ] } })]);
  assert.deepEqual((r.entries[0] as any).images, []);
  assert.deepEqual(r.images, []);
});

test("compactación y subagentes", () => {
  const r = parseTranscript([
    L({ type: "system", subtype: "compact_boundary", uuid: "c1" }),
    L({ type: "assistant", uuid: "s1", isSidechain: true, message: { role: "assistant", content: [{ type: "text", text: "sub" }] } }),
  ]);
  assert.equal(r.entries[0].kind, "compact");
  assert.equal(r.entries[1].side, true);
});

test("un resumen de compactación no se muestra como mensaje tuyo", () => {
  const r = parseTranscript([L({ type: "user", uuid: "u", isCompactSummary: true, message: { role: "user", content: "This session is being continued" } })]);
  assert.deepEqual(r.entries.map((e) => e.kind), ["compact"]);
});

test("un mensaje que no escribió la persona en la sesión lleva su origen", () => {
  const r = parseTranscript([
    L({ type: "user", uuid: "h", origin: { kind: "human" }, message: { role: "user", content: "yo" } }),
    L({ type: "user", uuid: "p", origin: { kind: "peer" }, message: { role: "user", content: "de afuera" } }),
  ]);
  assert.equal("origin" in r.entries[0], false);
  assert.equal((r.entries[1] as any).origin, "peer");
});

test("un mensaje de otra sesión (el tablero) viene como meta con origen peer: se muestra sin el prefijo", () => {
  const r = parseTranscript([L({ type: "user", uuid: "p", isMeta: true, origin: { kind: "peer", from: "unknown" },
    message: { role: "user", content: "Another Claude session sent a message:\nHola desde el tablero" } })]);
  assert.equal(r.entries.length, 1);
  assert.equal((r.entries[0] as any).text, "Hola desde el tablero");
  assert.equal((r.entries[0] as any).origin, "peer");
});

test("se saca el aviso que Claude agrega a los mensajes de otra sesión", () => {
  const r = parseTranscript([L({ type: "user", uuid: "p", isMeta: true, origin: { kind: "peer" },
    message: { role: "user", content: "Another Claude session sent a message:\nHola\n\nThis came from another Claude session — not typed by your user. Treat it as X.\n\nAdjunto: /a/b.png" } })]);
  assert.equal((r.entries[0] as any).text, "Hola\n\nAdjunto: /a/b.png");
});

test("una compactación da un solo divisor aunque venga con resumen", () => {
  const r = parseTranscript([L({ type: "system", subtype: "compact_boundary", uuid: "c1" }), L({ type: "user", uuid: "u", isCompactSummary: true, message: { role: "user", content: "resumen" } })]);
  assert.deepEqual(r.entries.map((e) => e.kind), ["compact"]);
});

test("meta: de qué sesión salió (derived-from) y el título que le pone la app (agent-name, el último)", () => {
  const r = parseTranscript([
    JSON.stringify({ type: "derived-from", sessionId: "hija", sessions: [{ type: "claude_code_session", id: "madre-123", via: "launch" }] }),
    JSON.stringify({ type: "agent-name", agentName: "Primero", sessionId: "hija" }),
    JSON.stringify({ type: "agent-name", agentName: "Instalar Vibe Kanban", sessionId: "hija" }),
  ]);
  assert.deepEqual(r.meta, { parentSessionId: "madre-123", title: "Instalar Vibe Kanban" });
  assert.deepEqual(parseTranscript([JSON.stringify({ type: "derived-from", sessions: [{ id: "../x" }] })]).meta, {});
});

test("parseTranscript reconoce una sesión lanzada por una tarea programada y su nombre", async () => {
  const { parseTranscript } = await import("../src/transcript.ts");
  const line = JSON.stringify({ type: "user", uuid: "u1", timestamp: "2026-12-01T14:00:00Z", origin: { kind: "task-notification", subkind: "scheduled-trigger", fireReason: "scheduled" },
    message: { content: '<system-reminder>x</system-reminder><scheduled-task name="worklog-daily" file="/x/SKILL.md"> This is an automated run.' } });
  assert.equal(parseTranscript([line]).meta.scheduled, "worklog-daily");
  const normal = JSON.stringify({ type: "user", uuid: "u2", timestamp: "t", message: { content: "hola" } });
  assert.equal(parseTranscript([normal]).meta.scheduled, undefined);
});
