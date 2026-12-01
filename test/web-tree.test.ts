import { test } from "node:test";
import assert from "node:assert/strict";
import { sessionTree } from "../src/web/tree.js";

const c = (id: string, project: string, parent?: string, updatedAt = "2026-11-30T10:00:00Z") => ({ machine: "mac", sessionId: id, project, parentSessionId: parent, updatedAt });
const byDate = (a: any, b: any) => b.updatedAt.localeCompare(a.updatedAt);

test("las hijas van debajo de su madre, en el proyecto de la madre, con su profundidad", () => {
  const g = sessionTree([c("M", "os"), c("H1", "otro", "M", "2026-11-30T11:00:00Z"), c("N", "otro", "H1"), c("S", "otro")], byDate);
  assert.deepEqual(g.map((x: any) => [x.project, x.items.map((i: any) => `${i.card.sessionId}:${i.depth}`)]), [
    ["os", ["M:0", "H1:1", "N:2"]],
    ["otro", ["S:0"]],
  ]);
});

test("una hija cuya madre no está en el tablero va suelta; una madre de otra máquina no cuenta", () => {
  const g = sessionTree([c("H", "os", "NOESTA"), { ...c("X", "os", "M"), machine: "linux" }, c("M", "os")], byDate);
  assert.deepEqual(g[0].items.map((i: any) => `${i.card.sessionId}:${i.depth}`).sort(), ["H:0", "M:0", "X:0"]);
});

test("un ciclo de madres no cuelga", () => {
  const g = sessionTree([c("A", "os", "B"), c("B", "os", "A")], byDate);
  assert.equal(g[0].items.length, 2);
});
