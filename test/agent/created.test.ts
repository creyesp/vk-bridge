import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { registerCreated } from "../../src/agent/created.ts";
import { State } from "../../src/state.ts";
import type { HandlerDeps } from "../../src/handler.ts";

function deps(): HandlerDeps {
  const state = State.load(join(mkdtempSync(join(tmpdir(), "vkb-")), "state.json"));
  return { state, branchOf: () => "main", resolveProjectName: () => "repo", now: () => new Date(Date.UTC(2026, 11, 8)) };
}

test("una sesión creada desde el tablero se ve desde que nace, aunque un diálogo la frene antes del primer prompt", () => {
  const d = deps();
  const rec = registerCreated({ sessionId: "S1", cwd: "/Users/x/repo", name: "Prueba" }, "vkb-12345678", d)!;
  assert.equal(rec.engaged, true);
  assert.equal(rec.tmux, "vkb-12345678");
  assert.equal(rec.title, "Prueba");
  assert.equal(rec.titleGeneric, false);
  assert.equal(d.state.get("S1")!.engaged, true);
});

test("sin nombre conserva el título genérico, y la hija nace con su madre", () => {
  const d = deps();
  const rec = registerCreated({ sessionId: "S2", cwd: "/Users/x/repo", parent: "M1" }, "vkb-abcdef01", d)!;
  assert.equal(rec.titleGeneric, true);
  assert.equal(rec.parentSessionId, "M1");
  assert.equal(registerCreated({ sessionId: "S3", cwd: "/Users/x/repo", parent: "mal id!" }, "vkb-abcdef02", d)!.parentSessionId, undefined);
});
