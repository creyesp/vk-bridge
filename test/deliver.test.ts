import { test } from "node:test";
import assert from "node:assert/strict";
import net from "node:net";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { deliverMessage } from "../src/deliver.ts";

test("escribe auth y el mensaje como líneas JSON", async () => {
  const sock = join(mkdtempSync(join(tmpdir(), "vkd-")), "s.sock");
  const lines: string[] = [];
  const srv = net.createServer((c) => { let buf = ""; c.on("data", (d) => (buf += d)); c.on("end", () => lines.push(...buf.split("\n").filter(Boolean))); });
  await new Promise<void>((ok) => srv.listen(sock, ok));
  const r = await deliverMessage(sock, "tok", "hola\n\"mundo\"");
  assert.deepEqual(r, { ok: true });
  await new Promise((ok) => setTimeout(ok, 50));
  assert.deepEqual(lines.map((l) => JSON.parse(l)), [
    { type: "auth", token: "tok" },
    { type: "user", message: { role: "user", content: "hola\n\"mundo\"" } },
  ]);
  srv.close();
});

test("socket inexistente = sesión cerrada", async () => {
  assert.deepEqual(await deliverMessage("/tmp/no-existe-vkb.sock", "t", "x"), { ok: false, reason: "sesión cerrada" });
});

test("sin poder conectar a tiempo = sin respuesta", async () => {
  const r = await deliverMessage("/tmp/x.sock", "t", "x", 1, () => new net.Socket());
  assert.deepEqual(r, { ok: false, reason: "sin respuesta" });
});
