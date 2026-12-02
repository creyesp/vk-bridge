import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, statSync, appendFileSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { TranscriptStore } from "../../src/hub/transcripts.ts";

const dir = () => mkdtempSync(join(tmpdir(), "vkt-"));
const E = (uuid: string) => ({ kind: "assistant", uuid, at: "t", side: false, text: uuid });
const IMG = { id: "u1-0", mime: "image/png", data: Buffer.from("png!").toString("base64") };

test("append en orden por bytes, lectura paginada y cursores", () => {
  const s = new TranscriptStore(dir());
  assert.deepEqual(s.cursors("mac"), {});
  assert.deepEqual(s.append("mac", "s1", { fromBytes: 0, toBytes: 100, entries: [E("a"), E("b")], images: [IMG] }), { ok: true, bytes: 100 });
  assert.deepEqual(s.append("mac", "s1", { fromBytes: 100, toBytes: 150, entries: [E("c")], images: [] }), { ok: true, bytes: 150 });
  assert.deepEqual(s.cursors("mac"), { s1: 150 });
  assert.deepEqual(s.read("mac", "s1", 0, 10).entries.map((e: any) => e.uuid), ["a", "b", "c"]);
  assert.deepEqual(s.read("mac", "s1", 1, 1), { entries: [E("b")], total: 3 });
  const m = s.media("mac", "s1", "u1-0")!;
  assert.equal(m.mime, "image/png"); assert.equal(m.data.toString(), "png!");
});

test("un append que no sigue al último byte guardado se rechaza con el cursor actual", () => {
  const s = new TranscriptStore(dir());
  s.append("mac", "s1", { fromBytes: 0, toBytes: 10, entries: [E("a")], images: [] });
  assert.deepEqual(s.append("mac", "s1", { fromBytes: 0, toBytes: 10, entries: [E("a")], images: [] }), { ok: false, bytes: 10 });
  assert.equal(s.read("mac", "s1", 0, 10).total, 1);
});

test("los archivos quedan con permisos 600 y persisten entre instancias", () => {
  const d = dir();
  new TranscriptStore(d).append("mac", "s1", { fromBytes: 0, toBytes: 5, entries: [E("a")], images: [IMG] });
  const s = new TranscriptStore(d);
  assert.deepEqual(s.cursors("mac"), { s1: 5 });
  assert.equal(statSync(join(d, "hub-transcripts", "mac", "s1.jsonl")).mode & 0o777, 0o600);
  assert.equal(statSync(join(d, "hub-media", "mac", "s1", "u1-0.png")).mode & 0o777, 0o600);
});

test("ids raros, tipos no permitidos y sesiones inexistentes", () => {
  const s = new TranscriptStore(dir());
  assert.throws(() => s.append("mac", "../x", { fromBytes: 0, toBytes: 1, entries: [], images: [] }));
  s.append("mac", "s1", { fromBytes: 0, toBytes: 1, entries: [], images: [{ id: "../evil", mime: "image/png", data: "" }, { id: "u-1", mime: "image/svg+xml", data: "" }] });
  assert.equal(s.media("mac", "s1", "../evil"), undefined);
  assert.equal(s.media("mac", "s1", "u-1"), undefined);
  assert.deepEqual(s.read("mac", "nada", 0, 10), { entries: [], total: 0 });
});

test("I1: una máquina con punto en el nombre guarda y lee; «.» y «..» se rechazan", () => {
  const s = new TranscriptStore(dir());
  s.append("mac.local", "s1", { fromBytes: 0, toBytes: 5, entries: [E("a")], images: [] });
  assert.deepEqual(s.cursors("mac.local"), { s1: 5 });
  assert.equal(s.read("mac.local", "s1", 0, 10).total, 1);
  assert.throws(() => s.cursors(".."));
  assert.throws(() => s.append(".", "s1", { fromBytes: 0, toBytes: 1, entries: [], images: [] }));
});

