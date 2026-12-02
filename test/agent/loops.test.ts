import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, appendFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { foldLoop, LoopTracker, type LoopState } from "../../src/agent/loops.ts";

const tool = (name: string, input: object = {}) => JSON.stringify({ type: "assistant", message: { content: [{ type: "tool_use", name, input }] } });
const run = (lines: string[]) => lines.reduce<LoopState>((s, l) => foldLoop(s, l), { crons: 0, wake: false });
const on = (s: LoopState) => s.crons > 0 || s.wake;

test("foldLoop: ScheduleWakeup prende el loop y con stop lo apaga; CronCreate y CronDelete cuentan crons", () => {
  assert.equal(on(run([tool("ScheduleWakeup", { delaySeconds: 600 })])), true);
  assert.equal(on(run([tool("ScheduleWakeup", { delaySeconds: 600 }), tool("ScheduleWakeup", { stop: true })])), false);
  assert.equal(on(run([tool("CronCreate", { cron: "*/5 * * * *" }), tool("CronCreate", {}), tool("CronDelete", { id: "a" })])), true);
  assert.equal(on(run([tool("CronCreate", {}), tool("CronDelete", { id: "a" }), tool("CronDelete", { id: "b" })])), false); // no baja de cero
  assert.equal(on(run([tool("Bash", { command: "ScheduleWakeup" }), JSON.stringify({ type: "user", message: { content: "CronCreate" } })])), false);
});

test("LoopTracker: lee cada archivo una vez y después solo lo nuevo", () => {
  const f = join(mkdtempSync(join(tmpdir(), "lp-")), "s.jsonl");
  writeFileSync(f, tool("ScheduleWakeup", { delaySeconds: 60 }) + "\n");
  const t = new LoopTracker();
  assert.equal(t.update("S", f), true);
  assert.equal(t.update("S", f), true);
  appendFileSync(f, tool("ScheduleWakeup", { stop: true }) + "\n");
  assert.equal(t.update("S", f), false);
});
