import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";

test("board.html: su script es JavaScript válido (un nombre repetido deja el tablero en blanco)", () => {
  const html = readFileSync(new URL("../src/board.html", import.meta.url), "utf8");
  const m = /<script type="module">([\s\S]*?)<\/script>/.exec(html);
  assert.ok(m, "no encontré el script del tablero");
  const f = join(mkdtempSync(join(tmpdir(), "bh-")), "board.mjs");
  writeFileSync(f, m[1]);
  const r = spawnSync(process.execPath, ["--check", f], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
});

test("roadmap-ui.js: es JavaScript válido y el tablero lo monta", () => {
  const r = spawnSync(process.execPath, ["--check", new URL("../src/web/roadmap-ui.js", import.meta.url).pathname], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  const html = readFileSync(new URL("../src/board.html", import.meta.url), "utf8");
  assert.match(html, /data-v="roadmap"/);
  assert.match(html, /mountRoadmap\(/);
});
