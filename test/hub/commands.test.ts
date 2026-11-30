import { test } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { CommandBus } from "../../src/hub/commands.ts";

function fakeRes() { const r: any = new EventEmitter(); r.write = () => true; r.end = () => {}; r.destroy = () => {}; return r; }

test("I4: una máquina sin señales de vida por 45 s deja de contar como conectada", () => {
  let t = 1_000_000;
  const bus = new CommandBus(15_000, () => t);
  bus.attach("mac", fakeRes());
  assert.equal(bus.connected("mac"), true);
  t += 30_000; bus.touch("mac");
  t += 30_000;
  assert.equal(bus.connected("mac"), true);
  t += 20_000;
  assert.equal(bus.connected("mac"), false);
  bus.close();
});
