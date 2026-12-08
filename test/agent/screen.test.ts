import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { screenIsFree } from "../../src/agent/screen.ts";

const fx = (n: string) => readFileSync(new URL(`../fixtures/claude-screens/${n}.txt`, import.meta.url), "utf8");
const RULE = "─".repeat(40);

test("quieta y trabajando: el cuadro de texto está libre", () => {
  assert.equal(screenIsFree(fx("idle")), true);
  assert.equal(screenIsFree(fx("busy")), true);
});

test("con un diálogo de permiso o de confianza de la carpeta: no está libre", () => {
  assert.equal(screenIsFree(fx("permission")), false);
  assert.equal(screenIsFree(fx("trust-folder")), false);
});

test("pantalla vacía: no está libre", () => {
  assert.equal(screenIsFree(""), false);
});

test("cuadro de texto más una marca de diálogo: no está libre", () => {
  assert.equal(screenIsFree([RULE, "❯ ", RULE, " Esc to cancel"].join("\n")), false);
});

test("una línea ❯ sin reglas arriba y abajo no es el cuadro de texto", () => {
  assert.equal(screenIsFree([" Elegí:", " ❯ 1. Yes", "   2. No"].join("\n")), false);
});

test("las marcas distinguen mayúsculas: «esc to interrupt» no es «Esc to cancel»", () => {
  assert.equal(screenIsFree([RULE, "❯ ", RULE, "  esc to interrupt · esc to cancel"].join("\n")), true);
});

test("solo cuentan las últimas 30 líneas", () => {
  const old = [" Do you want to proceed?", ...Array(40).fill("texto")].join("\n");
  assert.equal(screenIsFree(old + "\n" + [RULE, "❯ ", RULE].join("\n")), true);
});

test("las líneas vacías del final no cuentan en las 30", () => {
  assert.equal(screenIsFree([RULE, "❯ ", RULE, ...Array(60).fill("")].join("\n")), true);
});

test("con un texto de varias líneas ya escrito en el cuadro, sigue libre (para mandar el Enter)", () => {
  const typed = fx("idle").replace(/❯\s+Try "fix lint errors"/, "❯ Uno.\n  Respondé solo LISTO-UNO.");
  assert.ok(typed.includes("❯ Uno."));
  assert.equal(screenIsFree(typed), true);
});
