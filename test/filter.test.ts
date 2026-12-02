import { test } from "node:test";
import assert from "node:assert/strict";
import { shouldTrack } from "../src/filter.ts";
import type { HookEvent } from "../src/types.ts";

const base = (over: Partial<HookEvent> = {}, env: HookEvent["env"] = {}): HookEvent => ({
  agent: "claude", hook_event_name: "SessionStart", session_id: "s1", cwd: "/Users/x/Projects/a", env, ...over,
});

test("claude interactivo entra", () => {
  assert.equal(shouldTrack(base({}, { entrypoint: "cli" })), true);
  assert.equal(shouldTrack(base({}, { entrypoint: "claude-desktop" })), true);
});
test("claude no interactivo queda afuera", () => {
  for (const ep of ["sdk-ts", "sdk-py", undefined, "remote"]) assert.equal(shouldTrack(base({}, { entrypoint: ep })), false, String(ep));
});
test("codex", () => {
  assert.equal(shouldTrack(base({ agent: "codex" }, { claudecode: "1" })), false);
  assert.equal(shouldTrack(base({ agent: "codex" }, { codexExec: "1" })), false);
  assert.equal(shouldTrack(base({ agent: "codex" }, {})), true);
});
test("exclusiones generales", () => {
  assert.equal(shouldTrack(base({}, { entrypoint: "cli", ignore: "1" })), false);
  assert.equal(shouldTrack(base({ agent_id: "x" }, { entrypoint: "cli" })), false);
  assert.equal(shouldTrack(base({ cwd: "/var/folders/ab/T/vibe-kanban/worktrees/vk-1" }, { entrypoint: "cli" })), false);
});

test("un evento de otro usuario del sistema queda afuera (cada usuario tiene su agente)", () => {
  const me = String(process.getuid!());
  assert.equal(shouldTrack(base({}, { entrypoint: "cli", uid: me })), true);
  assert.equal(shouldTrack(base({}, { entrypoint: "cli", uid: String(Number(me) + 1) })), false);
  assert.equal(shouldTrack(base({}, { entrypoint: "cli" })), true); // hooks viejos, sin uid
});
