import { test } from "node:test";
import assert from "node:assert/strict";
import { toolLabel, duration, stepsSummary } from "../src/web/conversation.js";

test("toolLabel nombra la acción en castellano y deja el nombre corto de las MCP", () => {
  assert.equal(toolLabel("Bash"), "Ejecutó");
  assert.equal(toolLabel("Read"), "Leyó");
  assert.equal(toolLabel("Edit"), "Editó");
  assert.equal(toolLabel("Write"), "Escribió");
  assert.equal(toolLabel("Grep"), "Buscó");
  assert.equal(toolLabel("mcp__claude-in-chrome__computer"), "computer");
  assert.equal(toolLabel("Raro"), "Raro");
});

test("duration en s, min y h", () => {
  assert.equal(duration(900), "1 s");
  assert.equal(duration(27_000), "27 s");
  assert.equal(duration(133_000), "2 min 13 s");
  assert.equal(duration(3_720_000), "1 h 2 min");
});

test("stepsSummary cuenta acciones y nombra las últimas herramientas sin repetir", () => {
  assert.equal(stepsSummary([]), "Pensando");
  assert.equal(stepsSummary([{ kind: "thinking" }]), "Pensó");
  assert.equal(stepsSummary([{ kind: "tool", name: "Bash" }]), "1 acción · Ejecutó");
  assert.equal(stepsSummary([{ kind: "tool", name: "Bash" }, { kind: "result" }, { kind: "tool", name: "Read" }, { kind: "tool", name: "Bash" }]), "3 acciones · Ejecutó, Leyó");
});

test("splitAttachments separa las líneas «Adjunto:» y deja el nombre sin la fecha", async () => {
  const { splitAttachments } = await import("../src/web/conversation.js");
  assert.deepEqual(splitAttachments("mirá\n\nAdjunto: /x/inbox/S1/20261201T014054-cuadro rojo.png\nAdjunto: /x/doc.pdf"), {
    text: "mirá", files: [{ path: "/x/inbox/S1/20261201T014054-cuadro rojo.png", name: "cuadro rojo.png" }, { path: "/x/doc.pdf", name: "doc.pdf" }],
  });
  assert.deepEqual(splitAttachments("sin nada"), { text: "sin nada", files: [] });
});
