import { test } from "node:test";
import assert from "node:assert/strict";
import { tmuxAlive, capture, pasteAndSend, type Run } from "../../src/agent/tmux.ts";

const SID = "0123abcd-1111-4222-8333-444455556666";
type Call = { file: string; args: string[]; input?: string; t?: number };

function fakeRun(codes: Record<string, number> = {}, out = ""): { run: Run; calls: Call[] } {
  const calls: Call[] = [];
  const run: Run = async (file, args, input) => { calls.push({ file, args, input }); return { code: codes[args[0]] ?? 0, stdout: out }; };
  return { run, calls };
}

test("pasteAndSend: carga el buffer por stdin, lo pega como bloque, espera 300 ms y manda Enter", async () => {
  const { run, calls } = fakeRun();
  const waits: number[] = [];
  const r = await pasteAndSend(run, "/bin/tmux", "vkb-0123abcd", SID, "hola\nchau", async (ms) => { waits.push(ms); calls.push({ file: "sleep", args: [String(ms)] }); });
  assert.deepEqual(r, { ok: true });
  assert.deepEqual(calls.map((c) => [c.file, ...c.args]), [
    ["/bin/tmux", "load-buffer", "-b", "vkb-0123abcd", "-"],
    ["/bin/tmux", "paste-buffer", "-p", "-d", "-b", "vkb-0123abcd", "-t", "vkb-0123abcd"],
    ["sleep", "300"],
    ["/bin/tmux", "send-keys", "-t", "vkb-0123abcd", "Enter"],
  ]);
  assert.equal(calls[0].input, "hola\nchau");
});

test("un texto que empieza con - o ; viaja solo por stdin, nunca como argumento", async () => {
  for (const text of ["-t otra", "; rm -rf /"]) {
    const { run, calls } = fakeRun();
    await pasteAndSend(run, "tmux", "vkb-x", SID, text, async () => {});
    assert.ok(calls.every((c) => !c.args.includes(text)));
    assert.equal(calls[0].input, text);
  }
});

test("si load-buffer falla, no pega ni manda Enter", async () => {
  const { run, calls } = fakeRun({ "load-buffer": 1 });
  const r = await pasteAndSend(run, "tmux", "vkb-x", SID, "hola", async () => {});
  assert.equal(r.ok, false);
  assert.equal(calls.length, 1);
});

test("si paste-buffer falla, no manda Enter", async () => {
  const { run, calls } = fakeRun({ "paste-buffer": 1 });
  const r = await pasteAndSend(run, "tmux", "vkb-x", SID, "hola", async () => {});
  assert.equal(r.ok, false);
  assert.ok(!calls.some((c) => c.args[0] === "send-keys"));
});

test("tmuxAlive: has-session con código 0 es vivo, 1 es muerto", async () => {
  assert.equal(await tmuxAlive(fakeRun().run, "tmux", "vkb-x"), true);
  assert.equal(await tmuxAlive(fakeRun({ "has-session": 1 }).run, "tmux", "vkb-x"), false);
  const { run, calls } = fakeRun();
  await tmuxAlive(run, "tmux", "vkb-x");
  assert.deepEqual(calls[0].args, ["has-session", "-t", "vkb-x"]);
});

test("capture: devuelve la pantalla de capture-pane -p", async () => {
  const { run, calls } = fakeRun({}, "pantalla");
  assert.equal(await capture(run, "tmux", "vkb-x"), "pantalla");
  assert.deepEqual(calls[0].args, ["capture-pane", "-p", "-t", "vkb-x"]);
});
