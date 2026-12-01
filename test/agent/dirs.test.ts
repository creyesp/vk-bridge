import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, symlinkSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { listDirs } from "../../src/agent/dirs.ts";

const home = realpathSync(mkdtempSync(join(tmpdir(), "home-")));
mkdirSync(join(home, "Projects", "wildfi-os", ".git"), { recursive: true });
mkdirSync(join(home, "Projects", "datalake"), { recursive: true });
mkdirSync(join(home, ".config"), { recursive: true });
writeFileSync(join(home, "Projects", "nota.txt"), "x");
const outside = realpathSync(mkdtempSync(join(tmpdir(), "fuera-")));
symlinkSync(outside, join(home, "Projects", "atajo"));

test("lista las carpetas de una ruta del home: sin archivos ni ocultas, ordenadas, y marca los repos", () => {
  const r = listDirs(join(home, "Projects"), home);
  assert.ok(r.ok);
  assert.equal(r.path, join(home, "Projects"));
  assert.equal(r.parent, home);
  assert.deepEqual(r.dirs, [{ name: "datalake", repo: false }, { name: "wildfi-os", repo: true }]);
});

test("sin ruta arranca en el home, que no tiene carpeta madre", () => {
  const r = listDirs("", home);
  assert.ok(r.ok);
  assert.equal(r.path, home);
  assert.equal(r.parent, undefined);
  assert.deepEqual(r.dirs.map((d) => d.name), ["Projects"]);
});

test("rechaza lo que sale del home (también por un atajo), lo que no existe y lo que no es carpeta", () => {
  assert.equal(listDirs(outside, home).ok, false);
  assert.equal(listDirs(join(home, "Projects", "atajo"), home).ok, false);
  assert.equal(listDirs(join(home, "Projects", "..", ".."), home).ok, false);
  assert.equal(listDirs(join(home, "no-existe"), home).ok, false);
  assert.equal(listDirs(join(home, "Projects", "nota.txt"), home).ok, false);
  assert.equal(listDirs("relativa", home).ok, false);
});