test("I2: si quedó escrito un tramo a medias (sin meta), el reintento no lo duplica", () => {
  const d = dir();
  const s = new TranscriptStore(d);
  s.append("mac", "s1", { fromBytes: 0, toBytes: 5, entries: [E("a")], images: [] });
  appendFileSync(join(d, "hub-transcripts", "mac", "s1.jsonl"), JSON.stringify(E("b")) + "\n{\"rot");
  assert.deepEqual(s.append("mac", "s1", { fromBytes: 5, toBytes: 9, entries: [E("b")], images: [] }), { ok: true, bytes: 9 });
  assert.deepEqual(s.read("mac", "s1", 0, 10).entries.map((e: any) => e.uuid), ["a", "b"]);
});

test("I2: una línea rota no tumba la lectura", () => {
  const d = dir();
  const s = new TranscriptStore(d);
  s.append("mac", "s1", { fromBytes: 0, toBytes: 5, entries: [E("a")], images: [] });
  appendFileSync(join(d, "hub-transcripts", "mac", "s1.jsonl"), "{rota\n");
  assert.deepEqual(s.read("mac", "s1", 0, 10).entries.map((e: any) => e.uuid), ["a"]);
});

test("I3: reset empieza una conversación nueva y guarda la anterior aparte", () => {
  const d = dir();
  const s = new TranscriptStore(d);
  s.append("mac", "s1", { fromBytes: 0, toBytes: 50, entries: [E("a"), E("b")], images: [] });
  assert.deepEqual(s.append("mac", "s1", { fromBytes: 0, toBytes: 10, entries: [E("x")], images: [], reset: true }), { ok: true, bytes: 10 });
  assert.deepEqual(s.read("mac", "s1", 0, 10).entries.map((e: any) => e.uuid), ["x"]);
  assert.ok(readdirSync(join(d, "hub-transcripts", "mac")).some((f) => /^s1\.\d+\.jsonl$/.test(f)));
});

test("summary resume la conversación guardada y la recalcula cuando llegan entradas nuevas", async () => {
  const { summarize } = await import("../../src/activity.ts");
  const dir = mkdtempSync(join(tmpdir(), "vkt-"));
  const st = new TranscriptStore(dir);
  assert.equal(st.summary("mac", "S1"), undefined);
  st.append("mac", "S1", { fromBytes: 0, toBytes: 10, entries: [{ kind: "user", at: "2026-12-01T10:00:00Z" }, { kind: "assistant", at: "2026-12-01T10:03:00Z" }], images: [] });
  assert.deepEqual(st.summary("mac", "S1"), summarize([{ kind: "user", at: "2026-12-01T10:00:00Z" }, { kind: "assistant", at: "2026-12-01T10:03:00Z" }]));
  st.append("mac", "S1", { fromBytes: 10, toBytes: 20, entries: [{ kind: "user", at: "2026-12-01T11:00:00Z" }], images: [] });
  assert.equal(st.summary("mac", "S1")?.userCount, 2);
});

test("usage: guarda las filas de uso de la sesión limpias, con permisos 600, y las devuelve", () => {
  const d = dir();
  const st = new TranscriptStore(d);
  assert.deepEqual(st.usage("mac", "S1"), []);
  const ok = { hour: "2026-12-01T10:00:00Z", model: "claude-opus-5-5", input: 1, output: 2, write5m: 3, write1h: 4, read: 5 };
  const n = st.setUsage("mac", "S1", [ok, { ...ok, hour: "ayer" }, { ...ok, input: -3 }, { ...ok, model: "x".repeat(200) }, "no", { ...ok, extra: 1 }]);
  assert.equal(n, 3); // lo que sobra de una fila se descarta; una fila sin forma, entera
  assert.deepEqual(st.usage("mac", "S1"), [ok, { ...ok, input: 0 }, ok]);
  assert.equal(statSync(join(d, "hub-transcripts", "mac", "S1.usage.json")).mode & 0o777, 0o600);
  assert.throws(() => st.setUsage("mac", "../x", []));
  assert.equal(new TranscriptStore(d).usage("mac", "S1").length, 3);
});
