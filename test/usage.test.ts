import { test } from "node:test";
import assert from "node:assert/strict";
import { UsageTally, priceOf, costOf, uncachedCostOf } from "../src/usage.ts";

const line = (id: string, at: string, model: string, u: Record<string, unknown>, extra: Record<string, unknown> = {}) =>
  JSON.stringify({ type: "assistant", timestamp: at, requestId: `req_${id}`, message: { id, model, usage: u, content: [] }, ...extra });

test("UsageTally: cuenta cada respuesta una vez aunque venga en varias líneas, por hora y modelo", () => {
  const t = new UsageTally();
  const u = { input_tokens: 2, output_tokens: 700, cache_read_input_tokens: 1000, cache_creation_input_tokens: 300, cache_creation: { ephemeral_1h_input_tokens: 200, ephemeral_5m_input_tokens: 100 } };
  assert.equal(t.add(line("m1", "2026-12-01T10:05:00Z", "claude-opus-5-5", u)), true);
  assert.equal(t.add(line("m1", "2026-12-01T10:05:01Z", "claude-opus-5-5", u)), false); // la misma respuesta, otro bloque
  t.add(line("m2", "2026-12-01T10:40:00Z", "claude-opus-5-5", { input_tokens: 1, output_tokens: 10, cache_creation_input_tokens: 50 })); // sin desglose: 5 min
  t.add(line("m3", "2026-12-01T11:00:00Z", "claude-haiku-5-5", { input_tokens: 5, output_tokens: 5 }, { isSidechain: true }));
  t.add(line("m4", "2026-12-01T11:00:00Z", "<synthetic>", { input_tokens: 0, output_tokens: 0 }));
  t.add(JSON.stringify({ type: "user", timestamp: "2026-12-01T10:00:00Z", message: { content: "hola" } }));
  t.add("{roto");
  assert.deepEqual(t.rows(), [
    { hour: "2026-12-01T10:00:00Z", model: "claude-opus-5-5", input: 3, output: 710, write5m: 150, write1h: 200, read: 1000 },
    { hour: "2026-12-01T11:00:00Z", model: "claude-haiku-5-5", input: 5, output: 5, write5m: 0, write1h: 0, read: 0 },
  ]);
});

test("priceOf: precio de la API por millón de tokens; los alias y los sufijos caen en su modelo", () => {
  assert.deepEqual(priceOf("claude-opus-5-5"), { input: 4, output: 20, read: 0.2 });
  assert.deepEqual(priceOf("claude-fable-5-2"), { input: 8, output: 40, read: 0.2 });
  assert.deepEqual(priceOf("claude-opus-5-5[1m]"), { input: 4, output: 20, read: 0.2 });
  assert.deepEqual(priceOf("opus"), priceOf("claude-opus-5-5"));
  assert.deepEqual(priceOf("claude-opus-5"), { input: 5, output: 25, read: 0.5 });
  assert.equal(priceOf("recraftv4_1_raster"), undefined);
});

test("costOf: entrada, salida, escritura de caché a 1,25× (5 min) y 2× (1 h), lectura a su precio", () => {
  const c = costOf({ model: "claude-fable-5-2", input: 1e6, output: 1e6, write5m: 1e6, write1h: 1e6, read: 1e6 });
  assert.equal(c, 8 + 40 + 10 + 16 + 0.2);
  assert.equal(costOf({ model: "otro", input: 1, output: 1, write5m: 0, write1h: 0, read: 0 }), undefined);
});

test("uncachedCostOf: lo mismo cobrando la caché como entrada normal, para ver cuánto ahorra", () => {
  const r = { model: "claude-fable-5-2", input: 1e6, output: 1e6, write5m: 1e6, write1h: 1e6, read: 1e6 };
  assert.equal(uncachedCostOf(r), 4 * 8 + 40);
  assert.ok(uncachedCostOf(r)! < costOf(r)!); // escribir la caché cuesta más que la entrada: sin lecturas no ahorra
  const reads = { ...r, write5m: 0, write1h: 0, read: 100e6 };
  assert.deepEqual([costOf(reads), uncachedCostOf(reads)], [8 + 40 + 20, 101 * 8 + 40]); // con lecturas, sí
  assert.equal(uncachedCostOf({ model: "otro", input: 1, output: 1, write5m: 0, write1h: 0, read: 0 }), undefined);
});
