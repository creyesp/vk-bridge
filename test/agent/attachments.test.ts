import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname, basename } from "node:path";
import { safeName, saveAttachment, withAttachments } from "../../src/agent/attachments.ts";

test("safeName saca rutas, puntos iniciales y caracteres raros", () => {
  assert.equal(safeName("../../etc/passwd"), "passwd");
  assert.equal(safeName("foto 1.png"), "foto 1.png");
  assert.equal(safeName("mi nota (1).txt"), "mi nota (1).txt");
  assert.equal(safeName("..\\..\\x.txt"), "x.txt");
  assert.equal(safeName(".env"), "env");
  assert.equal(safeName("a\u0000b;rm -rf.csv"), "a_b_rm -rf.csv");
  assert.equal(safeName(""), "archivo");
  assert.equal(safeName("x".repeat(300) + ".png").length <= 120, true);
});

test("saveAttachment guarda en inbox/<sesión> con permisos 600 sin pisar", () => {
  const dir = mkdtempSync(join(tmpdir(), "inb-"));
  const a = saveAttachment(dir, "S1", "../foto.png", Buffer.from("x"), new Date(Date.UTC(2026, 10, 30, 12, 0, 0)));
  const b = saveAttachment(dir, "S1", "foto.png", Buffer.from("y"), new Date(Date.UTC(2026, 10, 30, 12, 0, 0)));
  assert.equal(dirname(a), join(dir, "S1"));
  assert.notEqual(a, b);
  assert.match(basename(a), /foto\.png$/);
  assert.equal(readFileSync(a, "utf8"), "x");
  assert.equal(statSync(a).mode & 0o777, 0o600);
  assert.throws(() => saveAttachment(dir, "../S1", "x", Buffer.from("")));
});

test("withAttachments suma una línea por archivo", () => {
  assert.equal(withAttachments("mirá", ["/a/b.png"]), "mirá\n\nAdjunto: /a/b.png");
  assert.equal(withAttachments("", ["/a/b.png", "/a/c.pdf"]), "Adjunto: /a/b.png\nAdjunto: /a/c.pdf");
  assert.equal(withAttachments("hola", []), "hola");
});
