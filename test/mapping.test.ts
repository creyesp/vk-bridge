import { test } from "node:test";
import assert from "node:assert/strict";
import { statusFor } from "../src/mapping.ts";

test("eventos a columnas", () => {
  assert.equal(statusFor("SessionStart"), null); // reabrir una sesión no es trabajar
  assert.equal(statusFor("UserPromptSubmit"), "In progress");
  for (const e of ["Notification", "Stop", "StopFailure"]) assert.equal(statusFor(e), "In review");
  assert.equal(statusFor("SessionEnd"), "Done");
  assert.equal(statusFor("PreToolUse"), null);
});
