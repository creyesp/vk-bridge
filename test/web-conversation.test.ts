import { test } from "node:test";
import assert from "node:assert/strict";
import { toolLabel, duration, stepsSummary, planState } from "../src/web/conversation.js";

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

test("stepsSummary dice qué hizo, como la app: «Ejecutó 2 comandos, leyó un archivo»", () => {
  assert.equal(stepsSummary([]), "Pensando");
  assert.equal(stepsSummary([{ kind: "thinking" }]), "Pensó");
  assert.equal(stepsSummary([{ kind: "tool", name: "Bash" }]), "Ejecutó un comando");
  assert.equal(stepsSummary([{ kind: "tool", name: "Bash" }, { kind: "result" }, { kind: "tool", name: "Read" }, { kind: "tool", name: "Bash" }]), "Ejecutó 2 comandos, leyó un archivo");
  assert.equal(stepsSummary([{ kind: "tool", name: "Edit" }, { kind: "tool", name: "Edit" }, { kind: "tool", name: "mcp__ccd_turn__update_plan" }]), "Editó 2 archivos, actualizó el plan");
  assert.equal(stepsSummary([{ kind: "tool", name: "Grep" }, { kind: "tool", name: "WebFetch" }, { kind: "tool", name: "Agent" }, { kind: "tool", name: "mcp__x__notion-search" }]),
    "Hizo una búsqueda, leyó una página, lanzó un subagente y una acción más");
  assert.equal(stepsSummary([{ kind: "tool", name: "mcp__x__notion-search" }, { kind: "tool", name: "mcp__x__notion-search" }]), "Usó notion-search 2 veces");
});

test("planState rearma la lista de tareas: items la reemplaza, advance y done/start la mueven", () => {
  const up = (input: object) => ({ kind: "tool", name: "mcp__ccd_turn__update_plan", input: JSON.stringify(input) });
  assert.equal(planState([{ kind: "tool", name: "Bash", input: "{}" }]), undefined);
  const items = [{ content: "A", status: "in_progress" }, { content: "B", status: "pending" }, { content: "C", status: "pending" }];
  assert.deepEqual(planState([up({ items })]).map((x: any) => x.status), ["in_progress", "pending", "pending"]);
  assert.deepEqual(planState([up({ items }), up({ advance: true })]).map((x: any) => x.status), ["completed", "in_progress", "pending"]);
  assert.deepEqual(planState([up({ items }), up({ done: [1, 2], start: 3 })]).map((x: any) => x.status), ["completed", "completed", "in_progress"]);
  assert.deepEqual(planState([up({ items }), up({ advance: true }), up({ advance: true }), up({ advance: true })]).map((x: any) => x.status), ["completed", "completed", "completed"]);
  // Un wrap_up cierra la lista.
  assert.deepEqual(planState([up({ items }), { kind: "tool", name: "mcp__ccd_turn__wrap_up", input: "{}" }]).map((x: any) => x.status), ["completed", "completed", "completed"]);
  // Una entrada recortada o rota no rompe nada.
  assert.deepEqual(planState([up({ items }), { kind: "tool", name: "mcp__ccd_turn__update_plan", input: "{\"items\": [" }]).map((x: any) => x.content), ["A", "B", "C"]);
});

test("splitAttachments separa las líneas «Adjunto:» y deja el nombre sin la fecha", async () => {
  const { splitAttachments } = await import("../src/web/conversation.js");
  assert.deepEqual(splitAttachments("mirá\n\nAdjunto: /x/inbox/S1/20261201T014054-cuadro rojo.png\nAdjunto: /x/doc.pdf"), {
    text: "mirá", files: [{ path: "/x/inbox/S1/20261201T014054-cuadro rojo.png", name: "cuadro rojo.png" }, { path: "/x/doc.pdf", name: "doc.pdf" }],
  });
  assert.deepEqual(splitAttachments("sin nada"), { text: "sin nada", files: [] });
});

test("wrapInfo: el cuadro de cierre de la app con su resumen, su pregunta y botones que mandan una respuesta", async () => {
  const { wrapInfo } = await import("../src/web/conversation.js");
  const inp = JSON.stringify({ recap: "Quedó subido a la PR 77.", ask: "¿A qué space querés que llegue?", actions: [
    { label: "Te paso el space" }, { action: "commit", label: "ignorado" }, { action: "archive" }, { action: "create_pr" }, { label: "" },
  ] });
  assert.deepEqual(wrapInfo(inp), {
    recap: "Quedó subido a la PR 77.", ask: "¿A qué space querés que llegue?",
    buttons: [{ label: "Te paso el space", text: "Te paso el space" }, { label: "Hacer commit", text: "Hacé el commit." }, { label: "Crear PR", text: "Creá la PR." }],
  });
  assert.deepEqual(wrapInfo(JSON.stringify({ recap: "Listo." })), { recap: "Listo.", ask: "", buttons: [] });
  assert.equal(wrapInfo("{roto"), undefined);
  assert.equal(wrapInfo(JSON.stringify({})), undefined);
});
