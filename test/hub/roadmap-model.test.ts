import { test } from "node:test";
import assert from "node:assert/strict";
import { isDay, parseWho, oneOf, cleanName, newId, TASK_STATUSES, LOCKABLE } from "../../src/hub/roadmap-model.ts";

test("isDay acepta días reales y rechaza el resto", () => {
  assert.equal(isDay("2027-02-23"), true);
  for (const v of ["2026-02-30", "2027-2-3", 123, "", null]) assert.equal(isDay(v), false);
});

test("parseWho acepta persona, tercero y frente", () => {
  for (const w of ["person:cesar", "external:OpenAI", "front:desarrollo"]) assert.equal(parseWho(w), w);
  for (const w of ["cesar", "person:", "otro:x", 3]) assert.throws(() => parseWho(w), /espera a/);
});

test("oneOf devuelve el valor o tira con el nombre", () => {
  assert.equal(oneOf(TASK_STATUSES, "dark", "estado"), "dark");
  assert.throws(() => oneOf(TASK_STATUSES, "Done", "estado"), /estado inválido/);
});

test("cleanName recorta y exige texto", () => {
  assert.equal(cleanName("  ab  "), "ab");
  assert.equal(cleanName("x".repeat(80)).length, 60);
  assert.throws(() => cleanName(" "), /falta el nombre/);
  assert.throws(() => cleanName(undefined), /falta el nombre/);
});

test("newId da 12 hex y LOCKABLE incluye estado e iniciativa", () => {
  assert.match(newId(), /^[a-f0-9]{12}$/);
  assert.ok(LOCKABLE.includes("status") && LOCKABLE.includes("initiativeId"));
});
