import { test } from "node:test";
import assert from "node:assert/strict";
import { meaningfulText, titleFor, descriptionFor } from "../src/card.ts";

test("título usa session_title antes que prompt", () => {
  assert.equal(titleFor({ agent: "claude", session_title: "Arreglar login", prompt: "otra cosa", session_id: "abcdef123" }), "[Claude] Arreglar login");
  assert.equal(titleFor({ agent: "codex", prompt: "hola", session_id: "abcdef123" }), "[Codex] hola");
});
test("título largo y multilínea se recorta a un renglón de 80", () => {
  const p = "línea uno \"comillas\" 🚀\n" + "x".repeat(200);
  const t = titleFor({ agent: "claude", prompt: p, session_id: "s" });
  assert.ok(t.startsWith("[Claude] "));
  const body = t.slice("[Claude] ".length);
  assert.ok(!t.includes("\n"));
  assert.ok([...body].length <= 80, `largo ${[...body].length}`);
  assert.ok(body.endsWith("…"));
});
test("título sin prompt", () => {
  assert.equal(titleFor({ agent: "claude", session_id: "abcdef1234567" }), "[Claude] Sesión abcdef12");
});
test("descripción", () => {
  const d = descriptionFor({ agent: "claude", cwd: "/Users/x/Projects/a", branch: "main", session_id: "S1", origin: "app", lastMessage: "y".repeat(5000), error: "rate_limit" });
  assert.ok(d.includes("claude --resume S1"));
  assert.ok(d.includes("/Users/x/Projects/a"));
  assert.ok(d.includes("main"));
  assert.ok(d.includes("Puerta: app"));
  assert.ok(d.includes("Error: rate_limit"));
  assert.ok(d.includes("y".repeat(2000) + "…"));
  assert.ok(!d.includes("y".repeat(2001)));
  const c = descriptionFor({ agent: "codex", cwd: "/a", session_id: "C1", origin: "terminal" });
  assert.ok(c.includes("codex resume C1"));
  assert.ok(c.includes("Puerta: terminal"));
});

test("titleFor ignora los bloques <system-reminder> del prompt", () => {
  const prompt = "<system-reminder>\nLinked sessions now: x\n</system-reminder>\n\n<system-reminder>otro</system-reminder>\nArreglá el login de la app";
  assert.equal(titleFor({ agent: "claude", prompt, session_id: "abcdef123" }), "[Claude] Arreglá el login de la app");
  assert.equal(titleFor({ agent: "claude", prompt: "<system-reminder>solo esto</system-reminder>", session_id: "abcdef123" }), "[Claude] Sesión abcdef12");
  assert.equal(meaningfulText("<system-reminder>x</system-reminder>  "), "");
});
