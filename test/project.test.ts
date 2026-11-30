import { test } from "node:test";
import assert from "node:assert/strict";
import { resolveProjectName } from "../src/project.ts";

const root = "/Users/x/Projects";
const git = (map: Record<string, string | null>) => (_args: string[], cwd: string) => map[cwd] ?? null;

test("worktree cae en su repo principal", () => {
  const cwd = "/Users/x/Projects/acme-app/.claude/worktrees/abc";
  assert.equal(resolveProjectName(cwd, { projectsRoot: root, git: git({ [cwd]: "/Users/x/Projects/acme-app/.git" }) }), "acme-app");
});
test("repo anidado", () => {
  const cwd = "/Users/x/Projects/monorepo/packages-api/sub";
  assert.equal(resolveProjectName(cwd, { projectsRoot: root, git: git({ [cwd]: "/Users/x/Projects/monorepo/packages-api/.git" }) }), "monorepo/packages-api");
});
test("repo fuera de Projects usa el nombre de la carpeta", () => {
  const cwd = "/Users/x/Tools/vk-bridge";
  assert.equal(resolveProjectName(cwd, { projectsRoot: root, git: git({ [cwd]: "/Users/x/Tools/vk-bridge/.git" }) }), "vk-bridge");
});
test("sin repo", () => {
  assert.equal(resolveProjectName("/tmp/x/datalake", { projectsRoot: root, git: git({}) }), "datalake");
});

test("VK_BRIDGE_PROJECTS_ROOT cambia la carpeta raíz de los proyectos", () => {
  const prev = process.env.VK_BRIDGE_PROJECTS_ROOT;
  process.env.VK_BRIDGE_PROJECTS_ROOT = "/Users/x/code";
  try {
    const cwd = "/Users/x/code/team/app";
    assert.equal(resolveProjectName(cwd, { git: git({ [cwd]: "/Users/x/code/team/app/.git" }) }), "team/app");
  } finally {
    if (prev === undefined) delete process.env.VK_BRIDGE_PROJECTS_ROOT; else process.env.VK_BRIDGE_PROJECTS_ROOT = prev;
  }
});
