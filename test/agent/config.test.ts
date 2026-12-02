import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { agentPort } from "../../src/agent/config.ts";

test("agentPort: la variable gana, después el archivo agent-port del clon, si no 13302", () => {
  const dir = mkdtempSync(join(tmpdir(), "ap-"));
  assert.equal(agentPort(dir, {}), 13302);
  writeFileSync(join(dir, "agent-port"), "13312\n");
  assert.equal(agentPort(dir, {}), 13312);
  assert.equal(agentPort(dir, { VK_BRIDGE_AGENT_PORT: "13322" }), 13322);
  writeFileSync(join(dir, "agent-port"), "basura");
  assert.equal(agentPort(dir, {}), 13302);
});
