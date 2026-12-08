import { test } from "node:test";
import assert from "node:assert/strict";
import { termCommand, TERM_KEYS, textToHex } from "../../src/agent/terminal.ts";
import type { Run } from "../../src/agent/tmux.ts";

const T = "vkb-0123abcd";
function deps(rec: any, codes: Record<string, number> = {}, out = "PANTALLA") {
  const calls: string[][] = [];
  const run: Run = async (_f, args) => { calls.push(args); return { code: codes[args[0]] ?? 0, stdout: out }; };
  return { calls, d: { state: { get: (sid: string) => (sid === "S" ? rec : undefined) } as any, run, tmuxBin: "tmux" } };
}

test("term-screen: devuelve la pantalla con colores del tmux de vk", async () => {
  const { calls, d } = deps({ tmux: T });
  const r = await termCommand({ id: "1", type: "term-screen", sessionId: "S" }, d);
  assert.deepEqual(r, { ok: true, data: { screen: "PANTALLA" } });
  assert.deepEqual(calls.at(-1), ["capture-pane", "-p", "-e", "-t", T]);
});

test("sin tmux de vk, con un nombre que no es de vk o con el tmux cerrado, no hay terminal", async () => {
  assert.equal((await termCommand({ id: "1", type: "term-screen", sessionId: "S" }, deps({}).d)).ok, false);
  assert.equal((await termCommand({ id: "1", type: "term-screen", sessionId: "S" }, deps({ tmux: "otra; rm" }).d)).ok, false);
  assert.equal((await termCommand({ id: "1", type: "term-screen", sessionId: "X" }, deps({ tmux: T }).d)).ok, false);
  const r = await termCommand({ id: "1", type: "term-screen", sessionId: "S" }, deps({ tmux: T }, { "has-session": 1 }).d);
  assert.deepEqual(r, { ok: false, reason: "la terminal de esta sesión está cerrada" });
});

test("term-input: una tecla de la lista va por nombre; el texto va en hexadecimal, nunca como argumento", async () => {
  const { calls, d } = deps({ tmux: T });
  assert.deepEqual(await termCommand({ id: "1", type: "term-input", sessionId: "S", key: "C-c" }, d), { ok: true });
  assert.deepEqual(calls.at(-1), ["send-keys", "-t", T, "C-c"]);
  assert.deepEqual(await termCommand({ id: "1", type: "term-input", sessionId: "S", text: "-t ñ" }, d), { ok: true });
  assert.deepEqual(calls.at(-1), ["send-keys", "-t", T, "-H", "2d", "74", "20", "c3", "b1"]);
});

test("term-input rechaza teclas fuera de la lista, texto con caracteres de control y texto largo", async () => {
  const { d } = deps({ tmux: T });
  assert.equal((await termCommand({ id: "1", type: "term-input", sessionId: "S", key: "C-b" }, d)).ok, false);
  assert.equal((await termCommand({ id: "1", type: "term-input", sessionId: "S", text: "a\u001b[A" }, d)).ok, false);
  assert.equal((await termCommand({ id: "1", type: "term-input", sessionId: "S", text: "x".repeat(2001) }, d)).ok, false);
  assert.equal((await termCommand({ id: "1", type: "term-input", sessionId: "S" }, d)).ok, false);
});

test("la lista de teclas no incluye el prefijo de tmux ni nada que salga de la sesión", () => {
  assert.ok(!TERM_KEYS.includes("C-b"));
  assert.ok(TERM_KEYS.includes("Enter") && TERM_KEYS.includes("Escape") && TERM_KEYS.includes("BTab"));
  assert.equal(textToHex("é"), "c3 a9");
});
