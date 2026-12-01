import { test } from "node:test";
import assert from "node:assert/strict";
import { redact } from "../src/redact.ts";

test("redact tapa claves conocidas", () => {
  const cases = [
    "sk-ant-api03-abcdefghijklmnopqrstuv", "ghp_ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789", "gho_ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789",
    "AKIAABCDEFGHIJKLMNOP", "xoxb-123456789-abcdefgh",
  ];
  for (const s of cases) {
    const out = redact(`usar ${s} acá`);
    assert.ok(!out.includes(s), `no tapó ${s}`);
    assert.ok(out.includes("•••"));
  }
});

test("redact tapa el valor después de password=, token=, secret= y Authorization: Bearer", () => {
  const out = redact('curl -H "Authorization: Bearer abc.def.ghi" "x?token=t0k3n&password=hunter2" SECRET=s3cr3t');
  for (const s of ["abc.def.ghi", "t0k3n", "hunter2", "s3cr3t"]) assert.ok(!out.includes(s), `no tapó ${s}`);
});

test("redact deja igual el texto sin secretos", () => {
  assert.equal(redact("touch a.txt && ls -la"), "touch a.txt && ls -la");
});

test("redact recorta a 2000 caracteres después de enmascarar", () => {
  const out = redact("x".repeat(5000));
  assert.equal(out.length, 2000);
  assert.ok(out.endsWith("…"));
});

import { redactInput } from "../src/redact.ts";

test("I5: redactInput tapa secretos entre comillas y por nombre de clave", () => {
  const out = redactInput({ command: 'mysql --password="hunter2" && export API_TOKEN="abc123def"', token: "plainsecret", api_key: "k123", nested: { password: "p" }, ok: "touch a" });
  for (const s of ["hunter2", "abc123def", "plainsecret", "k123"]) assert.ok(!out.includes(s), `no tapó ${s}: ${out}`);
  assert.ok(out.includes("touch a"));
  assert.ok(!/"p"/.test(out));
});

test("tapa tokens en JSON con comillas y los tokens de máquina vkm_", () => {
  assert.equal(redact('{"token":"abcDEF123456","messagingToken": "zzz999", "x": 1}'), '{"token":"•••","messagingToken": "•••", "x": 1}');
  assert.equal(redact("vkm_AbCdEfGhIjKlMnOpQrStUvWx123"), "•••");
});
