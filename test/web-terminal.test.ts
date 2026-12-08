import { test } from "node:test";
import assert from "node:assert/strict";

const W = () => import("../src/web/terminal.js");

test("ansiLines: texto plano, un segmento por línea", async () => {
  const { ansiLines } = await W();
  assert.deepEqual(ansiLines("hola\nchau"), [[{ text: "hola" }], [{ text: "chau" }]]);
});

test("ansiLines: colores básicos, brillantes, 256, rgb, negrita, inverso y reset", async () => {
  const { ansiLines } = await W();
  const [l] = ansiLines("\u001b[31mR\u001b[1;92mV\u001b[0m n \u001b[38;5;208mN\u001b[48;2;1;2;3mB\u001b[7mI\u001b[m");
  assert.deepEqual(l, [
    { text: "R", fg: "ansi-1" },
    { text: "V", fg: "ansi-10", bold: true },
    { text: " n " },
    { text: "N", fg: "#ff8700" },
    { text: "B", fg: "#ff8700", bg: "rgb(1,2,3)" },
    { text: "I", fg: "#ff8700", bg: "rgb(1,2,3)", inverse: true },
  ]);
});

test("ansiLines: descarta las secuencias que no son de color, sin dejar basura", async () => {
  const { ansiLines } = await W();
  assert.deepEqual(ansiLines("a\u001b[?25lb\u001b]0;titulo\u0007c\u001b(Bd"), [[{ text: "abcd" }]]);
});

test("keyToTmux: teclas especiales por nombre, letras como texto, atajos del navegador afuera", async () => {
  const { keyToTmux } = await W();
  const k = (key: string, m: Record<string, boolean> = {}) => keyToTmux({ key, ctrlKey: false, shiftKey: false, altKey: false, metaKey: false, ...m });
  assert.deepEqual(k("Enter"), { key: "Enter" });
  assert.deepEqual(k("Enter", { altKey: true }), { key: "M-Enter" });
  assert.deepEqual(k("Tab", { shiftKey: true }), { key: "BTab" });
  assert.deepEqual(k("ArrowUp"), { key: "Up" });
  assert.deepEqual(k("Backspace"), { key: "BSpace" });
  assert.deepEqual(k("Escape"), { key: "Escape" });
  assert.deepEqual(k("c", { ctrlKey: true }), { key: "C-c" });
  assert.deepEqual(k("ñ"), { text: "ñ" });
  assert.deepEqual(k("1"), { text: "1" });
  assert.equal(k("v", { metaKey: true }), null);
  assert.equal(k("b", { ctrlKey: true }), null);
  assert.equal(k("Shift"), null);
});
