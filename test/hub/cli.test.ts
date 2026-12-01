import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const CLI = join(dirname(fileURLToPath(import.meta.url)), "../../src/hub/cli.ts");
const run = (dir: string, ...args: string[]) => spawnSync(process.execPath, [CLI, ...args], { encoding: "utf8", env: { ...process.env, VK_BRIDGE_HUB_DIR: dir } });

test("add-machine imprime el token una vez y en disco solo queda el hash", () => {
  const dir = mkdtempSync(join(tmpdir(), "vkc-"));
  const r = run(dir, "add-machine", "mac");
  assert.equal(r.status, 0);
  const tok = r.stdout.match(/vkm_[A-Za-z0-9_-]+/)![0];
  assert.match(r.stdout, /no se vuelve a mostrar/);
  assert.ok(!readFileSync(join(dir, "hub-machines.json"), "utf8").includes(tok));
  assert.ok(!existsSync(join(dir, "hub-state.json")) || !readFileSync(join(dir, "hub-state.json"), "utf8").includes(tok));
});

test("revoke-machine y volver a agregar; list muestra el estado", () => {
  const dir = mkdtempSync(join(tmpdir(), "vkc-"));
  run(dir, "add-machine", "mac");
  assert.notEqual(run(dir, "add-machine", "mac").status, 0);
  assert.equal(run(dir, "revoke-machine", "mac").status, 0);
  assert.match(JSON.parse(readFileSync(join(dir, "hub-machines.json"), "utf8")).machines[0].revoked.toString(), /true/);
  assert.equal(run(dir, "add-machine", "mac").status, 0);
  assert.match(run(dir, "list").stdout, /mac/);
  assert.notEqual(run(dir, "revoke-machine", "nadie").status, 0);
  assert.equal(run(dir, "nada").status, 2);
});

test("add-machine dice el comando exacto para configurar la máquina nueva", () => {
  const dir = mkdtempSync(join(tmpdir(), "vkc-"));
  const r = spawnSync(process.execPath, [CLI, "add-machine", "notebook"], { encoding: "utf8", env: { ...process.env, VK_BRIDGE_HUB_DIR: dir, VK_BRIDGE_HUB_URL: "https://centro.tail.ts.net" } });
  assert.match(r.stdout, /git clone https:\/\/github\.com\/creyesp\/vk-bridge\.git ~\/Tools\/vk-bridge/);
  assert.match(r.stdout, /~\/Tools\/vk-bridge\/bin\/vk-bridge setup https:\/\/centro\.tail\.ts\.net notebook/);
});
