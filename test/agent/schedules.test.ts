import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readLocalSchedules } from "../../src/agent/schedules.ts";

test("readLocalSchedules: las tareas programadas de cada perfil de la app, sin prompt ni carpetas", () => {
  const home = mkdtempSync(join(tmpdir(), "sch-"));
  const app = join(home, "Library/Application Support");
  const skill = join(home, ".claude/scheduled-tasks/worklog-daily/SKILL.md");
  mkdirSync(join(home, ".claude/scheduled-tasks/worklog-daily"), { recursive: true });
  writeFileSync(skill, "---\nname: worklog-daily\ndescription: Carga las horas en el calendario\n---\n\nTexto del prompt que no tiene que salir.\n");
  const dir1 = join(app, "Claude/claude-code-sessions/a/b"), dir2 = join(app, "Claude-Personal/claude-code-sessions/c/d");
  mkdirSync(dir1, { recursive: true }); mkdirSync(dir2, { recursive: true });
  writeFileSync(join(dir1, "scheduled-tasks.json"), JSON.stringify({ scheduledTasks: [
    { id: "worklog-daily", displayName: "Carga de horas (worklog)", cronExpression: "30 8 * * *", enabled: true, filePath: skill, cwd: "/secreto", prompt: "no", lastRunAt: "2026-12-02T11:33:03.920Z" },
  ] }));
  writeFileSync(join(dir2, "scheduled-tasks.json"), JSON.stringify({ scheduledTasks: [{ id: "radar", displayName: "Radar", cronExpression: "30 7 * * *", enabled: false, filePath: "/no/existe/SKILL.md" }] }));
  writeFileSync(join(app, "basura.json"), "{");
  const t = readLocalSchedules(home);
  assert.deepEqual(t, [
    { id: "worklog-daily", name: "Carga de horas (worklog)", description: "Carga las horas en el calendario", cron: "30 8 * * *", enabled: true, lastRunAt: "2026-12-02T11:33:03.920Z", profile: "Claude" },
    { id: "radar", name: "Radar", description: "", cron: "30 7 * * *", enabled: false, profile: "Claude-Personal" },
  ]);
  assert.ok(!JSON.stringify(t).includes("secreto") && !JSON.stringify(t).includes("prompt"));
  assert.deepEqual(readLocalSchedules(mkdtempSync(join(tmpdir(), "vacio-"))), []);
});
