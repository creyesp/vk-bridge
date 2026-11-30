import { test } from "node:test";
import assert from "node:assert/strict";
import { newToken, hashToken, machineForToken, type Machine } from "../../src/hub/machines.ts";

test("token nuevo: prefijo vkm_ y largo", () => {
  const t = newToken();
  assert.match(t, /^vkm_[A-Za-z0-9_-]{40,}$/);
  assert.notEqual(newToken(), t);
});

test("machineForToken encuentra por hash e ignora revocadas", () => {
  const t1 = newToken(), t2 = newToken();
  const ms: Machine[] = [
    { name: "mac", tokenHash: hashToken(t1), revoked: false, mode: "present" },
    { name: "linux", tokenHash: hashToken(t2), revoked: true, mode: "present" },
  ];
  assert.equal(machineForToken(ms, t1)?.name, "mac");
  assert.equal(machineForToken(ms, t2), undefined);
  assert.equal(machineForToken(ms, "vkm_otro"), undefined);
  assert.equal(machineForToken(ms, ""), undefined);
});

test("un hash corrupto en el archivo no rompe la autenticación de los demás", () => {
  const t = newToken();
  const ms: Machine[] = [{ name: "rota", tokenHash: "xyz", revoked: false, mode: "present" }, { name: "mac", tokenHash: hashToken(t), revoked: false, mode: "present" }];
  assert.equal(machineForToken(ms, t)?.name, "mac");
});
